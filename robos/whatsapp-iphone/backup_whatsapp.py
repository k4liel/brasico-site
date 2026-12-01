"""
Backup do iPhone que grava SÓ o WhatsApp normal (o número da Brasico), com tudo: conversas, fotos, áudios,
vídeos, documentos e figurinhas. O WhatsApp Business fica de fora.

Como funciona: o iPhone manda o backup inteiro pelo cabo; o computador guarda só os arquivos das pastas do
WhatsApp normal (perguntadas ao próprio iPhone) e descarta o resto na hora (pymobiledevice3, filter_callback).
Antes de começar, o iPhone confere se o computador tem espaço para o backup INTEIRO e recusa se não tiver
(erro 105) — por isso o programa informa ao iPhone um espaço grande. Para não encher o disco de verdade,
uma vigia para tudo se o espaço livre real cair abaixo de 1,2 GB (o backup só guarda o WhatsApp, ~1 GB; o que oscila é o pagefile do Windows).

Uso:  <venv>\\Scripts\\python.exe backup_whatsapp.py <pasta-dos-backups>
"""
import asyncio
import os
import shutil
import sys
import threading
import time

from pymobiledevice3.exceptions import ConnectionTerminatedError
from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.services import device_link
from pymobiledevice3.services.installation_proxy import InstallationProxyService
from pymobiledevice3.services.mobilebackup2 import Mobilebackup2Service

APP = "net.whatsapp.WhatsApp"                       # WhatsApp normal (o Business é net.whatsapp.WhatsAppSMB)
GRUPOS = ("group.net.whatsapp.WhatsApp.shared", "group.net.whatsapp.WhatsApp.private")
DOMINIOS = ("AppDomain-net.whatsapp.WhatsApp", *(f"AppDomainGroup-{g}" for g in GRUPOS))
MINIMO_REAL = int(1.2 * 1024**3)
INFORMADO = 4 * 1024**4

# Quantas vezes pedir o código se o iPhone estiver bloqueado (a cada 30 s). Na rotina automática: poucas.
TENTATIVAS = int(os.environ.get("WA_TENTATIVAS", "30"))
pasta = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.abspath("backup")
os.makedirs(pasta, exist_ok=True)
amostra = open(os.path.join(pasta, "nomes-amostra.txt"), "w", encoding="utf-8")
contagem = {"guardados": 0, "descartados": 0}


async def espaco_informado(self, _message):
    self._reported_free_space = max(shutil.disk_usage(self.root_path).free, INFORMADO)
    await self.status_response(0, status_dict=self._reported_free_space)


device_link.DeviceLink.get_free_disk_space = espaco_informado

# Andamento real: o "%" do iPhone só muda de vez em quando (fica em 0% por muitos minutos); conta os bytes recebidos
recebidos = {"bytes": 0, "ultimo_gb": -1}
_receber = device_link.DeviceLink._recvall


async def contar_recebidos(self, size):
    dados = await _receber(self, size)
    recebidos["bytes"] += len(dados)
    gb = recebidos["bytes"] // (2 * 1024**3)
    if gb != recebidos["ultimo_gb"]:
        recebidos["ultimo_gb"] = gb
        print(f"recebido {recebidos['bytes'] / 1024**3:.1f} GB", flush=True)
    return dados


device_link.DeviceLink._recvall = contar_recebidos
# Os arquivos descartados ficam como marcas vazias (0 byte). Sem elas o iPhone acha o backup incompleto e manda
# tudo de novo (~45 min); com elas o próximo backup é incremental (só o que mudou).
device_link.DeviceLink.cleanup_discarded_files = lambda self: self._discarded_files.clear()


def vigia():
    while True:
        if shutil.disk_usage(pasta).free < MINIMO_REAL:
            print("PARADO: o disco ficou com menos de 1,2 GB livres.", flush=True)
            os._exit(3)
        time.sleep(3)


async def pastas_do_whatsapp(lockdown):
    async with InstallationProxyService(lockdown=lockdown) as ip:
        app = (await ip.get_apps(bundle_identifiers=[APP]))[APP]
    caminhos = [app["Container"]] + [app["GroupContainers"][g] for g in GRUPOS if g in app.get("GroupContainers", {})]
    # No backup o iPhone escreve "/.b/<n>/Containers/Data/Application/<código>/...": vale o trecho a partir de Containers/
    return tuple(c[c.index("Containers/"):].rstrip("/") + "/" for c in caminhos)


