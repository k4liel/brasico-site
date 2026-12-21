"""
Baixa e decifra uma mídia do WhatsApp a partir do que o índice guarda (directPath + mediaKey).
Não precisa de login: o endereço já traz um token; é um GET anônimo em mmg.whatsapp.net.

A conta do WhatsApp (chave -> iv/cipherKey/macKey) é a oficial: HKDF-SHA256 com a palavra do tipo,
confere o HMAC do fim do arquivo e decifra AES-CBC. Provado com uma imagem real em 20/12/2026.
"""
import base64
import hashlib
import hmac
import urllib.request

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

INFO = {
    "imagem": b"WhatsApp Image Keys",
    "video": b"WhatsApp Video Keys",
    "audio": b"WhatsApp Audio Keys",
    "documento": b"WhatsApp Document Keys",
    "figurinha": b"WhatsApp Image Keys",
}
UA = "WhatsApp/2.2412.54 A"


def _hkdf(chave, tamanho, info):
    salt = b"\x00" * 32
    prk = hmac.new(salt, chave, hashlib.sha256).digest()
    okm, t, i = b"", b"", 1
    while len(okm) < tamanho:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest()
        okm += t
        i += 1
    return okm[:tamanho]


def _media_key(mk):
    if isinstance(mk, (bytes, bytearray)):
        return bytes(mk)
    if isinstance(mk, str):
        return base64.b64decode(mk)
    if isinstance(mk, dict):  # {_data:[...]} ou {data:[...]}
        dados = mk.get("_data") or mk.get("data") or list(mk.values())
        return bytes(int(x) for x in dados)
    if isinstance(mk, (list, tuple)):
        return bytes(int(x) for x in mk)
    raise ValueError("mediaKey em formato desconhecido")


def baixar(direct_path, timeout=90):
    url = "https://mmg.whatsapp.net" + direct_path
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def decifrar(enc, media_key, tipo):
    mk = _media_key(media_key)
    mat = _hkdf(mk, 112, INFO.get(tipo, b"WhatsApp Image Keys"))
    iv, cipher_key, mac_key = mat[0:16], mat[16:48], mat[48:80]
    arquivo, mac = enc[:-10], enc[-10:]
    calc = hmac.new(mac_key, iv + arquivo, hashlib.sha256).digest()[:10]
    if calc != mac:
        raise ValueError("HMAC não confere (arquivo ou chave errados)")
    d = Cipher(algorithms.AES(cipher_key), modes.CBC(iv)).decryptor()
    pt = d.update(arquivo) + d.finalize()
    pad = pt[-1] if pt else 0
    if 1 <= pad <= 16:
        pt = pt[:-pad]
    return pt


def obter(midia, tipo):
    """Baixa e decifra; devolve os bytes do arquivo original."""
    return decifrar(baixar(midia["directPath"]), midia["mediaKey"], tipo)
