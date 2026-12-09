const csvValue = (value) => {
  let text = String(value ?? '');
  if (typeof value !== 'number' && /^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
const xmlValue = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const htmlValue = (value) => xmlValue(value).replaceAll('\n', '<br>');

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportReport({ format = 'csv', filename, title, headers, rows, beforeExport, printWindow: suppliedPrintWindow }) {
  const normalized = String(format).toLowerCase();
  if (!['csv', 'xls', 'pdf'].includes(normalized)) throw new Error('Format ekspor tidak didukung.');
  const printWindow = normalized === 'pdf' ? (suppliedPrintWindow || window.open('', '_blank')) : null;
  if (normalized === 'pdf' && !printWindow) throw new Error('Popup laporan diblokir. Izinkan popup untuk membuka dialog cetak/PDF.');
  try { await beforeExport?.(normalized); }
  catch (error) { printWindow?.close(); throw error; }

  if (normalized === 'pdf') {
    const body = [headers, ...rows].map((row, index) => `<tr>${row.map((cell) => `<${index ? 'td' : 'th'}>${htmlValue(cell)}</${index ? 'td' : 'th'}>`).join('')}</tr>`).join('');
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${htmlValue(title)}</title><style>body{font:12px Arial,sans-serif;color:#17212b;padding:24px}h1{font-size:20px}p{color:#52616b}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd5da;padding:7px;text-align:left;vertical-align:top}th{background:#edf4f3}@media print{body{padding:0}tr{break-inside:avoid}}</style></head><body><h1>${htmlValue(title)}</h1><p>Dicetak ${new Date().toLocaleString('id-ID')}</p><table>${body}</table><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),150))</script></body></html>`);
    printWindow.document.close();
    return;
  }
  if (normalized === 'csv') {
    const content = [headers, ...rows].map((row) => row.map(csvValue).join(',')).join('\r\n');
    download(`${filename}.csv`, `\ufeff${content}`, 'text/csv;charset=utf-8');
    return;
  }
  const allRows = [headers, ...rows].map((row) => `<Row>${row.map((cell) => {
    const numeric = typeof cell === 'number' && Number.isFinite(cell);
    return `<Cell><Data ss:Type="${numeric ? 'Number' : 'String'}">${xmlValue(cell)}</Data></Cell>`;
  }).join('')}</Row>`).join('');
  const workbook = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Laporan"><Table>${allRows}</Table></Worksheet></Workbook>`;
  download(`${filename}.xls`, workbook, 'application/vnd.ms-excel;charset=utf-8');
}
