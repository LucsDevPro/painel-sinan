// Painel SINAN — lê notificacoes.json (gerado por processar.py) e monta a tabela.

const $ = id => document.getElementById(id);

// Aviso rápido no rodapé da tela.
function aviso(texto, tipo = "ok") {
  const el = document.createElement("div");
  el.className = "aviso " + tipo;
  el.textContent = texto;
  $("avisos").append(el);
  setTimeout(() => { el.classList.add("saindo"); setTimeout(() => el.remove(), 260); }, 2600);
}

const semanaLabel = r => r.semana_epi ? `SE ${r.semana_epi}/${r.ano_epi}` : "Sem semana";
const semanaChave = r => r.semana_epi ? r.ano_epi * 100 + r.semana_epi : 0;
const dataBR = iso => iso ? iso.split("-").reverse().join("/") : "";

const ORDEM_FAIXAS = ["< 1 ano","1 a 4 anos","5 a 9 anos","10 a 14 anos","15 a 19 anos",
  "20 a 29 anos","30 a 39 anos","40 a 49 anos","50 a 59 anos","60+ anos"];

// Uma única definição de colunas alimenta cabeçalho, tabela, cópia e CSV.
const COLUNAS = [
  { id: "paciente", titulo: "Paciente",   texto: r => r.nome_exibicao,        ordem: r => r.nome_exibicao || "" },
  { id: "bairro",   titulo: "Bairro",     texto: r => r.bairro,               ordem: r => r.bairro || "" },
  { id: "rua",      titulo: "Logradouro", texto: r => r.logradouro,           ordem: r => r.logradouro || "" },
  { id: "numero",   titulo: "Nº",         texto: r => r.numero,               ordem: r => r.numero || "" },
  { id: "faixa",    titulo: "Faixa etária", texto: r => r.faixa_etaria,       ordem: r => ORDEM_FAIXAS.indexOf(r.faixa_etaria) },
  { id: "doenca",   titulo: "Doença",     texto: r => r.doenca,               ordem: r => r.doenca || "" },
  { id: "unidade",  titulo: "Unidade de saúde", texto: r => r.unidade,      ordem: r => r.unidade || "" },
  { id: "data",     titulo: "Data",       texto: r => dataBR(r.data_notificacao), ordem: r => r.data_notificacao || "" },
  { id: "bloqueio", titulo: "Bloqueio",   texto: textoBloq,                   ordem: r => ["pendente", "nao", "feito"].indexOf(estadoBloq(r)) },
  { id: "semana",   titulo: "Semana",     texto: semanaLabel,                 ordem: semanaChave },
];

// Motivos para o bloqueio não ter sido feito (edite esta lista para trocar as opções).
const MOTIVOS = ["Chuva", "Vento", "Falta de equipe", "Outro"];

// Bloqueios ficam salvos neste navegador, ligados ao id da notificação.
const CHAVE_BLOQ = "painel_sinan_bloqueios_v1";
let bloqueios = {};
try { bloqueios = JSON.parse(localStorage.getItem(CHAVE_BLOQ) || "{}"); } catch (e) { bloqueios = {}; }
function salvarBloqueios() {
  try { localStorage.setItem(CHAVE_BLOQ, JSON.stringify(bloqueios)); }
  catch (e) { $("status").textContent = "Não foi possível salvar os bloqueios neste navegador."; }
}
// ---- Sincronização com a planilha do Google (opcional; veja config.js) ----
const API = window.BLOQUEIO_API || {};
const CHAVE_FILA = "painel_sinan_fila_v1";
let fila = [];
try { fila = JSON.parse(localStorage.getItem(CHAVE_FILA) || "[]"); } catch (e) { fila = []; }
const salvarFila = () => { try { localStorage.setItem(CHAVE_FILA, JSON.stringify(fila)); } catch (e) {} };

function avisoSync(texto) { const el = $("sync"); if (el) el.textContent = texto; }

