import { useEffect, useMemo, useState } from 'react';
import { api, apiFile } from '../../api.js';
import { Heading, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { exportReport } from '../../utils/exportReport.js';
import { ExportDialog } from '../../components/ExportDialog.jsx';

const numberText = (value, digits = 1) => value === null || value === undefined || !Number.isFinite(Number(value))
  ? '—'
  : new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(Number(value));
const dateText = (value, style = 'medium') => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  const options = style === 'month'
    ? { month: 'short', year: 'numeric' }
    : { dateStyle: ['full', 'long', 'medium', 'short'].includes(style) ? style : 'medium' };
  return new Intl.DateTimeFormat('id-ID', options).format(date);
};
const metric = (row, code) => row?.measurements?.[code]?.value ?? null;
const calc = (row, code) => row?.calculations?.[code]?.value ?? null;
const category = (row) => row?.calculations?.bmi?.category || 'Belum tersedia';

function trendPath(rows, accessor) {
  const points = rows.map((row) => Number(accessor(row))).filter(Number.isFinite);
  if (points.length < 2) return '';
  const min = Math.min(...points), max = Math.max(...points), spread = max - min || 1;
  return points.map((value, index) => `${index ? 'L' : 'M'} ${(index / (points.length - 1)) * 560} ${180 - ((value - min) / spread) * 150}`).join(' ');
}

