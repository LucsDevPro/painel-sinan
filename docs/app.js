// Painel SINAN — lê notificacoes.json (gerado por processar.py) e monta a tabela.

const $ = id => document.getElementById(id);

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
  { id: "data",     titulo: "Data",       texto: r => dataBR(r.data_notificacao), ordem: r => r.data_notificacao || "" },
  { id: "semana",   titulo: "Semana",     texto: semanaLabel,                 ordem: semanaChave },
];

let dados = [];
let ordenacao = { col: "data", dir: -1 }; // mais recentes primeiro

function filtrados() {
  const s = $("semana").value, d = $("doenca").value, b = $("bairro").value, f = $("faixa").value;
  const q = $("busca").value.trim().toLowerCase(), so = $("soRevisar").checked;
  const col = COLUNAS.find(c => c.id === ordenacao.col);
  return dados
    .filter(r =>
      (!s || semanaLabel(r) === s) &&
      (!d || r.doenca === d) &&
      (!b || r.bairro === b) &&
      (!f || r.faixa_etaria === f) &&
      (!so || r.revisar) &&
      [r.nome_exibicao, r.bairro, r.logradouro, r.numero].join(" ").toLowerCase().includes(q))
    .sort((a, b2) => {
      const x = col.ordem(a), y = col.ordem(b2);
      const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR", { numeric: true });
      return c * ordenacao.dir;
    });
}

function montarCabecalho() {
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

function celula(c, r) {
  const td = document.createElement("td");
  const v = c.texto(r);
  if (c.id === "doenca") {
    const span = document.createElement("span");
    span.className = "tag " + (v === "Dengue" ? "dengue" : v === "Chikungunya" ? "chik" : "review");
    span.textContent = v || "REVISAR";
    td.append(span);
  } else {
    td.textContent = v || "—";
  }
  return td;
}

function render() {
  const arr = filtrados();
  const corpo = $("linhas");
  corpo.innerHTML = "";
  arr.forEach(r => {
    const tr = document.createElement("tr");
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
}

function preencherFiltros() {
  const semanas = [...new Map(dados.filter(r => r.semana_epi).map(r => [semanaLabel(r), semanaChave(r)]))]
    .sort((a, b) => b[1] - a[1]); // semana mais recente primeiro
  semanas.forEach(([s]) => $("semana").append(new Option(s, s)));
  ORDEM_FAIXAS.forEach(f => $("faixa").append(new Option(f, f)));
  [...new Set(dados.map(r => r.bairro).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"))
    .forEach(b => $("bairro").append(new Option(b, b)));
}

function resumo() {
  $("total").textContent = dados.length;
  $("dengue").textContent = dados.filter(r => r.doenca === "Dengue").length;
  $("chik").textContent = dados.filter(r => r.doenca === "Chikungunya").length;
  $("revisar").textContent = dados.filter(r => r.revisar).length;
}

async function iniciar() {
  montarCabecalho();
  try {
    const res = await fetch("notificacoes.json");
    if (!res.ok) throw new Error(res.status);
    dados = await res.json();
    resumo();
    preencherFiltros();
    render();
  } catch (e) {
    $("status").textContent = "Ainda não há notificações processadas. Adicione PDFs à pasta entrada e execute o processamento.";
  }
}

["semana", "doenca", "bairro", "faixa", "busca", "soRevisar"].forEach(id => $(id).addEventListener("input", render));

$("copiar").onclick = async () => {
  const linhas = [
    COLUNAS.map(c => c.titulo).join("\t"),
    ...filtrados().map(r => COLUNAS.map(c => c.texto(r) || "").join("\t")),
  ].join("\n");
  try {
    await navigator.clipboard.writeText(linhas);
    $("status").textContent = "Tabela copiada.";
  } catch (e) {
    $("status").textContent = "Não foi possível copiar automaticamente. Use 'Baixar CSV'.";
  }
};

$("csv").onclick = () => {
  const campos = ["nome_exibicao", "bairro", "logradouro", "numero", "faixa_etaria", "doenca", "data_notificacao", "ano_epi", "semana_epi"];
  const csv = [
    campos.join(";"),
    ...filtrados().map(r => campos.map(c => `"${String(r[c] ?? "").replaceAll('"', '""')}"`).join(";")),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = "notificacoes.csv";
  a.click();
  URL.revokeObjectURL(a.href);
};

iniciar();