async function postar(corpo) {
  // text/plain evita a verificação prévia (CORS) que o Apps Script não responde.
  const res = await fetch(API.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ chave: API.chave, ...corpo }) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.erro || "erro");
}

async function enviarFila(notificar = false) {
  if (!API.url) return;
  let falhou = false;
  for (const id of [...fila]) {
    const r = dados.find(x => x.id === id);
    const b = bloqueios[id] || {};
    try {
      await postar({ id, paciente: r ? r.nome_exibicao : "", bairro: r ? r.bairro : "", logradouro: r ? r.logradouro : "",
        numero: r ? r.numero : "", semana: r ? semanaLabel(r) : "", unidade: r ? r.unidade : "",
        status: b.status || "", motivo: b.motivo || "", outro: b.outro || "", data: b.data || "" });
      fila = fila.filter(x => x !== id); salvarFila();
    } catch (e) { falhou = true; break; }
  }
  avisoSync(falhou
    ? "Sem conexão com a planilha. As marcações estão salvas neste aparelho e serão enviadas depois."
    : "Bloqueios salvos na planilha.");
  if (notificar) falhou ? aviso("Sem conexão: salvo só neste aparelho", "erro") : aviso("Bloqueio salvo na planilha");
}

function gravarBloqueio(r, valor) {
  if (valor) bloqueios[r.id] = valor; else delete bloqueios[r.id]; // sem valor = volta a "pendente"
  salvarBloqueios();
  if (API.url) {
    if (!fila.includes(r.id)) fila.push(r.id);
    salvarFila();
    avisoSync("Salvando na planilha…");
    enviarFila(true);
  }
  render();
}

async function carregarBloqueios() {
  if (!API.url) { avisoSync("Bloqueios salvos só neste navegador."); return; }
  avisoSync("Carregando bloqueios da planilha…");
  try {
    const res = await fetch(API.url);
    const remoto = await res.json();
    const versaoScript = remoto._v; delete remoto._v;
    const local = bloqueios;
    bloqueios = remoto;
    fila.forEach(id => { if (local[id]) bloqueios[id] = local[id]; else delete bloqueios[id]; }); // o que ainda não foi enviado vale mais
    // Script novo (v2): reenvia uma vez as marcações existentes para completar bairro, rua e número na planilha.
    try {
      if (versaoScript >= 2 && !localStorage.getItem("painel_sinan_enderecos_v1")) {
        Object.keys(bloqueios).forEach(id => { if (!fila.includes(id)) fila.push(id); });
        salvarFila();
        localStorage.setItem("painel_sinan_enderecos_v1", "1");
      }
    } catch (e) {}
    salvarBloqueios();
    render();
    await enviarFila();
  } catch (e) {
    avisoSync("Não foi possível ler a planilha. Mostrando os bloqueios salvos neste aparelho.");
  }
}
window.addEventListener("online", () => enviarFila());

const estadoBloq = r => (bloqueios[r.id] && bloqueios[r.id].status) || "pendente";
function textoBloq(r) {
  const b = bloqueios[r.id] || {};
  if (b.status === "feito") return "Feito" + (b.data ? " em " + dataBR(b.data) : "");
  if (b.status === "nao") {
    const m = b.motivo === "Outro" ? (b.outro || "outro motivo") : (b.motivo || "motivo não informado");
    return "Não feito (" + m.toLowerCase() + ")";
  }
  return "Pendente";
}
// Texto do bloqueio para o resumo do WhatsApp: situação e, se não foi feito, o motivo.
function motivoBloq(r) {
  const b = bloqueios[r.id] || {};
  const m = b.motivo === "Outro" ? (b.outro || "outro motivo") : (b.motivo || "motivo não informado");
  return m.toLowerCase();
}
function bloqResumo(r) {
  const b = bloqueios[r.id] || {};
  if (b.status === "feito") return "✅ Feito" + (b.data ? " em " + dataBR(b.data) : "");
  if (b.status === "nao") return "❌ Não feito. Motivo: " + motivoBloq(r);
  return "⏳ Pendente";
}
const hojeISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

