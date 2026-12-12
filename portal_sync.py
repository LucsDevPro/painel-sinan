"""Coleta as notificações novas na Central de Notificações (notificacoes.php) e envia os PDFs ao Drive.

Só usa a página notificacoes.php com a conta autorizada. Não acessa admin.php nem nada administrativo.
Os logs não trazem nome, CPF, CNS, telefone, endereço ou dado clínico: só contagens e a forma das respostas.
Variáveis: PORTAL_URL, PORTAL_USERNAME, PORTAL_PASSWORD (Secrets), PORTAL_MODO (diagnostico|baseline|sincronizar).
"""
import json
import os
import re
import sys
import time
import unicodedata
from urllib.parse import urljoin

import requests

import portal_config as cfg

UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
PADROES_CSRF = [
    ("meta", re.compile(r"""<meta[^>]+name=["']csrf[-_]?token["'][^>]+content=["']([^"']+)["']""", re.I)),
    ("meta2", re.compile(r"""<meta[^>]+content=["']([^"']+)["'][^>]+name=["']csrf[-_]?token["']""", re.I)),
    ("js", re.compile(r"""csrf[_-]?token["']?\s*[:=]\s*["']([A-Za-z0-9+/=_\-]{16,})["']""", re.I)),
    ("input", re.compile(r"""<input[^>]+name=["']csrf_token["'][^>]+value=["']([^"']+)["']""", re.I)),
    ("input2", re.compile(r"""<input[^>]+value=["']([^"']+)["'][^>]+name=["']csrf_token["']""", re.I)),
]


class Falha(Exception):
    pass


def log(msg):
    print(msg, flush=True)


def curto(i):
    return str(i)[:8]


def cpf_formatos(cpf):
    """Tenta como digitado e, se for só número, também com a máscara 000.000.000-00 (o login.js aplica máscara)."""
    f = [cpf]
    d = re.sub(r"\D", "", cpf)
    if len(d) == 11:
        mascarado = f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
        f = [mascarado, d] if cpf == d else [cpf, mascarado]
    return list(dict.fromkeys(f))


def tem_form_login(html):
    return 'name="senha_login"' in html or "name='senha_login'" in html


def extrair_csrf(html, ordem=None):
    for nome, rx in PADROES_CSRF:
        if ordem and nome not in ordem:
            continue
        m = rx.search(html)
        if m:
            return m.group(1), nome
    return None, None


class Portal:
    def __init__(self):
        self.s = requests.Session()
        self.s.headers["User-Agent"] = "painel-sinan/1.0 (vigilancia epidemiologica)"
        self.csrf_xhr = None
        self.html = ""

    def get(self, url, **kw):
        kw.setdefault("timeout", cfg.TIMEOUT)
        r = self.s.get(url, **kw)
        time.sleep(0.4)
        return r

    def login(self):
        if not (cfg.USUARIO and cfg.SENHA):
            raise Falha("PORTAL_USERNAME/PORTAL_PASSWORD não configurados.")
        for tentativa, usuario in enumerate(cpf_formatos(cfg.USUARIO), 1):
            self.s.cookies.clear()
            r = self.get(cfg.PORTAL_URL)
            r.raise_for_status()
            token, _ = extrair_csrf(r.text, {"input", "input2"})
            if not token:
                if not tem_form_login(r.text):
                    self.html = r.text          # já entrou (sessão aberta sem login)
                    return
                raise Falha("Token CSRF do formulário de login não encontrado.")
            p = self.s.post(cfg.PORTAL_URL, data={"csrf_token": token, "cpf_login": usuario,
                                                  "senha_login": cfg.SENHA},
                            timeout=cfg.TIMEOUT, allow_redirects=True)
            p.raise_for_status()
            # HTTP 200 não prova nada: abre a página de novo e confere que o formulário de login sumiu.
            conf = self.get(cfg.PORTAL_URL)
            if conf.ok and not tem_form_login(conf.text):
                self.html = conf.text
                log(f"Login: ok (tentativa {tentativa}).")
                return
            log(f"Login: recusado na tentativa {tentativa}.")
        raise Falha("Login não confirmado (usuário/senha inválidos ou formulário diferente do esperado).")

    def cabecalhos_xhr(self):
        if self.csrf_xhr is None:
            self.csrf_xhr = extrair_csrf(self.html, {"meta", "meta2", "js"})[0] or ""
        h = {"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"}
        if self.csrf_xhr:
            h["X-CSRF-Token"] = self.csrf_xhr
        return h

    def listar_ids(self):
        textos = [self.html]
        if cfg.ROTA_LISTA:
            r = self.get(urljoin(cfg.PORTAL_URL, cfg.ROTA_LISTA), headers=self.cabecalhos_xhr())
            r.raise_for_status()
            textos = [r.text]
        ids = []
        for t in textos:
            ids += UUID.findall(t)
        return list(dict.fromkeys(i.lower() for i in ids))

    def carregar(self, nid):
        r = self.get(cfg.PORTAL_URL, params={"acao": "carregar", "id": nid}, headers=self.cabecalhos_xhr())
        r.raise_for_status()
        try:
            return r.json()
        except ValueError:
            raise Falha("Resposta de 'carregar' não é JSON (sessão expirou?).")

    def baixar_pdf(self, nid, agravo):
        params = {"id": nid, "agravo": agravo}
        if cfg.PARAMETRO_VER:
            params["ver"] = cfg.PARAMETRO_VER
        r = self.get(urljoin(cfg.PORTAL_URL, cfg.ROTA_PDF), params=params)
        r.raise_for_status()
        return r


