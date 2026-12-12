"""Configurações da coleta no portal. Nenhuma credencial fica aqui: tudo vem de variáveis de ambiente
(GitHub Secrets). Só a página notificacoes.php é usada; admin.php nunca é acessado."""
import os

PORTAL_URL = os.environ.get("PORTAL_URL", "https://www.smsapp.com.br/inicio/vig/notificacoes.php")
USUARIO = os.environ.get("PORTAL_USERNAME", "")
SENHA = os.environ.get("PORTAL_PASSWORD", "")

# diagnostico: entra, olha a estrutura da página e imprime SÓ a forma (sem dados de pacientes). Não baixa nada.
# baseline:    marca tudo o que já existe no portal como "visto" sem baixar (use na 1ª vez, se o Drive já tem as fichas).
# sincronizar: baixa as notificações novas e envia ao Drive.
MODO = os.environ.get("PORTAL_MODO", "sincronizar").strip().lower()

# Rota de impressão do PDF, relativa à página notificacoes.php (observada: ../impressos/notificacao/index.php).
ROTA_PDF = os.environ.get("PORTAL_ROTA_PDF", "../impressos/notificacao/index.php")
PARAMETRO_VER = os.environ.get("PORTAL_PDF_VER", "")        # ex.: "1" se a rota exigir &ver=1

# Rota que devolve a lista de notificações, se existir (ex.: "?acao=listar"). Vazio = ler os IDs do HTML da página.
ROTA_LISTA = os.environ.get("PORTAL_ROTA_LISTA", "")

PREFIXO_ARQUIVO = "NOTIFICACAO_"          # NOTIFICACAO_<id>.pdf, sem dados pessoais no nome
NOME_CONTROLE = "_controle_portal.json"    # guardado na própria pasta do Drive (privado, persistente)
PASTA_DRIVE = os.environ.get("GDRIVE_FOLDER_ID", "1eeG-cLa5TAhdFvvdlo-E4Qj4U2921glO")
TIMEOUT = 40