let dados = [];
let ordenacao = { col: "data", dir: -1 }; // mais recentes primeiro

function filtrados(ignorar = []) {
  const v = id => ignorar.includes(id) ? "" : $(id).value;
  const s = v("semana"), d = v("doenca"), b = v("bairro"), f = v("faixa"), u = v("unidade"), bl = v("bloqueio");
  const q = $("busca").value.trim().toLowerCase(), so = $("soRevisar").checked;
  const col = COLUNAS.find(c => c.id === ordenacao.col);
  return dados
    .filter(r =>
      (!s || semanaLabel(r) === s) &&
      (!d || r.doenca === d) &&
      (!b || r.bairro === b) &&
      (!f || r.faixa_etaria === f) &&
      (!u || r.unidade === u) &&
      (!bl || estadoBloq(r) === bl) &&
      (!so || r.revisar) &&
      [r.nome_exibicao, r.bairro, r.logradouro, r.numero, r.unidade].join(" ").toLowerCase().includes(q))
    .sort((a, b2) => {
      const x = col.ordem(a), y = col.ordem(b2);
      const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR", { numeric: true });
      return c * ordenacao.dir;
    });
}

function sincronizarOrdenar() {
  const sel = $("ordenar");
  if (!sel.options.length) COLUNAS.forEach(c => sel.append(new Option(c.titulo, c.id)));
  sel.value = ordenacao.col;
  $("ordemDir").textContent = ordenacao.dir === 1 ? "▲" : "▼";
}
$("ordenar").onchange = e => {
  ordenacao = { col: e.target.value, dir: e.target.value === "data" ? -1 : 1 };
  montarCabecalho(); render();
};
$("ordemDir").onclick = () => { ordenacao = { ...ordenacao, dir: -ordenacao.dir }; montarCabecalho(); render(); };

function montarCabecalho() {
  sincronizarOrdenar();
  const tr = $("cabecalho");
  tr.innerHTML = "";
  COLUNAS.forEach(c => {
    const th = document.createElement("th");
    const ativo = ordenacao.col === c.id;
    th.setAttribute("aria-sort", ativo ? (ordenacao.dir === 1 ? "ascending" : "descending") : "none");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = c.titulo;
    const seta = document.createElement("span");
    seta.className = "seta";
    seta.textContent = ativo ? (ordenacao.dir === 1 ? "▲" : "▼") : "";
    btn.append(seta);
    btn.onclick = () => {
      ordenacao = { col: c.id, dir: ativo ? -ordenacao.dir : 1 };
      montarCabecalho();
      render();
    };
    th.append(btn);
    tr.append(th);
  });
}

function controleBloqueio(r) {
  const b = bloqueios[r.id] || {};
  const wrap = document.createElement("div");
  wrap.className = "bloq";
  const grupo = document.createElement("div");
  grupo.className = "bloq-bot";
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", "Bloqueio de " + (r.nome_exibicao || "notificação"));
  [["feito", "Feito"], ["nao", "Não feito"]].forEach(([estado, rotulo]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = rotulo;
    const ligado = b.status === estado;
    if (ligado) btn.className = "on-" + estado;
    btn.setAttribute("aria-pressed", ligado);
    btn.onclick = () => {
      // clicar de novo no botão ativo volta a "pendente"
      gravarBloqueio(r, ligado ? null : (estado === "feito" ? { status: "feito", data: hojeISO() } : { status: "nao", motivo: "" }));
    };
    grupo.append(btn);
  });
  wrap.append(grupo);

  if (b.status === "nao") {
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", "Motivo do bloqueio não realizado");
    sel.append(new Option("Escolha o motivo", ""));
    MOTIVOS.forEach(m => sel.append(new Option(m, m)));
    sel.value = b.motivo || "";
    sel.onchange = () => gravarBloqueio(r, { status: "nao", motivo: sel.value, outro: "" });
    wrap.append(sel);
    if (b.motivo === "Outro") {
      const txt = document.createElement("input");
      txt.type = "text"; txt.maxLength = 60; txt.placeholder = "Qual motivo?";
      txt.setAttribute("aria-label", "Descreva o motivo");
      txt.value = b.outro || "";
      txt.onchange = () => gravarBloqueio(r, { ...bloqueios[r.id], outro: txt.value.trim() });
      wrap.append(txt);
    }
    if (!b.motivo) { const p = document.createElement("span"); p.className = "bloq-pend"; p.textContent = "Falta informar o motivo"; wrap.append(p); }
  } else if (b.status === "feito") {
    const i = document.createElement("span");
    i.className = "info"; i.textContent = "Feito em " + dataBR(b.data);
    wrap.append(i);
  } else {
    const i = document.createElement("span");
    i.className = "bloq-pend"; i.textContent = "Pendente";
    wrap.append(i);
  }
  return wrap;
}

