"""Envio de PDFs ao Drive e controle persistente (arquivo JSON dentro da própria pasta)."""
import io
import json
import os
from datetime import datetime, timezone

from google.oauth2 import service_account
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload, MediaIoBaseUpload

ESCOPO = ["https://www.googleapis.com/auth/drive"]


def agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def servico_escrita():
    """Credencial com permissão de escrita.

    1) OAuth da sua conta (GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN): funciona em "Meu Drive".
    2) Conta de serviço (GDRIVE_SA_KEY): só grava se a pasta estiver em um Drive Compartilhado, porque contas de
       serviço não têm espaço próprio em "Meu Drive".
    """
    cid, seg, ref = (os.environ.get(k, "") for k in ("GDRIVE_CLIENT_ID", "GDRIVE_CLIENT_SECRET", "GDRIVE_REFRESH_TOKEN"))
    if cid and seg and ref:
        cred = Credentials(None, refresh_token=ref, client_id=cid, client_secret=seg,
                           token_uri="https://oauth2.googleapis.com/token", scopes=ESCOPO)
    else:
        cred = service_account.Credentials.from_service_account_info(
            json.loads(os.environ["GDRIVE_SA_KEY"]), scopes=ESCOPO)
    return build("drive", "v3", credentials=cred, cache_discovery=False)


def achar(drive, pasta, nome):
    nome_q = nome.replace("\\", "\\\\").replace("'", "\\'")
    r = drive.files().list(q=f"'{pasta}' in parents and name='{nome_q}' and trashed=false",
                           fields="files(id,name)", pageSize=5, supportsAllDrives=True,
                           includeItemsFromAllDrives=True).execute()
    return (r.get("files") or [None])[0]


def enviar_pdf(drive, pasta, nome, conteudo):
    """Envia o PDF só se ainda não existir um arquivo com esse nome na pasta. Devolve (id, criado)."""
    existente = achar(drive, pasta, nome)
    if existente:
        return existente["id"], False
    media = MediaIoBaseUpload(io.BytesIO(conteudo), mimetype="application/pdf", resumable=False)
    f = drive.files().create(body={"name": nome, "parents": [pasta]}, media_body=media,
                             fields="id", supportsAllDrives=True).execute()
    return f["id"], True


def ler_controle(drive, pasta, nome):
    arq = achar(drive, pasta, nome)
    if not arq:
        return {"versao": 1, "notificacoes": {}}, None
    buf = io.BytesIO()
    dl = MediaIoBaseDownload(buf, drive.files().get_media(fileId=arq["id"], supportsAllDrives=True))
    pronto = False
    while not pronto:
        _, pronto = dl.next_chunk()
    return json.loads(buf.getvalue().decode("utf-8")), arq["id"]


def gravar_controle(drive, pasta, nome, controle, arq_id):
    media = MediaIoBaseUpload(io.BytesIO(json.dumps(controle, ensure_ascii=False, indent=1).encode("utf-8")),
                              mimetype="application/json", resumable=False)
    if arq_id:
        drive.files().update(fileId=arq_id, media_body=media, supportsAllDrives=True).execute()
        return arq_id
    return drive.files().create(body={"name": nome, "parents": [pasta]}, media_body=media,
                                fields="id", supportsAllDrives=True).execute()["id"]
