import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Heading, Btn, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { api, apiFile } from '../../api.js';
import { exportReport } from '../../utils/exportReport.js';
import { ExportDialog } from '../../components/ExportDialog.jsx';

const formatDate = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(value)) : '—';
const ageFrom = (value) => {
  if (!value) return '—';
  const born = new Date(value); const now = new Date();
  return now.getFullYear() - born.getFullYear() - ((now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) ? 1 : 0);
};
const sexLabel = { female: 'Perempuan', male: 'Laki-laki', other: 'Lainnya', undisclosed: 'Tidak dicantumkan' };
const metricValue = (history, code) => {
  const value = history?.calculations?.[code]?.value ?? history?.measurements?.[code]?.value;
  return value == null || value === '' ? NaN : Number(value);
};
const displayNumber = (value, digits = 2) => value == null || value === '' || !Number.isFinite(Number(value))
  ? '—' : new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(Number(value));

export function DirectoryPage({ onToast, navigationContext }) {
  const [query, setQuery] = useState('');
  const [employees, setEmployees] = useState([]);
  const [units, setUnits] = useState([]);
  const [directoryUnit, setDirectoryUnit] = useState(navigationContext?.unitId || '');
  const [selectedId, setSelectedId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [reportYear, setReportYear] = useState(String(new Date().getFullYear()));
  const [fromYear, setFromYear] = useState(String(new Date().getFullYear() - 4));
  const [toYear, setToYear] = useState(String(new Date().getFullYear()));

  useEffect(() => { api('/api/petugas/units').then((result) => setUnits(result.items || [])).catch((e) => setError(e.message)); }, []);

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      if (directoryUnit) params.set('unit_id', directoryUnit);
      api(`/api/petugas/employees?${params}`).then((result) => {
        if (!active) return;
        const items = result.items || []; setEmployees(items);
        if (!items.some((item) => String(item.id) === String(selectedId))) setSelectedId(items[0]?.id || null);
      }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [query, directoryUnit]);

  useEffect(() => {
    if (!selectedId) { setProfile(null); setHistory([]); return; }
    let active = true; setProfile(null);
    api(`/api/petugas/employees/${selectedId}/history`).then((result) => {
      if (active) { setProfile(result.employee); setHistory(result.history || []); }
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [selectedId]);

  const latest = history[0];
  const chartHistory = useMemo(() => history.slice(0, 8).reverse(), [history]);
  const exportSelected = async ({ report, format, sections }) => {
    if (filterFrom && filterTo && filterFrom > filterTo) throw new Error('Tanggal mulai harus sebelum atau sama dengan tanggal akhir.');
    const filters = report === 'nutrition_checks' ? { unit_id: filterUnit || null, from: filterFrom || null, to: filterTo || null }
      : report === 'employee_trend_monthly' ? { employee_id: profile?.id, year: reportYear }
        : report === 'employee_trend_yearly' ? { employee_id: profile?.id, from_year: fromYear, to_year: toYear }
          : report === 'employee_full' ? { employee_id: profile?.id, from: filterFrom || null, to: filterTo || null, sections }
            : { employee_id: profile?.id, from: filterFrom || null, to: filterTo || null };
    await exportReport({ format, filename: `${report}-${profile?.employee_no || 'filtered'}`,
      beforeExport: (requestedFormat) => apiFile('/api/reports/export', { method: 'POST', body: JSON.stringify({ report, format: requestedFormat, filters }) }) });
    onToast('File laporan berhasil diunduh.');
  };
  const trendPath = (values) => {
    const points = values.map((value, index) => ({ value, index })).filter((point) => Number.isFinite(point.value));
    if (points.length < 2) return '';
    const min = Math.min(...points.map((point) => point.value)); const max = Math.max(...points.map((point) => point.value)); const range = max - min || 1;
    return points.map((point, index) => `${index ? 'L' : 'M'}${point.index * 400 / Math.max(1, values.length - 1)} ${100 - ((point.value - min) / range) * 80}`).join(' ');
  };
  const trendBreakdown = latest?.calculations?.trend?.breakdown || {};
  const getTrendValue = (...keys) => {
    const key = keys.find((candidate) => trendBreakdown[candidate] !== undefined);
    return key ? displayNumber(trendBreakdown[key]) : '—';
  };

  return <>
      <Heading eyebrow="DIREKTORI PESERTA" title="Direktori & Riwayat Karyawan"
      description="Cari profil karyawan, tinjau pengukuran dan snapshot kalkulasi dari pemeriksaan tersimpan."
      action={<ExportDialog label="Unduh laporan" title="Atur laporan pemeriksaan" report="employee_history" reports={[
        { value: 'employee_history', label: 'Histori individu', description: 'Histori pemeriksaan pada rentang tanggal yang dipilih.' },
        { value: 'employee_trend_monthly', label: 'Tren bulanan individu', description: 'Rata-rata bulanan dan grafik tren dari hasil tersimpan.' },
        { value: 'employee_trend_yearly', label: 'Tren tahunan individu', description: 'Rata-rata tahunan, perubahan, moving average, slope, dan flag anomali yang tersimpan.' },
        { value: 'employee_full', label: 'Laporan individu lengkap', description: 'ZIP dapat memuat identitas, histori, hasil kalkulasi, tren, dan tindak lanjut yang diizinkan.', sections: [
          { value: 'identity', label: 'Identitas karyawan' }, { value: 'history', label: 'Histori pemeriksaan' }, { value: 'measurements', label: 'Pengukuran' },
          { value: 'calculations', label: 'Hasil kalkulasi' }, { value: 'monthly_trend', label: 'Tren bulanan' }, { value: 'yearly_trend', label: 'Tren tahunan' },
          { value: 'followups', label: 'Tindak lanjut' },
        ] },
        { value: 'nutrition_checks', label: 'Pemeriksaan beberapa karyawan', description: 'Hasil pemeriksaan milik akun Petugas, dibatasi unit kerja dan rentang tanggal.' },
      ]} formats={['csv','pdf','zip']} summary="Filter unit dan rentang tanggal tampil di halaman. Laporan individu memerlukan karyawan yang dipilih; laporan beberapa karyawan memakai unit/tanggal." disabled={!profile} onExport={exportSelected} />} />
    {error && <div className="alert" role="alert">{error}</div>}
    <Panel title="Cari Karyawan" subtitle="Data aktif dari direktori karyawan.">
      <label className="search-box directory-search"><Icon name="search" /><input className="search wide-search" placeholder="Cari nama, nomor karyawan, atau unit…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <label>Filter unit direktori<select value={directoryUnit} onChange={(event) => setDirectoryUnit(event.target.value)}><option value="">Semua unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <div className="filter-row"><label>Unit kerja untuk laporan banyak karyawan<select value={filterUnit} onChange={(event) => setFilterUnit(event.target.value)}><option value="">Semua unit yang boleh diakses</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label><label>Dari tanggal<input type="date" value={filterFrom} onChange={(event) => setFilterFrom(event.target.value)} /></label><label>Sampai tanggal<input type="date" value={filterTo} onChange={(event) => setFilterTo(event.target.value)} /></label></div>
      <div className="filter-row"><label>Tahun tren bulanan<input type="number" min="1900" max="2100" value={reportYear} onChange={(event) => setReportYear(event.target.value)} /></label><label>Tahun awal tren tahunan<input type="number" min="1900" max="2100" value={fromYear} onChange={(event) => setFromYear(event.target.value)} /></label><label>Tahun akhir tren tahunan<input type="number" min="1900" max="2100" value={toYear} onChange={(event) => setToYear(event.target.value)} /></label></div>
      <div className="employee-list">
        {employees.map((employee) => <button className={`employee-row ${String(selectedId) === String(employee.id) ? 'selected' : ''}`} onClick={() => setSelectedId(employee.id)} key={employee.id}>
          <span className="avatar">{employee.name.slice(0,1)}</span>
          <span className="employee-main"><b>{employee.name}</b><small>{employee.employee_no} · {employee.unit_name}</small></span>
          <span className="employee-last">Terakhir diperiksa<small>{employee.last_checked ? formatDate(employee.last_checked) : 'Belum ada'}</small></span>
          <Icon name="arrow-right" size={17} />
        </button>)}
      </div>
      {loading && <p className="empty-state">Memuat direktori…</p>}
      {!loading && employees.length === 0 && <p className="empty-state">Tidak ditemukan karyawan yang cocok dengan pencarian.</p>}
    </Panel>

    {profile && <div className="profile-grid">
      <Panel title="Profil Karyawan" subtitle="Informasi dari data kepegawaian">
        <div className="profile-header"><span className="avatar large">{profile.name.slice(0,1)}</span><div><h2>{profile.name}</h2><p>{profile.employee_no} · {profile.job_title_name || 'Jabatan belum dicatat'}</p></div><Pill tone={profile.status === 'active' ? 'green' : 'muted'}>{profile.status === 'active' ? 'Aktif' : 'Tidak aktif'}</Pill></div>
        <div className="profile-facts">
          <div><small>UNIT KERJA</small><b>{profile.unit_name}</b></div>
          <div><small>USIA</small><b>{profile.birth_date ? `${ageFrom(profile.birth_date)} tahun` : '—'}</b></div>
          <div><small>JENIS KELAMIN</small><b>{sexLabel[profile.sex] || '—'}</b></div>
          <div><small>PEMERIKSAAN TERAKHIR</small><b>{latest ? formatDate(latest.checked_at) : 'Belum ada'}</b></div>
        </div>
      </Panel>
      <Panel title="Ringkasan Pengukuran Terakhir" subtitle={latest ? `Diperiksa ${formatDate(latest.checked_at)}` : 'Belum ada pemeriksaan tersimpan'}>
        <div className="trend-numbers">
          <span>Berat terkini<strong>{Number.isFinite(metricValue(latest, 'weight_kg')) ? `${metricValue(latest, 'weight_kg')} kg` : '—'}</strong></span>
          <span>BMI<strong>{displayNumber(latest?.calculations?.bmi?.value)}</strong></span>
          <span>BMR<strong>{displayNumber(latest?.calculations?.bmr?.value, 0)}</strong></span>
          <span>TDEE<strong>{displayNumber(latest?.calculations?.tdee?.value, 0)}</strong></span>
        </div>
        {chartHistory.length > 1 ? <div className="mini-trend trend-dual">
          <div><b>Berat (kg)</b><svg viewBox="0 0 400 115" preserveAspectRatio="none" aria-label="Grafik tren berat"><path d={trendPath(chartHistory.map((item) => metricValue(item, 'weight_kg')))} fill="none" stroke="currentColor" strokeWidth="3" /></svg></div>
          <div><b>BMI</b><svg viewBox="0 0 400 115" preserveAspectRatio="none" aria-label="Grafik tren BMI"><path d={trendPath(chartHistory.map((item) => metricValue(item, 'bmi')))} fill="none" stroke="currentColor" strokeWidth="3" /></svg></div>
          <div className="trend-months">Urutan pemeriksaan dari lama ke terbaru</div>
        </div> : <p className="empty-state">Grafik tren berat dan BMI tersedia setelah ada minimal dua pemeriksaan final.</p>}
        <div className="profile-facts trend-facts">
          <div><small>PERUBAHAN BERAT</small><b>{displayNumber(latest?.calculations?.weight_change?.value)}{latest?.calculations?.weight_change?.value != null ? '%' : ''}</b></div>
          <div><small>WHtR</small><b>{displayNumber(latest?.calculations?.waist_height_ratio?.value)}</b></div>
          <div><small>RATA-RATA BERGERAK 3 BLN</small><b>{getTrendValue('moving_average_3_month','moving_average_3m','ma3','moving_average')}</b></div>
          <div><small>SLOPE TREN 6 BLN</small><b>{getTrendValue('slope_kg_per_month','slope_6m','slope')}</b></div>
        </div>
      </Panel>
      <Panel title="Riwayat Pemeriksaan" subtitle="Mengikuti data dan versi aturan pada setiap pemeriksaan" className="wide-panel">
        <SimpleTable headers={["TANGGAL", "BERAT", "BMI", "STATUS", "VERSI ATURAN", "CATATAN"]}>
          {history.map((item) => <tr key={item.id}>
            <td><b>{formatDate(item.checked_at)}</b><small className="cell-sub">ID {item.id}</small></td>
            <td>{Number.isFinite(metricValue(item,'weight_kg')) ? `${metricValue(item,'weight_kg')} kg` : '—'}</td>
            <td>{item.calculations?.bmi?.value ?? '—'}{item.calculations?.bmi?.category ? ` · ${item.calculations.bmi.category}` : ''}</td>
            <td><Pill tone={item.status === 'final' ? 'green' : 'amber'}>{item.status === 'final' ? 'Final' : 'Draft'}</Pill></td>
            <td>{item.rule_code && item.version ? `${item.rule_code} v${item.version}` : '—'}</td>
            <td>{item.notes || '—'}</td>
          </tr>)}
        </SimpleTable>
        {history.length === 0 && <p className="empty-state">Belum ada riwayat pemeriksaan untuk karyawan ini.</p>}
        <div className="recommendation"><b>Catatan</b><p>Nilai dan hasil hanya ditampilkan dari snapshot yang tersimpan. Informasi screening bukan diagnosis medis.</p></div>
      </Panel>
    </div>}
  </>;
}