export function EmployeeHome({ user }) {
  const [reportYear, setReportYear] = useState(String(new Date().getFullYear()));
  const [fromYear, setFromYear] = useState(String(new Date().getFullYear() - 4));
  const [toYear, setToYear] = useState(String(new Date().getFullYear()));
  const [range, setRange] = useState(6);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportSuccess, setExportSuccess] = useState('');
  useEffect(() => {
    let active = true;
    api('/api/employee/me/history')
      .then((result) => { if (active) setData(result); })
      .catch((cause) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const history = data?.history || [];
  const latest = history[0] || null;
  const chartRows = useMemo(() => {
    const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - range);
    return [...history].filter((row) => new Date(row.checked_at) >= cutoff).reverse();
  }, [history, range]);
  const nextSchedule = data?.next_schedule;
  const exportHistory = async ({ report, format, filters: selectedFilters, sections }) => {
    const filters = report === 'employee_trend_monthly' ? { year: selectedFilters.year }
      : report === 'employee_trend_yearly' ? { from_year: selectedFilters.from_year, to_year: selectedFilters.to_year }
        : report === 'employee_full' ? { sections } : {};
    await exportReport({ format, filename: 'NutriCare_Laporan_Pribadi', beforeExport: (requestedFormat) => apiFile('/api/reports/export', {
      method: 'POST', body: JSON.stringify({ report, format: requestedFormat, filters }),
    }) });
  };

  return <>
    <Heading eyebrow="RUANG PRIBADI" title="Beranda & Riwayat Gizi Saya" description="Ringkasan pemeriksaan dan jadwal pribadi Anda." action={<div className="heading-actions"><ExportDialog label="Unduh laporan" title="Atur laporan pribadi" report="employee_full" formats={['csv','pdf','zip']} disabled={!data?.employee} summary="Data hanya untuk akun Anda. Tren memakai rata-rata hasil tersimpan; nilai kosong tetap kosong." reports={[
      { value: 'employee_full', label: 'Laporan individu lengkap', description: 'ZIP berisi dataset terpisah sesuai bagian yang dipilih.', sections: [
        { value: 'identity', label: 'Identitas karyawan' }, { value: 'history', label: 'Histori pemeriksaan' }, { value: 'measurements', label: 'Pengukuran' },
        { value: 'calculations', label: 'Hasil kalkulasi' }, { value: 'monthly_trend', label: 'Tren bulanan' }, { value: 'yearly_trend', label: 'Tren tahunan' },
      ] },
      { value: 'employee_history', label: 'Histori pemeriksaan' },
      { value: 'employee_trend_monthly', label: 'Monitoring tren bulanan', filterFields: [{ key: 'year', label: 'Tahun', type: 'number', min: 1900, max: 2100, value: reportYear, onChange: setReportYear }] },
      { value: 'employee_trend_yearly', label: 'Monitoring tren tahunan', filterFields: [
        { key: 'from_year', label: 'Tahun awal', type: 'number', min: 1900, max: 2100, value: fromYear, onChange: setFromYear },
        { key: 'to_year', label: 'Tahun akhir', type: 'number', min: 1900, max: 2100, value: toYear, onChange: setToYear },
      ] },
    ]} onExport={exportHistory} onSuccess={() => setExportSuccess('Laporan pribadi berhasil diunduh.')} /><Pill tone="green">Data pribadi</Pill></div>} />
    {exportSuccess && <div className="notice" role="status">{exportSuccess}</div>}
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="employee-welcome"><div><span className="eyebrow">SELAMAT DATANG</span><h2>{data?.employee?.name || user?.name || 'Karyawan'}</h2><p>{data?.employee ? `${data.employee.employee_no} · ${data.employee.unit_name}` : 'Informasi karyawan dimuat dari akun Anda.'}</p></div><span className="avatar large">{(data?.employee?.name || user?.name || 'K').slice(0, 1).toUpperCase()}</span></div>
    <div className="metric-grid">
      <Metric label="Berat Terakhir" value={latest ? `${numberText(metric(latest, 'weight_kg'))} kg` : '—'} delta={latest ? dateText(latest.checked_at) : 'Belum ada pemeriksaan final'} icon="scale" color="blue" />
      <Metric label="BMI" value={numberText(calc(latest, 'bmi'))} delta={category(latest)} icon="heart" color="orange" />
      <Metric label="BMR / TDEE" value={latest ? `${numberText(calc(latest, 'bmr'), 0)} / ${numberText(calc(latest, 'tdee'), 0)}` : '—'} delta="kkal per hari · jika tersedia" icon="gauge" color="purple" />
      <Metric label="Jadwal Berikutnya" value={nextSchedule ? dateText(nextSchedule.due_date, 'medium') : '—'} delta={nextSchedule?.unit_name || 'Belum ada jadwal'} icon="schedules" />
    </div>
    <div className="dashboard-grid employee-grid">
      <Panel title="Tren Berat Badan" subtitle="Pemeriksaan final dalam riwayat pribadi" action={<label className="chart-range"><span className="sr-only">Rentang grafik</span><select value={range} onChange={(event) => setRange(Number(event.target.value))}><option value={3}>3 bulan</option><option value={6}>6 bulan</option><option value={12}>12 bulan</option></select></label>}>
        {chartRows.length > 1 ? <svg viewBox="0 0 560 200" className="employee-chart" preserveAspectRatio="none" role="img" aria-label="Grafik tren berat badan"><path d={trendPath(chartRows, (row) => metric(row, 'weight_kg'))} fill="none" stroke="currentColor" strokeWidth="3" /></svg> : <p className="empty-state">Grafik muncul setelah tersedia dua pemeriksaan final dengan berat badan.</p>}
        <div className="trend-months">{chartRows.map((row) => dateText(row.checked_at, 'month')).join(' · ')}</div>
      </Panel>
      <Panel title="Informasi Petugas" subtitle="Catatan pemeriksaan pribadi"><div className="recommendation-card"><span className="welcome-icon">i</span><div><b>Gunakan hasil sebagai informasi pemantauan</b><p>Hasil pada halaman ini bukan diagnosis. Hubungi Petugas Gizi melalui jadwal pemeriksaan jika Anda memerlukan penjelasan.</p><small>{latest ? `Pemeriksaan terakhir · ${dateText(latest.checked_at)}` : 'Belum ada pemeriksaan final'}</small></div></div></Panel>
    </div>
    <Panel title="Riwayat Pemeriksaan Saya" subtitle="Informasi hanya dapat dilihat oleh Anda.">
      <SimpleTable headers={['PERIODE', 'TANGGAL', 'BERAT', 'BMI', 'STATUS', 'CATATAN']}>
        {history.map((row) => <tr key={row.id}><td><b>{dateText(row.checked_at, 'month')}</b></td><td>{dateText(row.checked_at)}</td><td>{metric(row, 'weight_kg') == null ? '—' : `${numberText(metric(row, 'weight_kg'))} kg`}</td><td>{numberText(calc(row, 'bmi'))}{calc(row, 'bmi') != null ? ` · ${category(row)}` : ''}</td><td><Pill tone="green">Final</Pill></td><td>{row.notes || '—'}</td></tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat riwayat…</p>}
      {!loading && !error && history.length === 0 && <p className="empty-state">Belum ada pemeriksaan final untuk akun Anda.</p>}
    </Panel>
  </>;
}
