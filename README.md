# Painel SINAN — protótipo inicial

Este projeto lê PDFs digitalizados do formulário SINAN de investigação de dengue e chikungunya, tenta extrair nome, bairro, logradouro, número, agravo e data da notificação, e monta uma tabela HTML com filtros e cópia.

## Estrutura

- `entrada/`: coloque os PDFs aqui.
- `processar.py`: OCR e extração.
- `docs/index.html`, `docs/style.css`, `docs/app.js`: painel web (estrutura, estilo e lógica separados). A tabela tem ordenação por coluna e filtros por semana, doença, bairro, busca e "só para revisar".
- `docs/notificacoes.json`: dados usados pelo painel (gerado).
- `docs/notificacoes.csv`: planilha (gerada).
- `.github/workflows/processar.yml`: executa ao adicionar PDFs e disponibiliza os resultados como artefato da execução.

## Testar no computador

1. Instale Python 3.12 ou superior.
2. Instale Tesseract OCR e o pacote de idioma português (`por`).
3. Execute `pip install -r requirements.txt`.
4. Copie os PDFs para `entrada/`.
5. Execute `python processar.py`.
6. Abra `docs/index.html` em um servidor local (por exemplo: `python -m http.server 8000 --directory docs`).

A faixa etária é calculada pela data de nascimento (campo 9) na data da notificação. Se ela não for legível, o registro vai para revisão.

## Calibração da leitura

As regiões lidas ficam no início de `processar.py` (`CAMPOS`, `CAMPOS_CAIXAS`, `CAMPO_AGRAVO`), em coordenadas de 0 a 1 da página. Foram calibradas com a ficha de investigação de dengue/chikungunya (SVS, 14/03/2016) em PDF digital. Campos em caixinhas (número, data) têm as linhas das caixas apagadas antes do OCR. Se a digitalização sair deslocada ou o modelo da ficha mudar, ajuste essas coordenadas.

## Importante: validar antes de usar

Este é um protótipo de OCR baseado no modelo de ficha enviado. O posicionamento dos campos pode variar entre digitalizações. O OCR pode errar letras, números, datas e caixas marcadas. Todo registro com `revisar=true` deve ser conferido manualmente. Faça testes com vários PDFs antes de utilizar os dados em atividades de campo.

A semana epidemiológica está calculada com calendário que inicia no domingo; confirme a regra oficial adotada pela vigilância municipal e ajuste `semana_epi()` se necessário.

## Privacidade

As notificações contêm dados pessoais sensíveis de saúde. Não publique os PDFs, `notificacoes.json`, CSV ou o painel com dados identificáveis em GitHub Pages público. Repositório privado, por si só, não garante que um site publicado pelo Pages tenha autenticação. Antes de publicar, proteja o acesso com uma camada de autenticação apropriada (por exemplo, Cloudflare Access) e avalie as regras institucionais/LGPD. O workflow deste protótipo não publica o site; apenas gera os arquivos como artefato privado da execução do GitHub Actions.

## Atualização automática pelo Drive

Os PDFs ficam só na pasta do Google Drive. O workflow `Atualizar painel a partir do Drive` roda todo dia ao meio-dia (horário de Manaus), baixa os PDFs, extrai os campos e atualiza `docs/notificacoes.json`. Também dá para rodar na hora em **Actions → Atualizar painel a partir do Drive → Run workflow**.

Configuração única:
1. No Google Cloud, crie um projeto, ative a **Google Drive API** e crie uma **conta de serviço**; gere uma chave JSON.
2. No Drive, compartilhe a pasta com o e-mail da conta de serviço (permissão de leitor).
3. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**, nome `GDRIVE_SA_KEY`, valor = o conteúdo do JSON.
4. Se trocar a pasta, atualize `GDRIVE_FOLDER_ID` no workflow.

## Recursos de vigilância

- **Prazo do bloqueio:** 14 dias a partir da data da notificação (`DIAS_PRAZO` em `docs/app.js`). Pendentes e "não feitos" ficam em âmbar nos últimos 3 dias e em vermelho depois do prazo. O filtro Bloqueio tem a opção "Atrasado".
- **Abrir no mapa:** link do Google Maps com rua, número e bairro. "Agrupar por bairro" e "Rota do dia" (pendentes agrupados por bairro) ajudam a montar o roteiro.
- **Alertas de agrupamento:** 2 ou mais casos na mesma rua ou no mesmo bairro em até 7 dias (`JANELA_DIAS`).
- **Casos por bairro:** blocos por bairro na semana escolhida, comparados com a semana anterior (não é um mapa geográfico).
- **Boletim em PDF:** botão "Boletim em PDF" abre a impressão do navegador; escolha "Salvar como PDF". O arquivo é gerado no navegador e não vai para o repositório.
- **Bairro e rua:** nome completo, com a primeira letra de cada palavra maiúscula. Vila, Residencial, Jardim, Parque, Conjunto, Loteamento, Núcleo e Distrito viram Vl., Res., Jd., Pq., Cj., Lot., Núc. e Dist. (`PREFIXOS_BAIRRO` em `processar.py`).

## Coleta automática no portal (portal_sync.py)

Fluxo diário: `portal_sync.py` → `drive_sync.py` → `processar.py`. Usa só `notificacoes.php` com a conta autorizada (nada de `admin.php`).
O passo só roda quando o Secret `PORTAL_USERNAME` existe; sem ele o painel continua funcionando como antes.

**Secrets:** `PORTAL_URL` (opcional), `PORTAL_USERNAME` (CPF), `PORTAL_PASSWORD`, mais UMA forma de gravar no Drive:
- `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN` (sua conta; funciona em "Meu Drive"; gere com `scripts/gerar_token_drive.py`), ou
- `GDRIVE_SA_KEY` com permissão de Editor, só se a pasta estiver em um **Drive Compartilhado** (conta de serviço não tem espaço próprio em "Meu Drive").

**Primeira vez (nesta ordem), em Actions > Atualizar painel > Run workflow > modo:**
1. `diagnostico`: entra no portal e imprime só a estrutura (sem dados de pacientes). Serve para confirmar o login, o formato da lista e a rota do PDF.
2. `baseline`: se o Drive já tem as fichas colocadas à mão, marca o que existe no portal como visto, sem baixar (evita fichas duplicadas).
3. `sincronizar`: baixa as novas, envia ao Drive como `NOTIFICACAO_<id>.pdf` e segue para o OCR. É o modo do agendamento diário.

**Controle de duplicidade:** `_controle_portal.json`, guardado na própria pasta do Drive (privado). Guarda id, data, nome do PDF, id no Drive, status de download e envio, última tentativa e erro. Antes de enviar, o Drive também é consultado pelo nome do arquivo, então repetir a execução não duplica nada.

**Logs:** só contagens (encontradas, novas, baixadas, enviadas, duplicadas, erros). Os logs do Actions de um repositório público são públicos, por isso nada de paciente é impresso.
