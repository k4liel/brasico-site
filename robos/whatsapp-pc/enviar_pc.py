"""
Manda para o Brasico as mensagens dos GRUPOS do WhatsApp, lidas do app do Windows (sem iPhone).

Fontes já preparadas por atualizar.ps1 (roda antes), em %LOCALAPPDATA%\\brasico-wa-pc\\:
  - idb_snap\\              cópia do índice do WhatsApp (grupos, remetente, hora, tipo, mídia)
  - genericStorage.dec.db  o texto das mensagens, decifrado

Junta o texto (genericStorage) com o resto (índice) por grupo+hora, baixa e decifra as mídias novas,
e posta no mesmo formato da Evolution/iPhone (groups.upsert, contacts.upsert, messages.upsert). O id de
cada mensagem é o mesmo que o iPhone usava (stanza), então o banco ignora o que já existe — não duplica.

A chave do webhook vem de %LOCALAPPDATA%\\brasico-wa-iphone\\config.json (a mesma do envio pelo iPhone).
Guarda em %LOCALAPPDATA%\\brasico-wa-pc\\enviados.db o que já foi mandado, para não rebaixar a mesma mídia.

Uso:  python enviar_pc.py [--teste] [--sem-midia] [--limite N] [--baseline EPOCH]
      --teste           só conta o que seria enviado (não baixa mídia nem posta)
      --sem-midia       manda só os dados da mídia, sem baixar o arquivo
      --limite N        considera no máximo N mensagens novas (para testar)
      --baseline EPOCH  marca como já enviadas, SEM postar, todas as mensagens até esse horário
                        (hand-off do iPhone: use a hora da última mensagem que ele mandou)
"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque

import ler_indice
import midia as midia_mod

BASE = os.path.join(os.environ["LOCALAPPDATA"], "brasico-wa-pc")
CFG = os.path.join(BASE, "config.json")
SNAP = os.path.join(BASE, "idb_snap")
TEXTO_DB = os.path.join(BASE, "genericStorage.dec.db")
ESTADO_DB = os.path.join(BASE, "enviados.db")

MIDIA_MAX = 15 * 1024**2
LOTE_BYTES = 6 * 1024**2
LOTE_MSGS = 150
COM_TEXTO = {"texto", "imagem", "video", "documento"}       # tipos que podem ter texto/legenda
COM_MIDIA = {"imagem", "video", "audio", "documento", "figurinha"}

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
TESTE = "--teste" in sys.argv
SEM_MIDIA = "--sem-midia" in sys.argv


def _opt(nome, padrao=None):
    if nome in sys.argv:
        i = sys.argv.index(nome)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return padrao


LIMITE = int(_opt("--limite", "0") or 0)
BASELINE = int(_opt("--baseline", "0") or 0)


def indice_de_texto():
    """(grupo, hora) -> fila de textos, na ordem em que o WhatsApp os guardou."""
    import sqlite3
    con = sqlite3.connect(f"file:{TEXTO_DB}?mode=ro&immutable=1", uri=True)
    por_chave = defaultdict(deque)
    for chat, ts, texto in con.execute(
        "select chatId, timestamp, text from message where text is not null and text <> '' order by rowid"
    ):
        if chat and chat.endswith("@g.us"):
            por_chave[(chat, int(ts))].append(texto)
    con.close()
    return por_chave


def mensagem(m, texto, mime):
    t, seg, size = m["tipo"], m.get("midia", {}).get("seconds", 0), m.get("midia", {}).get("size", 0)
    if t == "texto":
        return {"conversation": texto}
    if t == "imagem":
        return {"imageMessage": {"caption": texto, "mimetype": mime, "fileLength": size}}
    if t == "video":
        return {"videoMessage": {"caption": texto, "mimetype": mime, "seconds": seg, "fileLength": size}}
    if t == "audio":
        return {"audioMessage": {"mimetype": mime or "audio/ogg", "seconds": seg, "fileLength": size}}
    if t == "documento":
        nome = m["midia"].get("fileName") or "documento"
        return {"documentMessage": {"fileName": nome, "caption": texto, "mimetype": mime, "fileLength": size}}
    if t == "figurinha":
        return {"stickerMessage": {"mimetype": mime or "image/webp", "fileLength": size}}
    if t == "contato":
        return {"contactMessage": {"displayName": texto or ""}}
    if t == "local":
        return {"locationMessage": {"name": texto or ""}}
    return None


def postar(cfg, corpo):
    dados = json.dumps(corpo).encode()
    erro = ""
    for tentativa in range(4):
        req = urllib.request.Request(cfg["url"], data=dados, method="POST",
                                     headers={"Content-Type": "application/json", "x-segredo": cfg["segredo"]})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise SystemExit("O Brasico recusou a chave (401). Confira o config.json.")
            erro = f"HTTP {e.code}: {e.read()[:200]!r}"
        except Exception as e:
            erro = str(e)
        time.sleep(5 * (tentativa + 1))
    raise SystemExit("Falhou o envio depois de 4 tentativas: " + erro)


def main():
    import sqlite3
    estado = sqlite3.connect(ESTADO_DB)
    estado.execute("create table if not exists enviados (id text primary key, com_midia integer, em text)")
    ja = dict(estado.execute("select id, com_midia from enviados"))

    msgs = ler_indice.ler_mensagens(SNAP)
    textos = indice_de_texto()
    grupos = ler_indice.nomes_grupos(SNAP)
    pessoas = ler_indice.nomes_pessoas(SNAP)

    # Marco da virada do iPhone: marca tudo até o horário como já enviado, sem postar
    if BASELINE:
        linhas = [(m["stanza"], 1, "baseline") for m in msgs if m["t"] and m["t"] <= BASELINE and m["stanza"] not in ja]
        estado.executemany(
            "insert into enviados values (?,?,?) on conflict(id) do update set com_midia=max(com_midia,excluded.com_midia)",
            linhas)
        estado.commit()
        print(f"Baseline: {len(linhas)} mensagens até {time.strftime('%d/%m %H:%M', time.localtime(BASELINE))} marcadas como já enviadas.")
        return 0

    # Monta a lista do que falta enviar
    fila, com_midia_ct, sem_texto = [], 0, 0
    for m in sorted(msgs, key=lambda x: x["_ordem"]):
        tipo = m["tipo"]
        if tipo == "outro":
            continue
        texto = ""
        if tipo in COM_TEXTO:
            q = textos.get((m["grupo"], m["t"]))
            if q:
                texto = q.popleft()
            elif tipo == "texto":
                sem_texto += 1
        mime = m.get("midia", {}).get("mimetype", "")
        tem_midia = (not SEM_MIDIA) and tipo in COM_MIDIA and "midia" in m and 0 < m["midia"].get("size", 0) <= MIDIA_MAX
        marca = ja.get(m["stanza"])
        if marca is not None and (marca or not tem_midia):
            continue  # já foi (com mídia, ou sem mídia e ainda não há mídia)
        corpo = mensagem(m, texto, mime)
        if corpo is None:
            continue
        d = {
            "key": {"remoteJid": m["grupo"], "id": m["stanza"], "fromMe": m["from_me"],
                    "participant": "" if m["from_me"] else m["autor"]},
            "pushName": "" if m["from_me"] else pessoas.get(m["autor"], ""),
            "messageTimestamp": m["t"],
            "message": corpo,
        }
        fila.append({"stanza": m["stanza"], "tem_midia": tem_midia, "tipo": tipo, "midia": m.get("midia"), "d": d})
        if tem_midia:
            com_midia_ct += 1
        if LIMITE and len(fila) >= LIMITE:
            break

    print(f"Grupos: {len(grupos)} | pessoas com nome: {len(pessoas)}")
    print(f"Mensagens novas a enviar: {len(fila)} | com mídia para baixar: {com_midia_ct} | texto não casado: {sem_texto}")
    portipo = defaultdict(int)
    for it in fila:
        portipo[it["tipo"]] += 1
    print("por tipo:", dict(portipo))
    if TESTE:
        print("Teste: nada foi baixado nem enviado.")
        return 0
    if not fila:
        return 0

    cfg = json.load(open(CFG, encoding="utf-8"))
    # 1) nomes dos grupos  2) nomes de quem escreve  3) mensagens
    postar(cfg, {"event": "groups.upsert", "instance": "pc", "data": [{"id": j, "subject": n} for j, n in grupos.items()]})
    contatos = [{"id": j, "pushName": n} for j, n in pessoas.items() if n]
    for i in range(0, len(contatos), 500):
        postar(cfg, {"event": "contacts.upsert", "instance": "pc", "data": contatos[i:i + 500]})

    enviadas, falhas_midia = 0, 0

    def baixar_midia(it):
        nonlocal falhas_midia
        try:
            b = midia_mod.obter(it["midia"], it["tipo"])
            it["d"]["base64"] = base64.b64encode(b).decode()
            return True
        except Exception as e:
            falhas_midia += 1
            print(f"  mídia falhou ({it['tipo']} {it['stanza'][:12]}): {e}", flush=True)
            return False

    lote, tam = [], 0

    def mandar():
        nonlocal lote, tam, enviadas
        if not lote:
            return
        postar(cfg, {"event": "messages.upsert", "instance": "pc", "data": [it["d"] for it in lote]})
        agora = time.strftime("%Y-%m-%dT%H:%M:%S")
        estado.executemany(
            "insert into enviados values (?,?,?) on conflict(id) do update set com_midia=max(com_midia,excluded.com_midia), em=excluded.em",
            [(it["stanza"], 1 if ("base64" in it["d"]) else 0, agora) for it in lote])
        estado.commit()
        enviadas += len(lote)
        print(f"  enviadas {enviadas}/{len(fila)}", flush=True)
        lote, tam = [], 0

    for it in fila:
        if it["tem_midia"]:
            baixar_midia(it)
        peso = len(it["d"].get("base64", "")) + 1000
        if lote and (tam + peso > LOTE_BYTES or len(lote) >= LOTE_MSGS):
            mandar()
        lote.append(it)
        tam += peso
    mandar()
    print(f"FIM: {enviadas} mensagens enviadas. Mídias que falharam: {falhas_midia}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
