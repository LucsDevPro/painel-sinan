"""Baixa os PDFs de uma pasta do Google Drive para entrada/.

Usado pelo GitHub Actions. Variáveis de ambiente:
  GDRIVE_SA_KEY     JSON da chave da conta de serviço (Secret do repositório)
  GDRIVE_FOLDER_ID  ID da pasta do Drive (compartilhada com a conta de serviço)
"""
import io
import json
import os
import sys
from pathlib import Path

from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload

ENTRADA = Path(__file__).parent / "entrada"

def main():
    pasta = os.environ["GDRIVE_FOLDER_ID"]
    info = json.loads(os.environ["GDRIVE_SA_KEY"])
    cred = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/drive.readonly"])
    drive = build("drive", "v3", credentials=cred, cache_discovery=False)

    ENTRADA.mkdir(exist_ok=True)
    for antigo in ENTRADA.glob("*.pdf"):
        antigo.unlink()

    baixados, token = 0, None
    while True:
        resp = drive.files().list(
            q=f"'{pasta}' in parents and mimeType='application/pdf' and trashed=false",
            fields="nextPageToken, files(id, name)", pageSize=100, pageToken=token,
            supportsAllDrives=True, includeItemsFromAllDrives=True).execute()
        for f in resp.get("files", []):
            buf = io.BytesIO()
            dl = MediaIoBaseDownload(buf, drive.files().get_media(fileId=f["id"], supportsAllDrives=True))
            feito = False
            while not feito:
                _, feito = dl.next_chunk()
            nome = Path(f["name"]).name
            (ENTRADA / nome).write_bytes(buf.getvalue())
            baixados += 1
        token = resp.get("nextPageToken")
        if not token:
            break

    print(f"{baixados} PDF(s) baixado(s) do Drive.")
    if baixados == 0:
        # Evita apagar os dados publicados por engano (pasta errada, sem permissão...).
        print("Nenhum PDF encontrado: abortando para não zerar o painel.")
        sys.exit(1)

if __name__ == "__main__":
    main()
