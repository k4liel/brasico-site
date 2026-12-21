"""
Lê o índice do WhatsApp (que roda como WhatsApp Web dentro do app do Windows) e devolve,
de cada mensagem de GRUPO, o que dá para ler sem fechar o WhatsApp: o id (stanza), o grupo,
quem enviou, a hora, o tipo e — quando é mídia — o endereço e a chave para baixar/decifrar.

O TEXTO das mensagens fica cifrado aqui dentro (msgRowOpaqueData); o texto legível vem do
genericStorage.db (decifrado à parte) e é juntado por grupo+hora no enviar_pc.py.

Fonte: IndexedDB do app -> banco 'model-storage', gaveta 'message'. Lê de uma CÓPIA (não toca no original).
O índice guarda versões antigas da mesma mensagem; aqui cada id aparece uma vez só (a versão mais nova).
"""
import glob
import os
import sys

from ccl_chromium_reader import ccl_chromium_indexeddb as idb

TIPO = {
    "chat": "texto", "image": "imagem", "video": "video", "ptt": "audio", "audio": "audio",
    "document": "documento", "sticker": "figurinha", "vcard": "contato",
    "multi_vcard": "contato", "location": "local", "live_location": "local",
}


def _jid(v):
    if isinstance(v, str):
        return v
    if isinstance(v, dict):
        return v.get("_serialized") or ""
    return ""


def _def(v):
    return v is not None and type(v).__name__ != "_Undefined"


def _num(v):
    return v if isinstance(v, (int, float)) and type(v).__name__ != "_Undefined" else 0


def _abrir(snap_dir):
    ldb = glob.glob(os.path.join(snap_dir, "*.leveldb"))[0]
    blobs = glob.glob(os.path.join(snap_dir, "*.blob"))
    return idb.WrappedIndexDB(ldb, blobs[0] if blobs else None)


def ler_mensagens(snap_dir):
    """Devolve a lista de mensagens de grupo (sem repetição), em ordem de chegada."""
    wrap = _abrir(snap_dir)
    store = wrap["model-storage"].get_object_store_by_name("message")
    por_id = {}
    for rec in store.iterate_records():
        v = rec.value
        if not isinstance(v, dict):
            continue
        mid = v.get("id")
        if not isinstance(mid, str):
            continue
        partes = mid.split("_")
        if len(partes) < 3:
            continue
        from_me = partes[0] == "true"
        chat = partes[1]
        stanza = partes[2]
        if not chat.endswith("@g.us"):
            continue  # só grupos
        ordem = _num(v.get("serverStoreTimeMicros")) or _num(v.get("t")) * 1_000_000
        anterior = por_id.get(stanza)
        if anterior and anterior["_ordem"] >= ordem and "midia" in anterior:
            continue  # já temos uma versão igual ou mais nova (e com mídia)
        autor = "" if from_me else (_jid(v.get("author")) or _jid(v.get("senderWithDevice")))
        m = {
            "stanza": stanza, "grupo": chat, "from_me": from_me, "autor": autor,
            "t": int(_num(v.get("t"))), "tipo": TIPO.get(v.get("type"), "outro"),
            "tipo_wa": v.get("type"), "_ordem": ordem,
        }
        if _def(v.get("directPath")) and _def(v.get("mediaKey")):
            m["midia"] = {
                "directPath": v["directPath"], "mediaKey": v["mediaKey"],
                "mimetype": v.get("mimetype") if _def(v.get("mimetype")) else "",
                "size": int(_num(v.get("size"))),
                "fileName": v.get("filename") if _def(v.get("filename")) else "",
                "seconds": int(_num(v.get("duration"))),
                "width": int(_num(v.get("width"))), "height": int(_num(v.get("height"))),
            }
        por_id[stanza] = m
    return sorted(por_id.values(), key=lambda x: x["_ordem"])


def nomes_grupos(snap_dir):
    """id do grupo -> nome (subject), do store 'chat'."""
    wrap = _abrir(snap_dir)
    out = {}
    for rec in wrap["model-storage"].get_object_store_by_name("chat").iterate_records():
        v = rec.value
        if isinstance(v, dict):
            jid = _jid(v.get("id"))
            nome = v.get("name")
            if jid.endswith("@g.us") and isinstance(nome, str) and nome:
                out[jid] = nome
    return out


def nomes_pessoas(snap_dir):
    """jid da pessoa -> nome (pushname), do store 'contact'."""
    wrap = _abrir(snap_dir)
    out = {}
    for rec in wrap["model-storage"].get_object_store_by_name("contact").iterate_records():
        v = rec.value
        if isinstance(v, dict):
            jid = _jid(v.get("id"))
            nome = v.get("pushname") or v.get("name") or v.get("notify")
            if jid and isinstance(nome, str) and nome and jid not in out:
                out[jid] = nome
    return out


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    from collections import Counter
    import datetime
    msgs = ler_mensagens(sys.argv[1])
    por_tipo = Counter(m["tipo"] for m in msgs)
    grupos = {m["grupo"] for m in msgs}
    com_midia = sum(1 for m in msgs if "midia" in m)
    ts = [m["t"] for m in msgs if m["t"]]
    def d(x): return datetime.datetime.fromtimestamp(x).strftime("%Y-%m-%d %H:%M")
    print(f"mensagens de grupo (sem repetir): {len(msgs)}")
    print(f"grupos: {len(grupos)} | com mídia: {com_midia}")
    print(f"período: {d(min(ts))} -> {d(max(ts))}")
    print("por tipo:", dict(por_tipo))
    print(f"nomes de grupo: {len(nomes_grupos(sys.argv[1]))} | nomes de pessoa: {len(nomes_pessoas(sys.argv[1]))}")
