import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

// RGB image, flattened on white and compressed for the PDF image XObject.
const logoHex = readFileSync(new URL('../assets/sismg-logo.rgb.deflate', import.meta.url)).toString('hex') + '>';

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

const pdfPlain = (value) => display(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, ' ');
const pdfText = (value) => pdfPlain(value).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
const dateOnly = value => value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : '-';
const sexName = value => ({ female: 'Perempuan', male: 'Laki-laki', other: 'Lainnya', undisclosed: 'Tidak dicantumkan' })[value] || '-';
const statusName = value => ({ active: 'Aktif', inactive: 'Tidak Aktif', locked: 'Terkunci' })[value] || value || '-';
function pdfPage(title, subtitle, headers, rows, page, totalPages, charts, landscape, bio, chartOnly) {
  const width = landscape ? 842 : 595, height = landscape ? 595 : 842, tableWidth = width - 84;
  const commands = [];
  drawEmployeeHeader(commands, title, page + 1, totalPages, width, height);
  const top = height - 116;
  sectionTitle(commands, '1', bio?.employee_no ? 'BIODATA KARYAWAN' : 'INFORMASI PENGGUNA', top);
  const fields = bio?.employee_no
    ? [['Nama Lengkap', bio.name], ['Kode Karyawan', bio.employee_no], ['Unit Kerja', bio.unit_name], ['Jabatan', bio.job_title],
       ['Jenis Kelamin', sexName(bio.sex)], ['Tanggal Lahir', dateOnly(bio.birth_date)], ['Status', statusName(bio.status)]]
    : [['Nama', bio?.name], ['Username', bio?.username], ['Peran', bio?.role], ['Jenis Laporan', title]];
  const columns = 2, fieldWidth = (tableWidth - 20) / columns;
  fields.forEach(([label, value], index) => employeeField(commands, label, value,
    42 + (index % columns) * (fieldWidth + 20), top - 25 - Math.floor(index / columns) * 35, fieldWidth));
  let y = top - 25 - Math.ceil(fields.length / columns) * 35 - 12;
  sectionTitle(commands, '2', chartOnly ? 'TREN DAN STATISTIK' : 'DATA LAPORAN', y);
  y -= 20;
  commands.push('0.12 0.22 0.27 rg', `BT /F2 9 Tf 42 ${y} Td (${pdfText(String(title).slice(0, 90))}) Tj ET`);
  y -= 15;
  if (subtitle && page === 0) {
    commands.push('0.36 0.41 0.43 rg', `BT /F1 7 Tf 42 ${y} Td (${pdfText(String(subtitle).slice(0, Math.floor(tableWidth / 4)))}) Tj ET`);
    y -= 14;
  }
  if (chartOnly && charts?.length) {
    const cols = charts.length > 1 ? 2 : 1, gap = 18, graphW = (tableWidth - gap * (cols - 1)) / cols;
    const graphH = 76;
    charts.slice(0, 6).forEach((chart, index) => {
      const col = index % cols, row = Math.floor(index / cols), gx = 42 + col * (graphW + gap), gy = y - row * (graphH + 9);
      commands.push(`0.95 0.97 0.97 rg ${gx} ${gy - graphH + 5} ${graphW} ${graphH} re f`, '0.12 0.22 0.27 rg',
        `BT /F1 8 Tf ${gx + 7} ${gy - 12} Td (${pdfText(chart.label || 'Tren')}) Tj ET`);
      const points = (chart.points || []).filter((point) => Number.isFinite(Number(point.value)));
      if (points.length > 1) {
        const values = points.map((point) => Number(point.value)), min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
        const px = (i) => gx + 14 + i * (graphW - 28) / Math.max(points.length - 1, 1);
        const py = (value) => gy - 55 + (value - min) * 27 / range;
        commands.push('0.02 0.49 0.45 RG 1.5 w');
        points.forEach((point, i) => {
          const x = px(i), valueY = py(Number(point.value));
          commands.push(`${x} ${valueY} 2.4 2.4 re f`);
          if (i) commands.push(`${px(i - 1)} ${py(Number(points[i - 1].value))} m ${x} ${valueY} l S`);
          commands.push('0.12 0.22 0.27 rg', `BT /F1 6 Tf ${x - 9} ${valueY + 5} Td (${pdfText(Number(point.value).toFixed(1))}) Tj ET`);
        });
        commands.push(`BT /F1 6 Tf ${gx + 6} ${gy - 69} Td (Y: nilai | X: ${pdfText(points[0].label || '')} s.d. ${pdfText(points.at(-1).label || '')}) Tj ET`);
      } else {
        commands.push('0.35 0.4 0.43 rg', `BT /F1 7 Tf ${gx + 10} ${gy - 52} Td (Data belum cukup untuk tren) Tj ET`);
      }
    });
    return commands.join('\n');
  }
  const widths = headers.map(() => tableWidth / Math.max(headers.length, 1));
  const headerH = 24, rowH = 18;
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
export function makePdf({ title, subtitle, headers, rows, chart, charts, bio }) {
  const landscape = headers.length > 4, pageWidth = landscape ? 842 : 595, pageHeight = landscape ? 595 : 842;
  const chartSeries = charts || (chart?.length ? [{ label: chart[0].label || 'Tren BMI', points: chart }] : []);
  const rowsPerPage = landscape ? 12 : 24;
  const descriptors = [];
  for (let i = 0; i < chartSeries.length; i += 4) {
    descriptors.push({ headers: [], rows: [], chartOnly: true, charts: chartSeries.slice(i, i + 4) });
  }
  // Split wide tables into readable column groups without dropping metrics.
  const columnsPerPage = landscape ? 6 : 4;
  for (let col = 0; col < Math.max(headers.length, 1); col += columnsPerPage) {
    const groupHeaders = headers.slice(col, col + columnsPerPage);
    const groupRows = rows.map(row => row.slice(col, col + columnsPerPage));
    for (let start = 0; start < Math.max(groupRows.length, 1); start += rowsPerPage) {
      descriptors.push({ headers: groupHeaders, rows: groupRows.slice(start, start + rowsPerPage), chartOnly: false });
    }
  }
  const pages = descriptors.map((part, i) => pdfPage(title, subtitle, part.headers, part.rows, i, descriptors.length, part.charts || [], landscape, bio, part.chartOnly));
  return makePdfDocument(pages, pageWidth, pageHeight);
}

function makePdfDocument(pages, pageWidth, pageHeight) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Type /XObject /Subtype /Image /Width 240 /Height 270 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /FlateDecode] /Length ${logoHex.length} >>\nstream\n${logoHex}\nendstream`];
  const pageRefs = [];
  pages.forEach((content, i) => {
    const pageId = objects.length + 1, contentId = pageId + 1;
    pageRefs.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`);
  });
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`;
  let out = '%PDF-1.4\n', offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(out, 'ascii')); out += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'ascii');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'ascii');
}

const employeeField = (commands, label, value, x, y, width) => {
  commands.push('0.39 0.45 0.48 rg', `BT /F1 8 Tf ${x} ${y} Td (${pdfText(label)}) Tj ET`,
    '0.08 0.12 0.14 rg', `BT /F1 10 Tf ${x} ${y - 15} Td (${pdfText(value || '-')}) Tj ET`,
    '0.45 0.5 0.52 RG 0.55 w', `${x} ${y - 20} m ${x + width} ${y - 20} l S`);
};

const sectionTitle = (commands, number, title, y) => {
  commands.push('0.08 0.13 0.15 rg', `BT /F2 11 Tf 42 ${y} Td (${number}. ${pdfText(title)}) Tj ET`);
};

const monthLabel = (value) => {
  const match = /^(\d{4})-(\d{2})/.exec(String(value || ''));
  if (!match) return String(value || '').slice(0, 7);
  const month = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][Number(match[2]) - 1];
  return `${month || match[2]} ${match[1]}`;
};

const metricValue = (row, metric) => {
  const calculated = row.calculations?.[metric]?.value;
  const measured = row.measurements?.[metric]?.value;
  const value = calculated ?? measured;
  return value == null || !Number.isFinite(Number(value)) ? null : Number(value);
};

const formatMetric = (value) => value == null ? '-' : Number(value).toFixed(1);

function drawEmployeeLogo(commands) {
  commands.push('q 48 0 0 54 42 759 cm /Logo Do Q');
}

function drawEmployeeHeader(commands, title, page, totalPages, width = 595, height = 842) {
  commands.push(`q 1 0 0 1 0 ${height - 842} cm`);
  drawEmployeeLogo(commands);
  commands.push('Q');
  const top = height - 50, right = width - 190;
  commands.push('0.08 0.12 0.14 rg', `BT /F1 15 Tf 102 ${top} Td (SISTEM MONITORING) Tj ET`,
    `BT /F1 15 Tf 102 ${top - 19} Td (GIZI KARYAWAN) Tj ET`,
    '0.38 0.43 0.45 rg', `BT /F1 8 Tf ${right} ${top} Td (${pdfText(String(title).slice(0, 32))}) Tj ET`,
    `BT /F1 7 Tf ${right} ${top - 15} Td (NutriCare | Rahasia) Tj ET`,
    `0.08 0.12 0.14 RG 0.8 w 42 ${height - 90} m ${width - 42} ${height - 90} l S`);
  commands.push('0.37 0.42 0.44 rg', `BT /F1 7 Tf 42 27 Td (NutriCare | Data pemeriksaan bukan diagnosis | Halaman ${page} dari ${totalPages}) Tj ET`);
}

function drawEmployeeChart(commands, history) {
  const series = [
    { key: 'weight_kg', label: 'Berat (kg)', color: '0.39 0.40 0.86' },
    { key: 'bmi', label: 'BMI', color: '0.20 0.68 0.57' },
    { key: 'waist_cm', label: 'Lingkar pinggang (cm)', color: '0.96 0.51 0.47' },
  ];
  const grouped = new Map();
  history.filter((row) => row.status === 'final').forEach((row) => {
    const period = String(row.period || row.checked_at || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) return;
    const bucket = grouped.get(period) || { period, values: {} };
    for (const item of series) {
      const value = metricValue(row, item.key);
      if (value != null) (bucket.values[item.key] ||= []).push(value);
    }
    grouped.set(period, bucket);
  });
  const points = [...grouped.values()].sort((a, b) => a.period.localeCompare(b.period)).slice(-6)
    .map((bucket) => ({ period: bucket.period, values: Object.fromEntries(series.map((item) => {
      const values = bucket.values[item.key] || [];
      return [item.key, values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null];
    })) }));
  const plotX = 111, plotWidth = 412, top = 526, rowHeight = 25, gridBottom = top - Math.max(points.length, 1) * rowHeight + 6;
  for (let tick = 0; tick <= 100; tick += 20) {
    const x = plotX + plotWidth * tick / 100;
    commands.push('0.77 0.8 0.81 RG 0.35 w', `${x} ${gridBottom - 2} m ${x} ${top + 5} l S`,
      '0.36 0.4 0.42 rg', `BT /F1 6 Tf ${x - 5} ${top + 12} Td (${tick}) Tj ET`);
  }
  if (!points.length) {
    commands.push('0.4 0.45 0.47 rg', 'BT /F1 9 Tf 118 468 Td (Belum tersedia data pemeriksaan final untuk grafik.) Tj ET');
  }
  points.forEach((point, index) => {
    const baseY = top - (index + 1) * rowHeight + 3;
    commands.push('0.22 0.26 0.28 rg', `BT /F1 7 Tf 43 ${baseY + 2} Td (${pdfText(monthLabel(point.period))}) Tj ET`);
    series.forEach((item, seriesIndex) => {
      const value = point.values[item.key];
      if (value == null) return;
      const maxValue = Math.max(...points.map((entry) => entry.values[item.key] || 0), 0.01);
      const barWidth = Math.max(2, plotWidth * value / maxValue);
      const y = baseY + 10 - seriesIndex * 6;
      commands.push(`${item.color} rg`, `${plotX} ${y} ${barWidth} 4.2 re f`,
        '0.2 0.23 0.24 rg', `BT /F1 6 Tf ${Math.min(plotX + barWidth + 3, 536)} ${y + 0.5} Td (${pdfText(formatMetric(value))}) Tj ET`);
    });
  });
  let legendX = 111;
  series.forEach((item) => {
    commands.push(`${item.color} rg`, `${legendX} 356 7 7 re f`, '0.22 0.26 0.28 rg',
      `BT /F1 7 Tf ${legendX + 11} 356 Td (${pdfText(item.label)}) Tj ET`);
    legendX += item.key === 'waist_cm' ? 127 : 94;
  });
  commands.push('0.38 0.43 0.45 rg', 'BT /F1 6 Tf 111 344 Td (Rata-rata per periode pemeriksaan; setiap metrik memakai skala relatifnya sendiri.) Tj ET');
}

const employeeTableHeaders = ['Tanggal','Periode','Berat kg','BMI','Kategori BMI','Lingkar cm','Risiko','Tindak lanjut'];
const employeeTableWidths = [53,49,54,43,75,58,70,109];

function employeeTableRow(row) {
  return [String(row.checked_at || '').slice(0, 10), String(row.period || '').slice(0, 7),
    formatMetric(metricValue(row, 'weight_kg')), formatMetric(metricValue(row, 'bmi')),
    row.calculations?.bmi?.category || '-', formatMetric(metricValue(row, 'waist_cm')),
    formatMetric(metricValue(row, 'risk_score')), row.follow_up_status || (row.status === 'final' ? 'Tidak ada' : 'Draft')];
}

function drawEmployeeTable(commands, rows, startY, continued = false) {
  const left = 42, tableWidth = employeeTableWidths.reduce((sum, width) => sum + width, 0), headerH = 22, rowH = 17;
  commands.push('0.07 0.43 0.37 rg', `${left} ${startY - headerH} ${tableWidth} ${headerH} re f`, '1 1 1 rg');
  let x = left;
  employeeTableHeaders.forEach((header, index) => {
    commands.push(`BT /F2 6.7 Tf ${x + 3} ${startY - 14} Td (${pdfText(header)}) Tj ET`);
    x += employeeTableWidths[index];
  });
  let y = startY - headerH;
  if (!rows.length && !continued) {
    commands.push('0.96 0.97 0.97 rg', `${left} ${y - rowH} ${tableWidth} ${rowH} re f`, '0.22 0.26 0.28 rg',
      `BT /F1 7 Tf ${left + 5} ${y - 11} Td (Belum ada histori pemeriksaan pada filter yang dipilih.) Tj ET`);
    return y - rowH;
  }
  rows.forEach((row, rowIndex) => {
    if (rowIndex % 2 === 0) commands.push('0.95 0.97 0.97 rg', `${left} ${y - rowH} ${tableWidth} ${rowH} re f`);
    const values = employeeTableRow(row); x = left;
    values.forEach((value, index) => {
      const maxChars = Math.max(5, Math.floor((employeeTableWidths[index] - 6) / 3.4));
      commands.push('0.12 0.16 0.17 rg', `BT /F1 6.4 Tf ${x + 3} ${y - 11.5} Td (${pdfText(String(value).slice(0, maxChars))}) Tj ET`);
      x += employeeTableWidths[index];
    });
    y -= rowH;
  });
  return y;
}

function drawRecommendations(commands, history, startY, maxItems = 3) {
  const recommendations = [...new Map(history.filter((row) => row.follow_up_note)
    .map((row) => [String(row.follow_up_note).trim(), row])).values()].slice(0, maxItems);
  sectionTitle(commands, '4', 'SARAN TINDAK LANJUT', startY);
  if (!recommendations.length) {
    commands.push('0.32 0.37 0.39 rg', `BT /F1 8 Tf 58 ${startY - 19} Td (Belum ada saran tindak lanjut yang tercatat.) Tj ET`,
      `BT /F1 7 Tf 58 ${startY - 33} Td (Bagian ini menampilkan catatan tersimpan dan bukan rekomendasi medis otomatis.) Tj ET`);
    return;
  }
  let y = startY - 21;
  recommendations.forEach((row, index) => {
    const text = pdfPlain(row.follow_up_note).slice(0, 112);
    commands.push('0.1 0.14 0.15 rg', `BT /F1 8 Tf 54 ${y} Td (${index + 1}. ${pdfText(text.slice(0, 88))}) Tj ET`);
    if (text.length > 88) commands.push(`BT /F1 8 Tf 67 ${y - 12} Td (${pdfText(text.slice(88))}) Tj ET`);
    y -= text.length > 88 ? 27 : 16;
  });
  commands.push('0.36 0.41 0.43 rg', `BT /F1 6.5 Tf 54 ${Math.max(y - 2, 42)} Td (Catatan tindak lanjut tersimpan; bukan rekomendasi medis otomatis.) Tj ET`);
}

function employeeBioCommands(commands, employee) {
  sectionTitle(commands, '1', 'BIODATA KARYAWAN', 726);
  employeeField(commands, 'Nama Lengkap', employee.name, 42, 702, 235);
  employeeField(commands, 'Kode Karyawan', employee.employee_no, 318, 702, 235);
  employeeField(commands, 'Unit Kerja', employee.unit_name, 42, 661, 235);
  employeeField(commands, 'Jabatan', employee.job_title, 318, 661, 235);
  const sexLabel = ({ female: 'Perempuan', male: 'Laki-laki', other: 'Lainnya', undisclosed: 'Tidak dicantumkan' })[employee.sex] || employee.sex || '-';
  const statusLabel = employee.status === 'active' ? 'Aktif' : employee.status === 'inactive' ? 'Tidak Aktif' : employee.status || '-';
  employeeField(commands, 'Jenis Kelamin', sexLabel, 42, 620, 150);
  employeeField(commands, 'Tanggal Lahir', dateOnly(employee.birth_date), 222, 620, 150);
  employeeField(commands, 'Status', statusLabel, 402, 620, 150);
}

export function makeEmployeePdf({ title, employee, history = [] }) {
  const pages = [], pageWidth = 595, pageHeight = 842;
  const firstRows = history.slice(0, 6), remaining = history.slice(6);
  const continuationChunks = [];
  for (let i = 0; i < remaining.length; i += 30) continuationChunks.push(remaining.slice(i, i + 30));
  const detailChunks = [];
  for (let i = 0; i < history.length; i += 2) detailChunks.push(history.slice(i, i + 2));
  const totalPages = 1 + continuationChunks.length + detailChunks.length;

  const first = [];
  drawEmployeeHeader(first, 'LAPORAN INDIVIDU', 1, totalPages);
  employeeBioCommands(first, employee);
  sectionTitle(first, '2', 'RINGKASAN GIZI KARYAWAN', 574);
  first.push('0.39 0.44 0.46 rg', 'BT /F1 7 Tf 42 554 Td (Tren enam periode pemeriksaan final terakhir) Tj ET');
  drawEmployeeChart(first, history);
  sectionTitle(first, '3', 'KETERANGAN', 325);
  first.push('0.08 0.13 0.15 rg', 'BT /F2 9 Tf 274 304 Td (TABEL) Tj ET');
  const tableEnd = drawEmployeeTable(first, firstRows, 289);
  if (history.length > 6) {
    first.push('0.36 0.41 0.43 rg', `BT /F1 7 Tf 42 ${Math.max(tableEnd - 14, 72)} Td (Rincian pemeriksaan berlanjut pada halaman berikutnya.) Tj ET`);
  } else {
    drawRecommendations(first, history, Math.min(tableEnd - 25, 158), 3);
  }
  if (history.length) first.push('0.36 0.41 0.43 rg', 'BT /F1 7 Tf 42 48 Td (Rincian hasil pemeriksaan tersedia pada halaman berikutnya.) Tj ET');
  pages.push(first.join('\n'));

  continuationChunks.forEach((chunk, index) => {
    const commands = [];
    drawEmployeeHeader(commands, 'LANJUTAN RIWAYAT PEMERIKSAAN', index + 2, totalPages);
    commands.push('0.08 0.13 0.15 rg', `BT /F1 11 Tf 42 724 Td (3. RINGKASAN PEMERIKSAAN - LANJUTAN) Tj ET`);
    const tableEndY = drawEmployeeTable(commands, chunk, 704, true);
    if (index === continuationChunks.length - 1) drawRecommendations(commands, history, tableEndY - 18, 3);
    pages.push(commands.join('\n'));
  });
  detailChunks.forEach((chunk, index) => {
    const commands = [];
    drawEmployeeHeader(commands, 'RINCIAN HASIL PEMERIKSAAN', 2 + continuationChunks.length + index, totalPages);
    sectionTitle(commands, '5', 'RINCIAN HASIL PEMERIKSAAN', 726);
    chunk.forEach((row, position) => {
      const top = 700 - position * 305;
      commands.push('0.07 0.43 0.37 rg', `BT /F2 10 Tf 42 ${top} Td (Pemeriksaan ${pdfText(dateOnly(row.checked_at))} | ${pdfText(row.status)}) Tj ET`);
      const metrics = [
        ['Tinggi (cm)', row.measurements?.height_cm?.value], ['Berat (kg)', metricValue(row, 'weight_kg')],
        ['Lingkar pinggang (cm)', metricValue(row, 'waist_cm')], ['Faktor aktivitas', row.measurements?.activity_factor?.value],
        ['BMI', metricValue(row, 'bmi')], ['Kategori BMI', row.calculations?.bmi?.category],
        ['BMR', metricValue(row, 'bmr')], ['TDEE', metricValue(row, 'tdee')],
        ['Rasio pinggang/tinggi', metricValue(row, 'waist_height_ratio')], ['Perubahan berat (%)', metricValue(row, 'weight_change')],
        ['Skor risiko', metricValue(row, 'risk_score')], ['Kategori risiko', row.calculations?.risk_score?.category],
        ['Anomali', row.calculations?.anomaly?.category], ['Versi aturan', row.rule_code ? `${row.rule_code} v${row.version}` : null],
        ['Petugas pemeriksa', row.examiner_name], ['Usia saat pemeriksaan', row.age_at_exam],
        ['Moving average 3 bulan', row.calculations?.trend?.breakdown?.moving_average_3_month],
        ['Slope (kg/bulan)', row.calculations?.trend?.breakdown?.slope_kg_per_month],
        ['Prioritas tindak lanjut', row.follow_up_priority], ['Tenggat tindak lanjut', row.follow_up_due_date ? dateOnly(row.follow_up_due_date) : null],
        ['Status tindak lanjut', row.follow_up_status], ['Periode', row.period]
      ];
      metrics.forEach(([label, value], i) => {
        const x = i % 2 ? 318 : 42, y = top - 20 - Math.floor(i / 2) * 17;
        commands.push('0.12 0.16 0.17 rg', `BT /F1 8 Tf ${x} ${y} Td (${pdfText(label)}: ${pdfText(value == null ? '-' : value)}) Tj ET`);
      });
      const note = String(row.notes || '-'), y = top - 212;
      commands.push(`BT /F1 8 Tf 42 ${y} Td (Catatan: ${pdfText(note.slice(0, 100))}) Tj ET`);
      if (note.length > 100) commands.push(`BT /F1 8 Tf 42 ${y - 12} Td (${pdfText(note.slice(100, 200))}) Tj ET`);
      if (row.follow_up_note) commands.push(`BT /F1 8 Tf 42 ${y - 25} Td (Tindak lanjut: ${pdfText(String(row.follow_up_note).slice(0, 90))}) Tj ET`);
    });
    pages.push(commands.join('\n'));
  });
  return makePdfDocument(pages, pageWidth, pageHeight);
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
export function sendReport(res, { format, filename, title, subtitle, headers, rows, pdfHeaders, pdfRows, chart, charts, files, employeeProfile, employeeHistory, reportBio }) {
  const baseName = safeName(filename || title), createdDate = new Date().toISOString().slice(0, 10);
  const name = `NutriCare_${baseName}_${createdDate}`;
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  res.set('X-Content-Type-Options', 'nosniff');
  if (format === 'csv') { res.type('text/csv; charset=utf-8').attachment(`${name}.csv`).send(makeCsv(headers, rows)); return; }
  if (format === 'pdf') {
    const pdf = employeeProfile
      ? makeEmployeePdf({ title, employee: employeeProfile, history: employeeHistory || [] })
      : makePdf({ title, subtitle, headers: pdfHeaders || headers, rows: pdfRows || rows, chart, charts, bio: reportBio });
    res.type('application/pdf').attachment(`${name}.pdf`).send(pdf); return;
  }
  if (format === 'zip') { res.type('application/zip').attachment(`${name}.zip`).send(makeZip(files || { [`${name}.csv`]: makeCsv(headers, rows) })); return; }
  throw new Error('Format ekspor tidak didukung.');
}
