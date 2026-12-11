import { deflateRawSync } from 'node:zlib';

const safeName = (value) => String(value || 'laporan').normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'laporan';
const display = (value) => value == null ? '' : value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
const csvCell = (value) => {
  let text = display(value);
  if (/^[\s\u0000-\u001f]*[=+@]/.test(text) || (/^[\s\u0000-\u001f]*-/.test(text) && !/^\s*-?\d+(?:\.\d+)?$/.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
export function makeCsv(headers, rows) {
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

const pdfText = (value) => display(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\x20-\x7e]/g, ' ').replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
function pdfPage(title, subtitle, headers, rows, page, totalPages, charts, landscape) {
  const width = landscape ? 842 : 595, height = landscape ? 595 : 842, tableWidth = width - 84;
  const top = height - 45;
  const commands = ['0.12 0.22 0.27 rg', `BT /F1 18 Tf 42 ${top} Td (${pdfText(title)}) Tj ET`,
    `BT /F1 9 Tf 42 ${top - 18} Td (${pdfText(subtitle)}) Tj ET`, '0.03 0.48 0.45 rg', `42 ${top - 37} ${tableWidth} 1 re f`];
  let y = top - 55;
  if (page === 0 && charts?.length) {
    const cols = charts.length > 1 ? 2 : 1, gap = 18, graphW = (tableWidth - gap * (cols - 1)) / cols;
    const graphH = 88;
    charts.slice(0, 6).forEach((chart, index) => {
      const col = index % cols, row = Math.floor(index / cols), gx = 42 + col * (graphW + gap), gy = y - row * (graphH + 9);
      commands.push(`0.95 0.97 0.97 rg ${gx} ${gy - graphH + 5} ${graphW} ${graphH} re f`, '0.12 0.22 0.27 rg',
        `BT /F1 8 Tf ${gx + 7} ${gy - 12} Td (${pdfText(chart.label || 'Tren')}) Tj ET`);
      const points = (chart.points || []).filter((point) => Number.isFinite(Number(point.value)));
      if (points.length > 1) {
        const values = points.map((point) => Number(point.value)), min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
        const px = (i) => gx + 14 + i * (graphW - 28) / Math.max(points.length - 1, 1);
        const py = (value) => gy - 66 + (value - min) * 30 / range;
        commands.push('0.02 0.49 0.45 RG 1.5 w');
        points.forEach((point, i) => {
          const x = px(i), valueY = py(Number(point.value));
          commands.push(`${x} ${valueY} 2.4 2.4 re f`);
          if (i) commands.push(`${px(i - 1)} ${py(Number(points[i - 1].value))} m ${x} ${valueY} l S`);
          commands.push('0.12 0.22 0.27 rg', `BT /F1 6 Tf ${x - 9} ${valueY + 5} Td (${pdfText(Number(point.value).toFixed(1))}) Tj ET`);
        });
        commands.push(`BT /F1 6 Tf ${gx + 6} ${gy - 80} Td (Y: nilai | X: ${pdfText(points[0].label || '')} s.d. ${pdfText(points.at(-1).label || '')}) Tj ET`);
      } else {
        commands.push('0.35 0.4 0.43 rg', `BT /F1 7 Tf ${gx + 10} ${gy - 52} Td (Data belum cukup untuk tren) Tj ET`);
      }
    });
    y -= Math.ceil(Math.min(charts.length, 6) / cols) * (graphH + 9) + 5;
  }
  const widths = headers.map(() => 758 / Math.max(headers.length, 1));
  const headerH = 24, rowH = Math.min(24, Math.max(16, Math.floor((y - 65) / Math.max(rows.length, 1))));
  commands.push('0.03 0.48 0.45 rg', `42 ${y - headerH} ${tableWidth} ${headerH} re f`, '1 1 1 rg');
  headers.forEach((header, i) => commands.push(`BT /F1 8 Tf ${42 + widths.slice(0, i).reduce((a, b) => a + b, 0) + 4} ${y - 16} Td (${pdfText(String(header).slice(0, 22))}) Tj ET`));
  y -= headerH;
  rows.forEach((row, rowIndex) => {
    if (rowIndex % 2 === 0) commands.push('0.94 0.97 0.97 rg', `42 ${y - rowH} ${tableWidth} ${rowH} re f`, '0.12 0.22 0.27 rg');
    row.forEach((value, i) => {
      const maxChars = Math.max(6, Math.floor((widths[i] - 8) / 4.3));
      commands.push(`BT /F1 7 Tf ${42 + widths.slice(0, i).reduce((a, b) => a + b, 0) + 4} ${y - rowH + 6} Td (${pdfText(display(value).slice(0, maxChars))}) Tj ET`);
    });
    y -= rowH;
  });
  commands.push('0.4 0.45 0.48 rg', `BT /F1 8 Tf 42 28 Td (NutriCare | Rahasia - hasil screening, bukan diagnosis | Halaman ${page + 1} dari ${totalPages}) Tj ET`);
  return commands.join('\n');
}
export function makePdf({ title, subtitle, headers, rows, chart, charts }) {
  const landscape = headers.length > 6, pageWidth = landscape ? 842 : 595, pageHeight = landscape ? 595 : 842;
  const chartSeries = charts || (chart?.length ? [{ label: chart[0].label || 'Tren BMI', points: chart }] : []);
  const rowsPerPage = chartSeries.length ? (landscape ? 8 : 15) : 23;
  const pages = [];
  const pageCount = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  for (let i = 0; i < pageCount; i += 1) pages.push(pdfPage(title, subtitle, headers, rows.slice(i * rowsPerPage, (i + 1) * rowsPerPage), i, pageCount, chartSeries, landscape));
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const pageRefs = [];
  pages.forEach((content, i) => {
    const pageId = objects.length + 1, contentId = pageId + 1;
    pageRefs.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`);
  });
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`;
  let out = '%PDF-1.4\n', offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(out, 'ascii')); out += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'ascii');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'ascii');
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(data) { let crc = 0xffffffff; for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
export function makeZip(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const [filename, value] of Object.entries(files)) {
    const entryName = String(filename).split(/[\\/]/).pop().replace(/[^a-zA-Z0-9_.-]+/g, '-').replace(/^\.+|\.+$/g, '') || 'file.txt';
    const name = Buffer.from(entryName, 'utf8'), raw = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
    const compressed = deflateRawSync(raw), crc = crc32(raw);
    const local = Buffer.alloc(30 + name.length); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); name.copy(local, 30);
    locals.push(local, compressed);
    const central = Buffer.alloc(46 + name.length); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42); name.copy(central, 46);
    centrals.push(central); offset += local.length + compressed.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length, 8); end.writeUInt16LE(centrals.length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}
export function sendReport(res, { format, filename, title, subtitle, headers, rows, pdfHeaders, pdfRows, chart, charts, files }) {
  const baseName = safeName(filename || title), createdDate = new Date().toISOString().slice(0, 10);
  const name = `NutriCare_${baseName}_${createdDate}`;
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  res.set('X-Content-Type-Options', 'nosniff');
  if (format === 'csv') { res.type('text/csv; charset=utf-8').attachment(`${name}.csv`).send(makeCsv(headers, rows)); return; }
  if (format === 'pdf') { res.type('application/pdf').attachment(`${name}.pdf`).send(makePdf({ title, subtitle, headers: pdfHeaders || headers, rows: pdfRows || rows, chart, charts })); return; }
  if (format === 'zip') { res.type('application/zip').attachment(`${name}.zip`).send(makeZip(files || { [`${name}.csv`]: makeCsv(headers, rows) })); return; }
  throw new Error('Format ekspor tidak didukung.');
}