def slug(txt):
    t = unicodedata.normalize("NFD", str(txt))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def achar_agravo(dados):
    """Procura o agravo na resposta (chaves com 'agravo'); prefere o que for 'slug'."""
    achados = []

    def andar(o, caminho=""):
        if isinstance(o, dict):
            for k, v in o.items():
                if "agravo" in k.lower() and isinstance(v, str) and v.strip():
                    achados.append((k.lower(), v.strip()))
                andar(v, caminho + "/" + k)
        elif isinstance(o, list):
            for v in o[:5]:
                andar(v, caminho)
    andar(dados)
    for k, v in achados:
        if "slug" in k:
            return v
    return slug(achados[0][1]) if achados else ""


def forma(o, nivel=0):
    """Estrutura sem valores: só nomes de chaves e tipos (seguro para o log público)."""
    if nivel > 3:
        return "…"
    if isinstance(o, dict):
        return {k: forma(v, nivel + 1) for k, v in list(o.items())[:40]}
    if isinstance(o, list):
        return [forma(o[0], nivel + 1)] if o else []
    return type(o).__name__


def diagnostico(p):
    log("== DIAGNÓSTICO (sem dados de pacientes) ==")
    _, quem = extrair_csrf(p.html, {"meta", "meta2", "js"})
    log(f"CSRF para chamadas AJAX: {'encontrado em ' + quem if quem else 'NÃO encontrado'}")
    srcs = sorted(set(re.findall(r"""<script[^>]+src=["']([^"']+)["']""", p.html, re.I)))
    log("Scripts da página: " + ", ".join(srcs[:15]))
    acoes = sorted(set(re.findall(r"""[?&]acao=([A-Za-z_]+)""", p.html)))
    log("Ações (acao=) citadas no HTML/JS da página: " + (", ".join(acoes) or "nenhuma"))
    fetches = sorted(set(m.strip()[:110] for m in re.findall(r"""fetch\(([^)]{0,110})""", p.html)))
    log("Chamadas fetch( no HTML/JS: " + (" | ".join(fetches[:12]) or "nenhuma"))
    ids = p.listar_ids()
    log(f"IDs (UUID) encontrados na página/lista: {len(ids)}")
    if not ids:
        log("Nenhum ID no HTML: a lista deve vir por AJAX. Use as ações acima para definir PORTAL_ROTA_LISTA.")
        return
    dados = p.carregar(ids[0])
    log("Forma da resposta de carregar: " + json.dumps(forma(dados), ensure_ascii=False))
    agr = achar_agravo(dados)
    log(f"Agravo identificado: {'sim (' + agr + ')' if agr else 'NÃO'}")
    if agr:
        r = p.baixar_pdf(ids[0], agr)
        log(f"PDF de teste: HTTP {r.status_code}, tipo {r.headers.get('content-type', '?')}, "
            f"{len(r.content)} bytes, começa com %PDF: {r.content[:5] == b'%PDF-'} (não foi salvo)")