function celula(c, r) {
  const td = document.createElement("td");
  td.dataset.label = c.titulo;
  const v = c.texto(r);
  if (c.id === "faixa" && v) {
    const span = document.createElement("span");
    span.className = "faixa-tag";
    span.textContent = v;
    td.append(span);
  } else if (c.id === "bloqueio") {
    td.append(controleBloqueio(r));
  } else if (c.id === "doenca") {
    const span = document.createElement("span");
    span.className = "tag " + (v === "Dengue" ? "dengue" : v === "Chikungunya" ? "chik" : "review");
    span.textContent = v || "REVISAR";
    td.append(span);
  } else {
    td.textContent = v || "—";
  }
  return td;
}

let primeiraRender = true;

function render() {
  const arr = filtrados();
  const corpo = $("linhas");
  corpo.innerHTML = "";
  if (!primeiraRender) { corpo.classList.remove("troca"); void corpo.offsetWidth; corpo.classList.add("troca"); }
  arr.forEach((r, i) => {
    const tr = document.createElement("tr");
    if (primeiraRender && i < 14) { tr.classList.add("entra"); tr.style.animationDelay = (i * 45) + "ms"; }
    if (r.revisar) {
      tr.className = "revisar";
      tr.title = "Conferir manualmente: " + (r.pendencias || []).join(", ");
    }
    COLUNAS.forEach(c => tr.append(celula(c, r)));
    corpo.append(tr);
  });
  if (!arr.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = COLUNAS.length;
    td.className = "vazio";
    td.textContent = dados.length ? "Nenhum registro com esses filtros." : "Sem registros.";
    tr.append(td);
    corpo.append(tr);
  }
  $("status").textContent = `Exibindo ${arr.length} de ${dados.length} registros.`;
  primeiraRender = false;
  atualizarCartoes(arr);
  atualizarGraficos();
  contarFiltros();
  if (!$("resumoBox").hidden) atualizarResumo();
}

// Botão "Filtros": mostra quantos estão ativos, mesmo com o painel fechado.
function contarFiltros() {
  const n = ["semana", "doenca", "bairro", "faixa", "unidade", "bloqueio"].filter(id => $(id).value).length
    + ($("soRevisar").checked ? 1 : 0);
  $("filtrosQtd").textContent = n;
  $("filtrosQtd").hidden = n === 0;
}

$("filtrosBtn").onclick = () => {
  const box = $("filtrosBox");
  box.hidden = !box.hidden;
  $("filtrosBtn").setAttribute("aria-expanded", String(!box.hidden));
};

