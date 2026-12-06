/* Diseñado y desarrollado por Pedro Bañez Paucar (PB) - 2026
   FacturaYa: lector de facturas (texto -> datos). Funciona en el navegador y en Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FacturaParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IGV = 0.18;

  function strip(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function low(s) { return strip(s).toLowerCase(); }
  function round2(n) { return Math.round(n * 100 + 1e-9) / 100; }
  function fmt(n) { return round2(n).toFixed(2); }

  /* ---------- Tipos ---------- */
  var DEFAULT_TYPES = [
    { name: 'Combustible', color: '#F59E42', words: ['diesel','gasolina','petroleo','glp','gnv','combustible','grifo','gasohol','octanos','b5','primax','repsol','petroperu','pecsa'] },
    { name: 'Alimentos', color: '#7EE0A0', words: ['menu','almuerzo','desayuno','pollo','restaurante','bebida','gaseosa','agua mineral','galleta','carne','arroz','pizza','cafe','jugo','comida','bodega','minimarket','tambo','mercado','panaderia'] },
    { name: 'Materiales', color: '#5BB8F5', words: ['cemento','cinta','brocha','tornillo','clavo','ferreteria','pintura','tubo','cable','pegamento','herramienta','lija','broca','sodimac','soldadura','manguera','tecnopor','thinner'] },
    { name: 'Oficina', color: '#B79CFF', words: ['papel bond','lapicero','tinta','toner','libreria','folder','archivador','grapa','cuaderno','impresora','corrector','sobre manila','utiles','fotocopia'] },
    { name: 'Repuestos', color: '#FF7A8A', words: ['repuesto','filtro','aceite','bateria','llanta','valvula','manometro','compresora','rodaje','faja','bujia','freno','lubricante'] },
    { name: 'Extintores', color: '#FF9F6B', words: ['extintor','recarga','pqs','co2','gabinete','senalizacion','botiquin','detector de humo'] },
    { name: 'Servicios', color: '#6FD6D0', words: ['servicio','internet','telefono','claro','movistar','entel','bitel','alquiler','mantenimiento','sedapal','enel','luz del sur','hidrandina'] },
    { name: 'Transporte', color: '#E9D36B', words: ['taxi','pasaje','peaje','flete','transporte','envio','delivery','courier','olva','shalom','encomienda'] }
  ];
  var EXTRA_COLORS = ['#F2A6E0', '#9CE37D', '#7DB7FF', '#FFC27A', '#C9B6FF', '#8FE3C7'];

  /* ---------- Números ---------- */
  function parseAmount(raw) {
    var s = String(raw).replace(/\s+/g, '').replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    var d = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    if (d === -1) return parseFloat(s);
    var after = s.length - d - 1;
    if (after === 1 || after === 2) {
      return parseFloat(s.slice(0, d).replace(/[.,]/g, '') + '.' + s.slice(d + 1));
    }
    return parseFloat(s.replace(/[.,]/g, ''));
  }
  var AMOUNT_RE = /\d{1,3}(?:[.,]\d{3})*[.,]\d{2}(?!\d)|\d+[.,]\d{2}(?!\d)/g;
  function lastAmount(line) {
    var m = String(line).match(AMOUNT_RE);
    if (!m) return null;
    var v = parseAmount(m[m.length - 1]);
    return isNaN(v) ? null : v;
  }
  function allAmounts(text) {
    var m = String(text).match(AMOUNT_RE) || [];
    return m.map(parseAmount).filter(function (v) { return !isNaN(v); });
  }

  /* ---------- Líneas ---------- */
  function toLines(text) {
    return String(text).replace(/\r/g, '').split('\n')
      .map(function (l) { return l.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim(); })
      .filter(function (l) { return l.length > 0; });
  }

  /* ---------- RUC ---------- */
  var RUC_RE = /(?:^|\D)((?:10|15|16|17|20)\d{9})(?!\d)/;
  var CLIENT_RE = /cliente|senor|sr\(?a?\)?[.:]|adquirente|destinatario|receptor/;
  function findRUC(lines) {
    var found = [];
    var clientAt = -1;
    lines.forEach(function (line, i) {
      var l = low(line);
      if (clientAt === -1 && CLIENT_RE.test(l)) clientAt = i;
      var t = line;
      var label = /\br\.?\s?u\.?\s?c\b/i.test(line);
      if (label) t = line.replace(/(\d)\s(?=\d)/g, '$1');
      var m = t.match(RUC_RE);
      if (m) found.push({ ruc: m[1], i: i, hasLabel: label });
    });
    if (!found.length) return '';
    var seller = found.filter(function (f) { return clientAt === -1 || f.i < clientAt; });
    var pick = (seller.filter(function (f) { return f.hasLabel; })[0]) || seller[0] || found[0];
    return pick.ruc;
  }

  /* ---------- Fecha ---------- */
  var MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, setiembre: 9, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  function validDate(d, m, y) {
    if (y < 100) y += 2000;
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return { d: d, m: m, y: y };
  }
  function dateCandidates(line) {
    var out = [], m, re;
    re = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4}|\d{2})(?!\d)/g;
    while ((m = re.exec(line))) { var a = validDate(+m[1], +m[2], +m[3]); if (a) out.push(a); }
    re = /(\d{4})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?!\d)/g;
    while ((m = re.exec(line))) { var b = validDate(+m[3], +m[2], +m[1]); if (b) out.push(b); }
    re = /(\d{1,2})\s+de\s+([a-z]+)\s+(?:de|del)\s+(\d{4})/gi;
    while ((m = re.exec(strip(line)))) {
      var mes = MESES[m[2].toLowerCase()];
      if (mes) { var c = validDate(+m[1], mes, +m[3]); if (c) out.push(c); }
    }
    return out;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function findFecha(lines) {
    var withLabel = null, any = null;
    lines.forEach(function (line) {
      var c = dateCandidates(line);
      if (!c.length) return;
      if (!any) any = c[0];
      if (!withLabel && /fecha|emision|emitid/.test(low(line))) withLabel = c[0];
    });
    var pick = withLabel || any;
    if (!pick) return { display: '', iso: '' };
    return { display: pad(pick.d) + '/' + pad(pick.m) + '/' + pick.y, iso: pick.y + '-' + pad(pick.m) + '-' + pad(pick.d) };
  }

  /* ---------- Empresa ---------- */
  var COMPANY_RE = /\b(s\.?\s?a\.?\s?c\.?|e\.?\s?i\.?\s?r\.?\s?l\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?a\.?|s\.?\s?a\.?|sociedad|corporacion|inversiones|grifo|distribuidora|comercial|ferreteria|libreria|servicios|importaciones|representaciones|multiservicios|estacion)\b/i;
  var NOT_NAME = /^(factura|boleta|ruc|electronica|representacion|nota|guia|documento|fecha|senor|cliente|direccion|telefono|tel|cel|www|http|importe|total|igv)\b/;
  function cleanName(s) {
    return s.replace(/^(razon social|empresa|nombre comercial)\s*[:\-]?\s*/i, '')
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9.&,\- ]/g, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s.,\-]+|[\s,\-]+$/g, '').trim()
      .replace(/((?:^|[\s.])[A-Z]\.[A-Z]\.[A-Z])$|(\b[A-Z]\.[A-Z]\.[A-Z]\.[A-Z])$/, '$1$2.');
  }
  function findEmpresa(lines) {
    var top = lines.slice(0, 10);
    var i, l, c;
    for (i = 0; i < lines.length; i++) {
      if (/^\s*raz[oó]n\s+social/i.test(lines[i]) && !CLIENT_RE.test(low(lines[i]))) {
        c = cleanName(lines[i]);
        if (c.length > 3) return c;
      }
    }
    for (i = 0; i < top.length; i++) {
      l = low(top[i]);
      if (NOT_NAME.test(l) || /\d{8,}/.test(l)) continue;
      if (COMPANY_RE.test(top[i]) && /[a-z]{3}/i.test(l)) { c = cleanName(top[i]); if (c.length > 3) return c; }
    }
    for (i = 0; i < top.length; i++) {
      l = low(top[i]);
      if (NOT_NAME.test(l) || /\d{6,}/.test(l)) continue;
      if ((l.match(/[a-z]/g) || []).length >= 5) { c = cleanName(top[i]); if (c.length > 3) return c; }
    }
    return '';
  }

  /* ---------- Montos ---------- */
  var LABEL_RE = /sub\s?-?total|op\.?\s*gravad|\bigv\b|i\.g\.v|\btotal\b|importe\s+total/;
  function onlyAmount(line) {
    return lastAmount(line) != null && line.replace(AMOUNT_RE, '').replace(/s\/|[\s.:$]/gi, '').length === 0;
  }
  // La lectura a veces separa las etiquetas (Sub Total, IGV, TOTAL) de sus montos en columnas distintas.
  // Si pasa, los emparejamos por orden.
  function pairColumns(lines) {
    var labels = [], amounts = [];
    lines.forEach(function (line, i) {
      if (onlyAmount(line)) amounts.push(i);
      else if (lastAmount(line) == null && LABEL_RE.test(low(line))) labels.push(i);
    });
    if (labels.length < 2 || amounts.length < labels.length) return lines;
    var use = amounts.slice(amounts.length - labels.length), drop = {}, out = lines.slice();
    labels.forEach(function (li, k) { out[li] = lines[li] + ' ' + lines[use[k]]; drop[use[k]] = 1; });
    return out.filter(function (_, i) { return !drop[i]; });
  }

  function consistentPair(all) {
    var u = [], seen = {};
    all.forEach(function (v) { v = round2(v); if (v > 0.5 && !seen[v]) { seen[v] = 1; u.push(v); } });
    var best = null;
    u.forEach(function (T) {
      u.forEach(function (S) {
        if (S >= T || Math.abs(round2(S * (1 + IGV)) - T) > 0.02) return;
        var hasI = u.some(function (v) { return Math.abs(v - (T - S)) <= 0.02; });
        if (!best || (hasI && !best.hasI) || (hasI === best.hasI && T > best.T)) best = { S: S, T: T, hasI: hasI };
      });
    });
    return best;
  }

  function findMontos(lines, fullText) {
    lines = pairColumns(lines);
    var total = null, totalPri = 0, igv = null, sub = null, subPri = 0;
    lines.forEach(function (line) {
      var l = low(line);
      var am = lastAmount(line);
      if (am == null) return;
      if (/\bigv\b|i\.g\.v|\biva\b/.test(l)) { if (igv == null) igv = am; return; }
      if (/sub\s?-?total|op\.?\s*gravad|valor\s+(de\s+)?venta|base\s+imponible|importe\s+bruto/.test(l)) {
        var sp = /gravad|subtotal|sub total/.test(l) ? 2 : 1;
        if (sp >= subPri) { sub = am; subPri = sp; }
        return;
      }
      if (/descuento|desc\.|gratuit|inafect|exoner|anticip|cantidad|vuelto|efectivo|recibido/.test(l)) return;
      var pri = 0;
      if (/total\s+a\s+pagar|importe\s+total|monto\s+total/.test(l)) pri = 3;
      else if (/total\s+venta|total\s+s\/|total\s+comprobante/.test(l)) pri = 2;
      else if (/\btotal\b/.test(l)) pri = 1;
      if (pri && pri >= totalPri) { total = am; totalPri = pri; }
    });
    // Verificación: subtotal + 18% de IGV debe dar el total. Si no cuadra, buscamos entre todos los montos
    // de la foto un par que sí cuadre (pasa cuando la lectura mezcla las etiquetas con los números).
    var okSub = sub != null && total != null && Math.abs(round2(sub * (1 + IGV)) - total) <= 0.1;
    var okIgv = total != null && igv != null && sub == null && Math.abs(igv - round2(total * IGV / (1 + IGV))) <= 0.1;
    var okSI = sub != null && igv != null && Math.abs(igv - round2(sub * IGV)) <= 0.1;
    if (!(okSub || okIgv || okSI)) {
      var cp = consistentPair(allAmounts(fullText));
      if (cp && (total == null || cp.T >= total)) { sub = cp.S; total = cp.T; if (cp.hasI) igv = round2(cp.T - cp.S); }
    }
    var assumed = false;
    if (total == null) {
      var all = allAmounts(fullText);
      if (all.length) { total = Math.max.apply(null, all); assumed = true; }
    }
    var subtotal = null, warning = '';
    if (sub != null) subtotal = sub;
    else if (total != null && igv != null) subtotal = total - igv;
    else if (total != null) subtotal = total / (1 + IGV);
    if (subtotal != null) {
      subtotal = round2(subtotal);
      if (total != null && Math.abs(round2(subtotal * (1 + IGV)) - total) > 0.1) {
        warning = 'El total de la factura (' + fmt(total) + ') no coincide con subtotal + IGV 18%. Revisa los montos.';
      }
      if (assumed) warning = warning || 'No encontré la palabra TOTAL; usé el monto más grande. Revisa los montos.';
    }
    return { subtotal: subtotal, totalLeido: total, igvLeido: igv, warning: warning };
  }

  /* ---------- Detalle ---------- */
  var STOP = /\b(ruc|fecha|factura|boleta|serie|senor|senores|cliente|direccion|domicilio|telefono|tel|correo|email|www|http|https|importe|total|igv|subtotal|gravada|gravadas|inafecta|exonerada|descuento|descuentos|pago|condicion|vendedor|moneda|son|representacion|autorizado|consulte|cajero|caja|hora|nro|numero|pagina|gracias|observacion|observaciones|electronica|codigo|cant|cantidad|descripcion|unidad|precio|valor|p\.?\s?unit|dni|sunat|hash|qr)\b/;
  var TOTALS_RE = /sub\s?-?total|op\.?\s*gravad|\btotal\b|\bigv\b|importe\s+total/;
  function cleanItem(s) {
    var t = s
      .replace(/\b\d+[.,]\d{2}\b(?!\s*(gal|gl|kg|lt|lts|und|unid|u\b|m\b|l\b|ml))/gi, ' ')
      .replace(/^\s*[\d.,\-]+\s+/, ' ')
      .replace(/\b(und|unid|niu|zz|nui)\b\.?/gi, ' ')
      .replace(/\s[\d.,]+\s*$/, ' ')
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9.,%\/\- ]/g, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s.,\-]+|[\s.,\-]+$/g, '');
    return t;
  }
  function findDetalle(lines, empresa) {
    var start = -1, end = lines.length, i;
    for (i = 0; i < lines.length; i++) {
      if (/descripcion|detalle|producto|concepto/.test(low(lines[i])) && /cant|descrip|importe|unid|precio|p\.?\s?unit/.test(low(lines[i]))) { start = i; break; }
    }
    for (i = (start === -1 ? 0 : start + 1); i < lines.length; i++) {
      if (TOTALS_RE.test(low(lines[i])) && lastAmount(lines[i]) != null) { end = i; break; }
    }
    var from = start === -1 ? 0 : start + 1;
    var items = [], seen = {}, emp = empresa ? low(empresa) : '#';
    for (i = from; i < end; i++) {
      var raw = lines[i], l = low(raw);
      if (STOP.test(l) || l.indexOf(emp) !== -1) continue;
      if (start === -1 && lastAmount(raw) == null) continue;
      var c = cleanItem(raw);
      if ((c.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length < 3) continue;
      var k = low(c);
      if (seen[k]) continue;
      seen[k] = 1;
      items.push(c);
      if (items.length === 3) break;
    }
    var out = items.join(', ');
    return out.length > 90 ? out.slice(0, 87) + '...' : out;
  }

  /* ---------- Tipo sugerido ---------- */
  function normKey(s) { return low(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function countWords(hay, words) {
    var n = 0;
    (words || []).forEach(function (w) {
      var ww = normKey(w);
      if (ww && (' ' + hay + ' ').indexOf(' ' + ww + ' ') !== -1) n++;
      else if (ww && ww.length >= 5 && hay.indexOf(ww) !== -1) n++;
    });
    return n;
  }
  function suggestTipo(info, types, memory) {
    types = types && types.length ? types : DEFAULT_TYPES;
    memory = memory || {};
    var key = normKey(info.empresa || '');
    if (key && memory[key]) return memory[key];
    var hayMain = normKey((info.empresa || '') + ' ' + (info.detalle || ''));
    var hayAll = normKey(info.texto || '');
    var best = '', bestScore = 0;
    types.forEach(function (t) {
      var sc = countWords(hayMain, t.words) * 3 + countWords(hayAll, t.words);
      if (sc > bestScore) { bestScore = sc; best = t.name; }
    });
    return best;
  }

  /* ---------- Principal ---------- */
  function parseInvoice(text, ctx) {
    ctx = ctx || {};
    var lines = toLines(text);
    var fecha = findFecha(lines);
    var ruc = findRUC(lines);
    var empresa = findEmpresa(lines);
    var m = findMontos(lines, text);
    var detalle = findDetalle(lines, empresa);
    var info = { empresa: empresa, detalle: detalle, texto: text };
    var tipo = suggestTipo(info, ctx.types, ctx.memory);
    var subtotal = m.subtotal == null ? '' : fmt(m.subtotal);
    var igv = m.subtotal == null ? '' : fmt(m.subtotal * IGV);
    var total = m.subtotal == null ? '' : fmt(round2(m.subtotal) + round2(m.subtotal * IGV));
    var missing = [];
    if (!fecha.display) missing.push('fecha');
    if (!ruc) missing.push('RUC');
    if (!empresa) missing.push('empresa');
    if (!detalle) missing.push('detalle');
    if (!subtotal) missing.push('montos');
    return { fecha: fecha.display, fechaISO: fecha.iso, ruc: ruc, empresa: empresa, detalle: detalle, tipo: tipo, subtotal: subtotal, igv: igv, total: total, warning: m.warning, missing: missing };
  }

  function calc(subtotal) {
    var s = parseAmount(subtotal);
    if (isNaN(s)) return { subtotal: '', igv: '', total: '' };
    s = round2(s);
    return { subtotal: fmt(s), igv: fmt(s * IGV), total: fmt(s + round2(s * IGV)) };
  }

  return { IGV: IGV, DEFAULT_TYPES: DEFAULT_TYPES, EXTRA_COLORS: EXTRA_COLORS, parseInvoice: parseInvoice, suggestTipo: suggestTipo, normKey: normKey, parseAmount: parseAmount, calc: calc, round2: round2, fmt: fmt, toLines: toLines };
});
