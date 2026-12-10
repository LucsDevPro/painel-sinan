from pathlib import Path
from datetime import datetime, date
import json, re, hashlib, unicodedata

import fitz
import pytesseract
from PIL import Image, ImageEnhance, ImageFilter

BASE = Path(__file__).parent
ENTRADA = BASE / "entrada"
PROCESSADOS = BASE / "processados"
SITE = BASE / "site"
JSON_OUT = SITE / "notificacoes.json"
CSV_OUT = SITE / "notificacoes.csv"

# Coordenadas normalizadas (0 a 1) aproximadas do modelo SINAN enviado.
# Se o formulário mudar, ajuste estas regiões e teste com novos PDFs.
CAMPOS = {
    "nome":       (0.050, 0.285, 0.635, 0.310),
    "bairro":     (0.050, 0.463, 0.202, 0.480),
    "logradouro": (0.205, 0.463, 0.725, 0.480),
    "numero":     (0.050, 0.490, 0.202, 0.510),
    "agravo":     (0.610, 0.182, 0.640, 0.202),
    "data":       (0.670, 0.190, 0.975, 0.210),
}

def normalizar(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).strip()

def ocr_crop(img, coords, whitelist=None):
    w, h = img.size
    x1, y1, x2, y2 = coords
    crop = img.crop((int(x1*w), int(y1*h), int(x2*w), int(y2*h)))
    crop = crop.resize((max(1, crop.width*4), max(1, crop.height*4)))
    crop = ImageEnhance.Contrast(crop.convert("L")).enhance(2.2)
    crop = crop.filter(ImageFilter.SHARPEN)
    config = "--psm 7"
    if whitelist:
        config += f" -c tessedit_char_whitelist={whitelist}"
    return pytesseract.image_to_string(crop, lang="por", config=config).strip()

def renderizar(pdf_path):
    doc = fitz.open(pdf_path)
    # A ficha SINAN de investigação usa a primeira página para os campos de interesse.
    page = doc[0]
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
    texto = pytesseract.image_to_string(img, lang="por", config="--psm 6")
    doc.close()
    return img, texto

def limpar_campo(valor):
    valor = re.sub(r"[\[\]|_]+", " ", valor or "")
    return re.sub(r"\s+", " ", valor).strip(" :-")

def abreviar_nome(nome):
    partes = [p for p in normalizar(nome).split() if p]
    if not partes:
        return ""
    if len(partes) == 1:
        return partes[0].title()
    return partes[0].title() + " " + " ".join(p[0].upper() + "." for p in partes[1:])

def extrair_data(texto, crop_data):
    # Primeiro tenta reconhecer a data no recorte do campo 3.
    candidatos = [crop_data, texto]
    for origem in candidatos:
        origem = origem.replace("|", "/").replace(" ", "")
        m = re.search(r"(?<!\d)(\d{2})[/.-](\d{2})[/.-](20\d{2})(?!\d)", origem)
        if m:
            try:
                return datetime.strptime("/".join(m.groups()), "%d/%m/%Y").date().isoformat()
            except ValueError:
                pass
    return ""

def semana_epi(data_iso):
    if not data_iso:
        return None
    d = date.fromisoformat(data_iso)
    # Calendário epidemiológico CDC: semana inicia no domingo.
    # Conferir a regra oficial adotada pelo município antes de fechar relatórios.
    domingo = d.toordinal() - ((d.weekday() + 1) % 7)
    ano = date.fromordinal(domingo + 3).year
    primeiro = date(ano, 1, 4)
    inicio = primeiro.toordinal() - ((primeiro.weekday() + 1) % 7)
    return {"ano": ano, "semana": ((domingo - inicio) // 7) + 1}

def classificar_agravo(crop):
    digitos = re.findall(r"[12]", crop)
    if len(digitos) == 1:
        return {"1": "Dengue", "2": "Chikungunya"}[digitos[0]]
    # Sem leitura inequívoca, não inventa classificação.
    return "REVISAR"

def id_registro(nome, data_iso, endereco, arquivo):
    base = "|".join([normalizar(nome).upper(), data_iso, normalizar(endereco).upper(), arquivo])
    return hashlib.sha256(base.encode("utf-8")).hexdigest()[:16]

def processar_pdf(pdf_path):
    img, texto = renderizar(pdf_path)
    valores = {k: ocr_crop(img, v) for k, v in CAMPOS.items()}
    nome = limpar_campo(valores["nome"])
    bairro = limpar_campo(valores["bairro"])
    logradouro = limpar_campo(valores["logradouro"])
    numero = limpar_campo(valores["numero"])
    data_iso = extrair_data(texto, valores["data"])
    agravo = classificar_agravo(valores["agravo"])
    semana = semana_epi(data_iso)

    endereco = " ".join(p for p in [logradouro, numero, bairro] if p)
    pendencias = []
    if not nome: pendencias.append("nome")
    if not logradouro: pendencias.append("logradouro")
    if not bairro: pendencias.append("bairro")
    if not data_iso: pendencias.append("data da notificação")
    if agravo == "REVISAR": pendencias.append("dengue/chikungunya")

    return {
        "id": id_registro(nome, data_iso, endereco, pdf_path.name),
        "arquivo": pdf_path.name,
        "nome_exibicao": abreviar_nome(nome),
        "bairro": bairro,
        "logradouro": logradouro,
        "numero": numero,
        "endereco": endereco,
        "doenca": agravo,
        "data_notificacao": data_iso,
        "ano_epi": semana["ano"] if semana else None,
        "semana_epi": semana["semana"] if semana else None,
        "revisar": bool(pendencias),
        "pendencias": pendencias,
    }

def main():
    ENTRADA.mkdir(exist_ok=True)
    PROCESSADOS.mkdir(exist_ok=True)
    SITE.mkdir(exist_ok=True)
    registros = []
    for pdf in sorted(ENTRADA.glob("*.pdf")):
        try:
            r = processar_pdf(pdf)
            registros.append(r)
            destino = PROCESSADOS / pdf.name
            if not destino.exists():
                destino.write_bytes(pdf.read_bytes())
            print(f"{pdf.name}: semana={r['semana_epi']} doença={r['doenca']} revisar={r['revisar']}")
        except Exception as e:
            print(f"ERRO em {pdf.name}: {e}")

    # JSON alimenta a página HTML. Não publicar em hospedagem pública com dados identificáveis.
    JSON_OUT.write_text(json.dumps(registros, ensure_ascii=False, indent=2), encoding="utf-8")
    import csv
    campos = ["nome_exibicao","bairro","logradouro","numero","doenca","data_notificacao","ano_epi","semana_epi","revisar","arquivo"]
    with CSV_OUT.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=campos)
        writer.writeheader()
        for r in registros:
            writer.writerow({k:r.get(k,"") for k in campos})
    print(f"Concluído: {len(registros)} PDF(s).")

if __name__ == "__main__":
    main()
