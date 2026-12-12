"""Gera o GDRIVE_REFRESH_TOKEN (rode UMA vez, no seu computador).

1. Google Cloud > APIs e serviços > Credenciais > Criar credenciais > ID do cliente OAuth > "App para computador".
2. Baixe o JSON e rode:  python scripts/gerar_token_drive.py caminho/do/client_secret.json
3. Entre com a conta dona da pasta "Notificações". Copie o refresh token impresso para o Secret GDRIVE_REFRESH_TOKEN
   (e client_id / client_secret para GDRIVE_CLIENT_ID / GDRIVE_CLIENT_SECRET). Nunca cole isso no chat.
Requer: pip install google-auth-oauthlib
"""
import json
import sys

from google_auth_oauthlib.flow import InstalledAppFlow

info = json.load(open(sys.argv[1]))
dados = info.get("installed") or info.get("web")
fluxo = InstalledAppFlow.from_client_secrets_file(sys.argv[1], ["https://www.googleapis.com/auth/drive"])
cred = fluxo.run_local_server(port=0, access_type="offline", prompt="consent")
print("\nGDRIVE_CLIENT_ID     =", dados["client_id"])
print("GDRIVE_CLIENT_SECRET =", dados["client_secret"])
print("GDRIVE_REFRESH_TOKEN =", cred.refresh_token)
