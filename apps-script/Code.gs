/**
 * Guarda no Google Sheets se o bloqueio de cada notificação foi feito.
 * Cole este código em Extensões > Apps Script de uma planilha e publique como aplicativo da web.
 */
const CHAVE = "YkVYCENzmQfAlUyo9GbeV0PI";
const ABA = "Bloqueios";
const COLUNAS = ["id", "paciente", "semana", "unidade", "situação", "motivo", "outro motivo", "data feito", "atualizado em"];

function aba_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ABA);
  if (!sh) {
    sh = ss.insertSheet(ABA);
    sh.getRange(1, 1, 1, COLUNAS.length).setValues([COLUNAS]).setFontWeight("bold");
    sh.setFrozenRows(1);
    sh.getRange("A:I").setNumberFormat("@"); // tudo como texto (evita converter datas)
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function texto_(v) {
  return v instanceof Date ? Utilities.formatDate(v, "UTC", "yyyy-MM-dd") : String(v || "");
}

// O painel lê só o estado dos bloqueios (sem nomes), indexado pelo id da notificação.
function doGet() {
  const linhas = aba_().getDataRange().getValues();
  linhas.shift();
  const saida = {};
  linhas.forEach(r => {
    if (!r[0]) return;
    saida[r[0]] = {
      status: r[4] === "Feito" ? "feito" : "nao",
      motivo: texto_(r[5]),
      outro: texto_(r[6]),
      data: texto_(r[7]),
    };
  });
  return json_(saida);
}

// O painel grava (ou apaga, se voltou a "pendente") uma linha por notificação.
function doPost(e) {
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.chave !== CHAVE) return json_({ ok: false, erro: "chave inválida" });
    const sh = aba_();
    const ids = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues().map(r => r[0]);
    const i = ids.indexOf(b.id); // 0 = cabeçalho
    if (!b.status) {
      if (i > 0) sh.deleteRow(i + 1);
      return json_({ ok: true });
    }
    const linha = [
      b.id, b.paciente || "", b.semana || "", b.unidade || "",
      b.status === "feito" ? "Feito" : "Não feito",
      b.motivo || "", b.outro || "", b.data || "",
      Utilities.formatDate(new Date(), "America/Campo_Grande", "dd/MM/yyyy HH:mm"),
    ];
    if (i > 0) sh.getRange(i + 1, 1, 1, linha.length).setValues([linha]);
    else sh.appendRow(linha);
    return json_({ ok: true });
  } finally {
    trava.releaseLock();
  }
}
