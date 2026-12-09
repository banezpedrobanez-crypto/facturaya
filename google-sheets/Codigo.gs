/* Diseñado y desarrollado por Pedro Bañez Paucar (PB) - 2026
   FacturaYa -> Google Sheets. Recibe las facturas de la app y las guarda en una pestaña por mes
   ("Dic 2026", "Ene 2027"…), con IGV 18% y Total como fórmulas. */
var MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
var CABECERA = ['Fecha', 'RUC', 'Empresa', 'Detalle', 'Tipo', 'Nota', 'Subtotal', 'IGV 18%', 'Total', 'ID'];

function doGet() { return salida({ ok: true, app: 'FacturaYa', url: libro().getUrl() }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var b = JSON.parse(e.postData.contents || '{}');
    if (b.app !== 'FacturaYa') return salida({ ok: false, error: 'origen' });
    var ss = libro(), filas = b.rows || [], quitar = (b.ids || []).concat(filas.map(function (r) { return String(r.id); }));
    borrar(ss, quitar);
    filas.forEach(function (r) { agregar(ss, r); });
    return salida({ ok: true, url: ss.getUrl(), guardadas: filas.length });
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  } finally { lock.releaseLock(); }
}

function salida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function libro() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('LIBRO');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { /* lo borraron: se crea otro */ } }
  var ss = SpreadsheetApp.create('FacturaYa - Facturas por mes');
  props.setProperty('LIBRO', ss.getId());
  return ss;
}

function clave(nombre) { // "Dic 2026" -> 202612
  var p = String(nombre).split(' '), m = MES3.indexOf(p[0]);
  return (m === -1 || !/^\d{4}$/.test(p[1])) ? null : (+p[1]) * 100 + m + 1;
}

function hoja(ss, iso) {
  var y = +iso.slice(0, 4), m = +iso.slice(5, 7), nombre = MES3[m - 1] + ' ' + y, sh = ss.getSheetByName(nombre);
  if (sh) return sh;
  var k = y * 100 + m, pos = 0;
  ss.getSheets().forEach(function (s) { var c = clave(s.getName()); if (c !== null && c > k) pos++; });
  sh = ss.insertSheet(nombre, pos); // el mes más nuevo va primero
  sh.getRange(1, 1, 1, CABECERA.length).setValues([CABECERA]).setFontWeight('bold').setBackground('#1B1840').setFontColor('#F2F0FF');
  sh.setFrozenRows(1);
  // Totales del mes en la fila 1 (así nunca se borran ni se mezclan con las facturas)
  sh.getRange('L1:N1').setFormulas([['="Subtotal: "&TEXT(SUM(G2:G),"#,##0.00")', '="IGV: "&TEXT(SUM(H2:H),"#,##0.00")', '="TOTAL: "&TEXT(SUM(I2:I),"#,##0.00")']]).setFontWeight('bold').setBackground('#7C5CFF').setFontColor('#FFFFFF');
  sh.getRange('A:A').setNumberFormat('dd/mm/yyyy');
  sh.getRange('B:B').setNumberFormat('@');
  sh.getRange('G:I').setNumberFormat('#,##0.00');
  sh.setColumnWidths(1, 1, 95); sh.setColumnWidth(2, 110); sh.setColumnWidth(3, 240); sh.setColumnWidth(4, 260);
  sh.setColumnWidth(5, 110); sh.setColumnWidth(6, 150); sh.setColumnWidths(12, 3, 160);
  sh.hideColumns(10); // ID interno
  // Quita la hoja vacía que Google crea sola
  ss.getSheets().forEach(function (s) { if (clave(s.getName()) === null && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s); });
  return sh;
}

function agregar(ss, r) {
  if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(r.fechaISO || '')) return;
  var sh = hoja(ss, r.fechaISO), p = r.fechaISO.split('-');
  var fila = ultimaFila(sh) + 1;
  sh.getRange(fila, 1, 1, 7).setValues([[new Date(+p[0], +p[1] - 1, +p[2]), String(r.ruc || ''), r.empresa || '', r.detalle || '', r.tipo || '', r.nota || '', +r.subtotal || 0]]);
  sh.getRange(fila, 8, 1, 2).setFormulasR1C1([['=ROUND(RC[-1]*0.18,2)', '=RC[-2]+RC[-1]']]);
  sh.getRange(fila, 10).setValue(String(r.id));
  if (fila > 2) sh.getRange(2, 1, fila - 1, 10).sort({ column: 1, ascending: true });
}

function ultimaFila(sh) { // última fila con fecha (los totales de L:N no cuentan)
  var n = sh.getLastRow(); if (n < 2) return 1;
  var a = sh.getRange(1, 1, n, 1).getValues();
  for (var i = a.length - 1; i >= 1; i--) { if (a[i][0] !== '') return i + 1; }
  return 1;
}

function borrar(ss, ids) {
  if (!ids.length) return;
  var set = {}; ids.forEach(function (i) { set[String(i)] = 1; });
  ss.getSheets().forEach(function (sh) {
    if (clave(sh.getName()) === null || sh.getLastRow() < 2) return;
    var col = sh.getRange(2, 10, sh.getLastRow() - 1, 1).getValues();
    for (var i = col.length - 1; i >= 0; i--) { if (set[String(col[i][0])]) sh.deleteRow(i + 2); }
  });
}