function preencherFiltros() {
  const semanas = [...new Map(dados.filter(r => r.semana_epi).map(r => [semanaLabel(r), semanaChave(r)]))]
    .sort((a, b) => b[1] - a[1]); // semana mais recente primeiro
  semanas.forEach(([s]) => $("semana").append(new Option(s, s)));
  ORDEM_FAIXAS.forEach(f => $("faixa").append(new Option(f, f)));
  [...new Set(dados.map(r => r.unidade).filter(Boolean))]
    .sort((x, y) => x.localeCompare(y, "pt-BR"))
    .forEach(u => $("unidade").append(new Option(u, u)));
  [...new Set(dados.map(r => r.bairro).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"))
    .forEach(b => $("bairro").append(new Option(b, b)));
}

const reduzMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;

function animarNumero(el, alvo) {
  const de = el._valor ?? 0;
  el._valor = alvo;
  if (reduzMovimento || de === alvo) { el.textContent = alvo; return; }
  const inicio = performance.now(), dur = 650;
  const passo = agora => {
    const t = Math.min(1, (agora - inicio) / dur);
    el.textContent = Math.round(de + (alvo - de) * (1 - Math.pow(1 - t, 3)));
    if (t < 1 && el._valor === alvo) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

function atualizarCartoes(arr) {
  animarNumero($("total"), arr.length);
  animarNumero($("dengue"), arr.filter(r => r.doenca === "Dengue").length);
  animarNumero($("chik"), arr.filter(r => r.doenca === "Chikungunya").length);
  animarNumero($("revisar"), arr.filter(r => r.revisar).length);
  animarNumero($("bloqPend"), arr.filter(r => estadoBloq(r) === "pendente").length);
  const feitos = arr.filter(r => estadoBloq(r) === "feito").length;
  const pct = arr.length ? Math.round(feitos / arr.length * 100) : 0;
  $("anelProg").style.strokeDashoffset = 113.1 * (1 - pct / 100);
  $("anelPct").textContent = pct + "%";
  $("anelBloq").setAttribute("aria-label", `${pct}% dos bloqueios feitos`);
}

function subtitulo() {
  const comSemana = dados.filter(r => r.semana_epi);
  if (!comSemana.length) { $("subtitulo").textContent = "Notificações do SINAN"; return; }
  const ultima = semanaLabel(comSemana.reduce((a, b) => semanaChave(b) > semanaChave(a) ? b : a));
  const n = comSemana.filter(r => semanaLabel(r) === ultima).length;
  $("subtitulo").textContent = `${n} ${n === 1 ? "notificação" : "notificações"} na ${ultima}, a semana mais recente.`;
}

// ---- Gráficos (cada barra também funciona como filtro) ----
let primeiraVez = true;

function definirFiltro(id, valor) {
  const el = $(id);
  el.value = el.value === valor ? "" : valor; // clicar de novo desfaz
  el.dispatchEvent(new Event("input"));
}

function barraH(nome, qtd, max, ativo, aoClicar) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "lin" + (ativo ? " ativo" : "");
  b.setAttribute("aria-pressed", ativo);
  b.setAttribute("aria-label", `${nome}: ${qtd} ${qtd === 1 ? "caso" : "casos"}`);
  b.innerHTML = '<span class="nome"></span><span class="num"></span><span class="trilho"><span class="preench"></span></span>';
  b.querySelector(".nome").textContent = nome;
  b.querySelector(".nome").title = nome;
  b.querySelector(".num").textContent = qtd;
  b.querySelector(".preench").style.width = (qtd / max * 100) + "%";
  b.onclick = aoClicar;
  return b;
}

function contar(arr, chave) {
  const m = new Map();
  arr.forEach(r => { const k = chave(r); if (k) m.set(k, (m.get(k) || 0) + 1); });
  return m;
}

function atualizarGraficos() {
  // Semana: colunas empilhadas por doença, últimas 12 semanas.
  const gs = $("gSemana"); gs.innerHTML = "";
  const porSemana = new Map();
  filtrados(["semana"]).filter(r => r.semana_epi).forEach(r => {
    const k = semanaLabel(r);
    const o = porSemana.get(k) || { chave: semanaChave(r), d: 0, c: 0, r: 0 };
    if (r.doenca === "Dengue") o.d++; else if (r.doenca === "Chikungunya") o.c++; else o.r++;
    porSemana.set(k, o);
  });
  const semanas = [...porSemana].sort((x, y) => x[1].chave - y[1].chave).slice(-12);
  if (!semanas.length) gs.innerHTML = '<p class="vazio-g">Sem notificações com semana definida.</p>';
  const maxS = Math.max(1, ...semanas.map(([, o]) => o.d + o.c + o.r));
  semanas.forEach(([nome, o]) => {
    const total = o.d + o.c + o.r, ativo = $("semana").value === nome;
    const col = document.createElement("button");
    col.type = "button";
    col.className = "col" + (ativo ? " ativo" : "");
    col.setAttribute("aria-pressed", ativo);
    col.setAttribute("aria-label", `${nome}: ${total} ${total === 1 ? "caso" : "casos"}`);
    const pilha = document.createElement("span");
    pilha.className = "pilha";
    pilha.style.height = Math.max(8, total / maxS * 120) + "px";
    [["d", o.d], ["c", o.c], ["r", o.r]].forEach(([cls, n]) => {
      if (!n) return;
      const seg = document.createElement("span");
      seg.className = "seg " + cls;
      seg.style.height = (n / total * 100) + "%";
      pilha.append(seg);
    });
    col.innerHTML = '<span class="n"></span>';
    col.querySelector(".n").textContent = total;
    col.append(pilha);
    const e = document.createElement("span");
    e.className = "e";
    e.textContent = nome.replace("/", " / ").replace("SE ", "SE ");
    col.append(e);
    col.onclick = () => definirFiltro("semana", nome);
    gs.append(col);
  });

  // Faixa etária
  const gf = $("gFaixa"); gf.innerHTML = "";
  const pf = contar(filtrados(["faixa"]), r => r.faixa_etaria);
  const faixas = ORDEM_FAIXAS.filter(f => pf.has(f));
  if (!faixas.length) gf.innerHTML = '<p class="vazio-g">Sem dados de idade.</p>';
  const maxF = Math.max(1, ...pf.values());
  faixas.forEach(f => gf.append(barraH(f, pf.get(f), maxF, $("faixa").value === f, () => definirFiltro("faixa", f))));

  // Unidade de saúde (as 6 com mais casos)
  const gu = $("gUnidade"); gu.innerHTML = "";
  const pu = contar(filtrados(["unidade"]), r => r.unidade);
  const unidades = [...pu].sort((x, y) => y[1] - x[1]).slice(0, 6);
  if (!unidades.length) gu.innerHTML = '<p class="vazio-g">Sem dados de unidade.</p>';
  const maxU = Math.max(1, ...pu.values());
  unidades.forEach(([n, q]) => gu.append(barraH(n, q, maxU, $("unidade").value === n, () => definirFiltro("unidade", n))));

  // As barras sobem só na primeira vez; depois mudam sem repetir a animação.
  const sec = document.querySelector(".graficos");
  if (primeiraVez) {
    primeiraVez = false;
    sec.classList.add("animar");
    setTimeout(() => sec.classList.remove("animar"), 1400);
  }
}

async function iniciar() {
  montarCabecalho();
  try {
    const res = await fetch("notificacoes.json");
    if (!res.ok) throw new Error(res.status);
    dados = await res.json();
    const lm = res.headers.get("last-modified");
    if (lm && !isNaN(new Date(lm))) {
      const d = new Date(lm);
      $("atualizadoTxt").textContent = "Dados de " + d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
        + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      $("atualizado").hidden = false;
    }
    subtitulo();
    preencherFiltros();
    render();
    carregarBloqueios();
  } catch (e) {
    $("status").textContent = "Ainda não há notificações processadas. Adicione PDFs à pasta entrada e execute o processamento.";
  }
}

["semana", "doenca", "bairro", "faixa", "unidade", "bloqueio", "busca", "soRevisar"].forEach(id => $(id).addEventListener("input", render));

$("limpar").onclick = () => {
  ["semana", "doenca", "bairro", "faixa", "unidade", "bloqueio", "busca"].forEach(id => { $(id).value = ""; });
  $("soRevisar").checked = false;
  $("busca").dispatchEvent(new Event("input"));
};

$("copiar").onclick = async () => {
  const linhas = [
    COLUNAS.map(c => c.titulo).join("\t"),
    ...filtrados().map(r => COLUNAS.map(c => c.texto(r) || "").join("\t")),
  ].join("\n");
  try {
    await navigator.clipboard.writeText(linhas);
    $("status").textContent = "Tabela copiada.";
    aviso("Tabela copiada");
  } catch (e) {
    $("status").textContent = "Não foi possível copiar automaticamente. Use 'Baixar CSV'.";
  }
};

$("csv").onclick = () => {
  const campos = ["nome_exibicao", "bairro", "logradouro", "numero", "unidade", "faixa_etaria", "doenca", "data_notificacao", "ano_epi", "semana_epi"];
  const celulaCsv = v => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const csv = [
    [...campos, "bloqueio"].join(";"),
    ...filtrados().map(r => [...campos.map(c => celulaCsv(r[c])), celulaCsv(textoBloq(r))].join(";")),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = "notificacoes.csv";
  a.click();
  aviso("CSV baixado");
  URL.revokeObjectURL(a.href);
};

// ---- Resumo da semana (texto para WhatsApp) ----
function semanaDoResumo() {
  // Semana escolhida no filtro; sem escolha, a mais recente entre os registros filtrados.
  const escolhida = $("semana").value;
  if (escolhida) return escolhida;
  const comSemana = filtrados().filter(r => r.semana_epi);
  if (!comSemana.length) return "";
  return semanaLabel(comSemana.reduce((a, b) => semanaChave(b) > semanaChave(a) ? b : a));
}

function montarResumo() {
  const semana = semanaDoResumo();
  const lista = filtrados()
    .filter(r => semanaLabel(r) === semana)
    .sort((a, b) => (a.data_notificacao || "").localeCompare(b.data_notificacao || ""));
  if (!semana || !lista.length) return { titulo: "Resumo da semana", texto: "" };
  const cont = d => lista.filter(r => r.doenca === d).length;
  const partes = [];
  if (cont("Dengue")) partes.push(`${cont("Dengue")} dengue`);
  if (cont("Chikungunya")) partes.push(`${cont("Chikungunya")} chikungunya`);
  if (cont("REVISAR")) partes.push(`${cont("REVISAR")} a conferir`);
  const feitos = lista.filter(r => estadoBloq(r) === "feito").length;
  const naoFeitos = lista.filter(r => estadoBloq(r) === "nao").length;
  const pendentes = lista.length - feitos - naoFeitos;
  const linhas = [
    `*Notificações ${semana}*`,
    `${lista.length} ${lista.length === 1 ? "caso" : "casos"} (${partes.join(", ")})`,
    `Bloqueios: ${feitos} feito${feitos === 1 ? "" : "s"}, ${naoFeitos} não feito${naoFeitos === 1 ? "" : "s"}, ${pendentes} pendente${pendentes === 1 ? "" : "s"}`,
    ...(naoFeitos ? [`Motivos de não feito: ${[...contar(lista.filter(r => estadoBloq(r) === "nao"), motivoBloq)].map(([m, n]) => `${m} (${n})`).join(", ")}`] : []),
    "",
  ];
  lista.forEach((r, i) => {
    const endereco = [r.logradouro, r.numero].filter(Boolean).join(", ");
    linhas.push(
      `${i + 1}) ${r.nome_exibicao || "Nome não lido"}${r.faixa_etaria ? ", " + r.faixa_etaria : ""}`,
      `${r.doenca === "REVISAR" ? "Doença a conferir" : r.doenca}${r.data_notificacao ? " • " + dataBR(r.data_notificacao) : ""}`,
      `${endereco || "Endereço não lido"}${r.bairro ? " – " + r.bairro : ""}`,
      `Unidade: ${r.unidade || "não lida"}`,
      `Bloqueio: ${bloqResumo(r)}`,
      ""
    );
  });
  return { titulo: `Resumo ${semana}`, texto: linhas.join("\n").trim() };
}

function atualizarResumo() {
  const { titulo, texto } = montarResumo();
  $("resumoTitulo").textContent = titulo;
  $("resumoTexto").value = texto || "Nenhuma notificação para resumir com os filtros atuais.";
}

$("resumoBtn").onclick = () => {
  const box = $("resumoBox");
  box.hidden = !box.hidden;
  if (!box.hidden) { atualizarResumo(); box.scrollIntoView({ behavior: "smooth" }); }
};
["semana", "doenca", "bairro", "faixa", "unidade", "bloqueio", "busca", "soRevisar"].forEach(id =>
  $(id).addEventListener("input", () => { if (!$("resumoBox").hidden) atualizarResumo(); }));

$("enviarWpp").onclick = () => {
  const texto = $("resumoTexto").value.trim();
  if (!texto) return;
  const url = "https://wa.me/?text=" + encodeURIComponent(texto);
  if (url.length > 6000) {
    $("resumoDica").textContent = "Texto muito longo para o link do WhatsApp. Use 'Copiar texto' e cole na conversa.";
    return;
  }
  window.open(url, "_blank", "noopener");
};

$("copiarResumo").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("resumoTexto").value);
    $("resumoDica").textContent = "Texto copiado. Cole na conversa do WhatsApp.";
    aviso("Texto copiado");
  } catch (e) {
    $("resumoTexto").select();
    $("resumoDica").textContent = "Selecione o texto e copie manualmente (Ctrl+C).";
  }
};

// ---- Efeitos de interface ----
const sutil = !matchMedia("(prefers-reduced-motion: reduce)").matches;

// Onda ao clicar nos botões principais.
document.addEventListener("pointerdown", e => {
  const b = e.target.closest(".prim, .sec, .wpp");
  if (!b || !sutil) return;
  const r = b.getBoundingClientRect(), t = Math.max(r.width, r.height) * 2;
  const o = document.createElement("span");
  o.className = "ripple";
  o.style.cssText = `width:${t}px;height:${t}px;left:${e.clientX - r.left - t / 2}px;top:${e.clientY - r.top - t / 2}px`;
  b.append(o);
  setTimeout(() => o.remove(), 650);
});

// Holofote que segue o mouse (cartões, painéis e cartões da lista) e leve movimento da arte do cabeçalho.
let quadro = 0, ultimoEv = null;
document.addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse" || !sutil) return;
  ultimoEv = e;
  if (quadro) return;
  quadro = requestAnimationFrame(() => {
    quadro = 0;
    const ev = ultimoEv, el = ev.target.closest(".card, .painel, tbody tr");
    if (el) {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", (ev.clientX - r.left) + "px");
      el.style.setProperty("--my", (ev.clientY - r.top) + "px");
    }
    const hero = document.querySelector(".hero"), hr = hero.getBoundingClientRect();
    if (ev.clientY < hr.bottom) {
      hero.style.setProperty("--px", ((ev.clientX / innerWidth) * 2 - 1).toFixed(3));
      hero.style.setProperty("--py", ((ev.clientY / Math.max(1, hr.bottom)) * 2 - 1).toFixed(3));
    }
  });
});

// Barra de busca ganha fundo de vidro quando gruda no topo; botão de voltar ao topo.
new IntersectionObserver(([en]) => $("barra").classList.toggle("fixa", !en.isIntersecting), { threshold: 0 })
  .observe($("sentinela"));
addEventListener("scroll", () => $("topo").classList.toggle("vis", scrollY > 700), { passive: true });
$("topo").onclick = () => scrollTo({ top: 0, behavior: sutil ? "smooth" : "auto" });

iniciar();