def backup_completo(pasta_aparelho):
    """O backup anterior tem todos os arquivos do índice (o WhatsApp de verdade e as marcas vazias do resto)?
    Se não tiver, o iPhone refaz o backup INTEIRO (~57 GB): pelo cabo leva ~45 min, pelo Wi-Fi horas."""
    import sqlite3
    indice = os.path.join(pasta_aparelho, "Manifest.db")
    if not os.path.isfile(indice):
        return False
    with sqlite3.connect(f"file:{indice}?mode=ro", uri=True) as db:
        ids = [r[0] for r in db.execute("select fileID from Files where flags = 1")]
    existentes = set()
    for sub in {f[:2] for f in ids}:
        try:
            existentes.update(e.name for e in os.scandir(os.path.join(pasta_aparelho, sub)))
        except FileNotFoundError:
            pass
    return all(f in existentes for f in ids)


async def conectar():
    # Cabo primeiro (bem mais rápido); sem cabo, Wi-Fi pelo serviço da Apple; se o serviço da Apple ainda não
    # "pegou" o iPhone (acontece depois que ele religa), direto pela rede (bonjour mobdev2, com o pareamento já feito)
    try:
        return await create_using_usbmux(connection_type="USB")
    except Exception:
        pass
    try:
        return await create_using_usbmux(connection_type="Network")
    except Exception:
        pass
    from pymobiledevice3.lockdown import create_using_mobdev2
    try:
        return await create_using_mobdev2()
    except Exception:
        pass
    # Rede "Pública" no Windows: o firewall esconde o anúncio do iPhone. Procura pela porta e conecta pelo endereço.
    from rede import iphones_na_rede
    for ip in iphones_na_rede():
        try:
            return await create_using_mobdev2(hostname=ip)
        except Exception:
            continue
    raise RuntimeError("iPhone não encontrado: nem no cabo nem no Wi-Fi")


def eh_cabo(lockdown):
    return getattr(getattr(getattr(lockdown, "service", None), "mux_device", None), "connection_type", "") == "USB"


async def main():
    lockdown = await conectar()
    pelo_wifi = not eh_cabo(lockdown)
    print("Conectado pelo", "Wi-Fi" if pelo_wifi else "cabo", flush=True)
    if pelo_wifi and not backup_completo(os.path.join(pasta, lockdown.udid)):
        print("PRECISA DO CABO: o backup deste computador está incompleto e o iPhone mandaria tudo de novo "
              "(~57 GB) pelo Wi-Fi. Ligue o cabo uma vez; depois disso o Wi-Fi só passa o que mudou.", flush=True)
        sys.exit(4)
    caminhos = await pastas_do_whatsapp(lockdown)
    print("Pastas do WhatsApp normal:", *caminhos, sep="\n  ", flush=True)

    def guardar(arq) -> bool:
        nome = arq.device_name or ""
        if arq.domain:  # verificação pelo Manifest.db
            ok = arq.domain in DOMINIOS
        else:
            ok = any(c in nome for c in caminhos) or any(nome.startswith(d + "/") or nome.startswith(d + "-") for d in DOMINIOS)
        contagem["guardados" if ok else "descartados"] += 1
        if contagem["guardados"] + contagem["descartados"] <= 40 or (ok and contagem["guardados"] <= 20):
            amostra.write(f"{'GUARDA' if ok else 'fora  '} {nome}\n")
            amostra.flush()
        return ok

    ultimo = [-1]

    def andamento(p):
        p = int(p)
        if p != ultimo[0] and p % 5 == 0:
            ultimo[0] = p
            print(f"{p}%  (guardados {contagem['guardados']}, descartados {contagem['descartados']})", flush=True)

    # Se o iPhone estiver bloqueado quando pedir o código, ele recusa (erro 208): tenta de novo por ~15 min
    for tentativa in range(1, TENTATIVAS + 1):
        try:
            async with Mobilebackup2Service(lockdown) as mb:
                await mb.backup(full=False, backup_directory=pasta, filter_callback=guardar, progress_callback=andamento)
            break
        except Exception as e:
            # Pelo Wi-Fi a conexão costuma cair logo depois que o código é digitado (25 e 27/11/2026); na tentativa
            # seguinte o iPhone já segue. Bloqueado (208) ou conexão perdida: espera e tenta de novo.
            caiu = isinstance(e, (ConnectionError, ConnectionTerminatedError, OSError)) or "Connection" in type(e).__name__
            if not ("208" in str(e) or caiu) or tentativa == TENTATIVAS:
                raise
            print(f"{'Conexão caiu' if caiu else 'iPhone bloqueado'}: tentando de novo; se o iPhone pedir, digite o código "
                  f"(tentativa {tentativa} de {TENTATIVAS})", flush=True)
            await asyncio.sleep(30)
            lockdown = await conectar()
    print(f"FIM: guardados {contagem['guardados']}, descartados {contagem['descartados']}", flush=True)


threading.Thread(target=vigia, daemon=True).start()
asyncio.run(main())
