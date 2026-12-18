import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { makeCsv, makePdf, makeZip, makeEmployeePdf } from '../src/reportExports.js';

test('CSV adds UTF-8 BOM, quotes cells, and neutralizes spreadsheet formulas', () => {
  const csv = makeCsv(['nama', 'nilai'], [['=HYPERLINK("https://example.test")', '-5+cmd'], ['karyawan', '-18.25']]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example\.test""\)"/);
  assert.match(csv, /"'-5\+cmd"/);
  assert.match(csv, /"-18\.25"/);
});

test('PDF output has a valid PDF signature, page tree, and footer', () => {
  const pdf = makePdf({ title: 'Laporan Gizi', subtitle: 'Data tersimpan', headers: ['Nama', 'BMI'], rows: [['Karyawan', '22.1']] });
  const text = pdf.toString('ascii');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\/Type \/Pages/);
  assert.match(text, /Halaman 1 dari 1/);
  assert.match(text, /%%EOF$/);
});

test('ZIP contains readable compressed files and a central directory', () => {
  const zip = makeZip({ 'report.csv': '\ufeffnama\r\ncontoh', 'extra.txt': 'content' });
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.match(zip.toString('binary'), /report\.csv/);
  const nameLength = zip.readUInt16LE(26), compressedLength = zip.readUInt32LE(18);
  const dataStart = 30 + nameLength;
  assert.equal(inflateRawSync(zip.subarray(dataStart, dataStart + compressedLength)).toString('utf8'), '\ufeffnama\r\ncontoh');
  assert.ok(zip.includes(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
  assert.ok(zip.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
});

test('PDF reports place identity before trend and report data', () => {
  const text = makePdf({
    title: 'Tren Gizi', subtitle: 'Periode uji', headers: ['Periode', 'BMI'],
    rows: [['2026-12', 22]], charts: [{ label: 'BMI', points: [{ label: '2026-12', value: 22 }] }],
    bio: { employee_no: 'DT-01', name: 'Karyawan Uji', sex: 'male', birth_date: '1996-01-01' }
  }).toString('ascii');
  assert.ok(text.indexOf('BIODATA KARYAWAN') < text.indexOf('TREN DAN STATISTIK'));
  assert.ok(text.indexOf('TREN DAN STATISTIK') < text.indexOf('DATA LAPORAN'));
  assert.match(text, /Karyawan Uji/);
  assert.match(text, /SISTEM MONITORING/);
});

test('individual PDF includes saved calculation details', () => {
  const text = makeEmployeePdf({
    title: 'Riwayat', employee: { employee_no: 'DT-01', name: 'Karyawan Uji', birth_date: '1996-01-01' },
    history: [{ checked_at: '2026-12-18', status: 'final', measurements: {}, calculations: { bmr: { value: 1500 }, tdee: { value: 2100 } } }]
  }).toString('ascii');
  assert.match(text, /BIODATA KARYAWAN/);
  assert.match(text, /RINCIAN HASIL PEMERIKSAAN/);
  assert.match(text, /BMR: 1500/);
  assert.match(text, /TDEE: 2100/);
});