def sincronizar(p, baseline=False):
    from drive_util import (agora, enviar_pdf, gravar_controle, ler_controle, servico_escrita)
    drive = servico_escrita()
    controle, ctrl_id = ler_controle(drive, cfg.PASTA_DRIVE, cfg.NOME_CONTROLE)
    registro = controle["notificacoes"]
    ids = p.listar_ids()
    if not ids:
        raise Falha("Nenhuma notificação encontrada na página/lista (formato diferente do esperado: rode o diagnóstico).")
    novas = [i for i in ids if registro.get(i, {}).get("status_envio") not in ("ok", "baseline")]
    stats = {"encontradas": len(ids), "novas": len(novas), "baixados": 0, "enviados": 0,
             "ignorados": len(ids) - len(novas), "erros": 0}
    try:
        for nid in novas[:200]:
            reg = registro.setdefault(nid, {"id": nid, "identificada_em": agora(), "pdf": "", "drive_id": "",
                                            "status_download": "pendente", "status_envio": "pendente",
                                            "ultima_tentativa": "", "erro": ""})
            reg["ultima_tentativa"] = agora()
            if baseline:
                reg["status_envio"] = reg["status_download"] = "baseline"
                continue
            try:
                agravo = achar_agravo(p.carregar(nid))
                if not agravo:
                    raise Falha("agravo não identificado")
                r = p.baixar_pdf(nid, agravo)
                if r.content[:5] != b"%PDF-" or len(r.content) < 1500:
                    raise Falha(f"resposta não é um PDF válido (tipo {r.headers.get('content-type', '?')})")
                reg["status_download"] = "ok"
                stats["baixados"] += 1
                nome = f"{cfg.PREFIXO_ARQUIVO}{nid}.pdf"
                drive_id, criado = enviar_pdf(drive, cfg.PASTA_DRIVE, nome, r.content)
                reg.update(pdf=nome, drive_id=drive_id, status_envio="ok", erro="")
                stats["enviados"] += 1 if criado else 0
                stats["ignorados"] += 0 if criado else 1
            except Exception as e:                      # uma falha não derruba as outras notificações
                stats["erros"] += 1
                status = getattr(getattr(e, "response", None), "status_code", "")
                reg["erro"] = f"{type(e).__name__}" + (f" HTTP {status}" if status else f": {str(e)[:120]}")
                if reg["status_envio"] != "ok":
                    reg["status_envio"] = "erro"
                log(f"Erro na notificação {curto(nid)}…: {reg['erro']}")
    finally:
        gravar_controle(drive, cfg.PASTA_DRIVE, cfg.NOME_CONTROLE, controle, ctrl_id)
    return stats


def main():
    modo = cfg.MODO
    log(f"Coleta no portal (modo: {modo}).")
    p = Portal()
    try:
        p.login()
        if modo == "diagnostico":
            diagnostico(p)
            return 0
        s = sincronizar(p, baseline=(modo == "baseline"))
    except (Falha, requests.RequestException) as e:
        st = getattr(getattr(e, "response", None), "status_code", "")
        log(f"::error::Coleta interrompida: {type(e).__name__}" + (f" HTTP {st}" if st else f": {str(e)[:160]}"))
        return 1
    log("\nEXECUÇÃO CONCLUÍDA\n"
        f"Notificações encontradas: {s['encontradas']}\nNovas notificações: {s['novas']}\n"
        f"PDFs baixados: {s['baixados']}\nPDFs enviados: {s['enviados']}\n"
        f"Duplicados ignorados: {s['ignorados']}\nErros: {s['erros']}")
    if s["erros"]:
        log(f"::warning::{s['erros']} notificação(ões) com erro; serão tentadas de novo na próxima execução.")
        if s["erros"] >= s["novas"] and s["novas"] and modo != "baseline":
            return 1          # nada deu certo: não segue como se a coleta tivesse funcionado
    return 0


if __name__ == "__main__":
    sys.exit(main())
