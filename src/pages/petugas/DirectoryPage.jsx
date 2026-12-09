import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Heading, Btn, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { exportReport } from '../../utils/exportReport.js';

const formatDate = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(value)) : '—';
const ageFrom = (value) => {
  if (!value) return '—';
  const born = new Date(value); const now = new Date();
  return now.getFullYear() - born.getFullYear() - ((now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) ? 1 : 0);
};
const sexLabel = { female: 'Perempuan', male: 'Laki-laki', other: 'Lainnya', undisclosed: 'Tidak dicantumkan' };
const metricValue = (history, code) => Number(history?.calculations?.[code]?.value ?? history?.measurements?.[code]?.value);

export function DirectoryPage({ onToast }) {
  const [query, setQuery] = useState('');
  const [employees, setEmployees] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportFormat, setExportFormat] = useState('csv');

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const timer = setTimeout(() => {
      api(`/api/petugas/employees?q=${encodeURIComponent(query)}`).then((result) => {
        if (!active) return;
        const items = result.items || []; setEmployees(items);
        if (!items.some((item) => String(item.id) === String(selectedId))) setSelectedId(items[0]?.id || null);
      }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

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
  const exportHistory = async () => {
    if (!profile) return;
    const printWindow = exportFormat === 'pdf' ? window.open('', '_blank') : null;
    if (exportFormat === 'pdf' && !printWindow) { setError('Popup laporan diblokir. Izinkan popup untuk membuka dialog cetak/PDF.'); return; }
    try {
      const headers = ['Tanggal','Status','Berat (kg)','BMI','Rasio pinggang/tinggi','Versi aturan','Catatan'];
      const rows = history.map((item) => [
        formatDate(item.checked_at), item.status, metricValue(item,'weight_kg'), item.calculations?.bmi?.value ?? '',
        item.calculations?.waist_height_ratio?.value ?? '', item.rule_code && item.version ? `${item.rule_code} v${item.version}` : '', item.notes,
      ]);
      await exportReport({ format: exportFormat, filename: `riwayat-${profile.employee_no}`, title: `Riwayat Pemeriksaan ${profile.name}`, headers, rows, printWindow,
        beforeExport: (format) => api('/api/petugas/exports', { method: 'POST', body: JSON.stringify({ report: 'employee_history', format, filters: { employee_id: profile.id }, row_count: rows.length }) }) });
    } catch (e) { setError(e.message); return; }
    onToast(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Riwayat pemeriksaan diekspor.');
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
    return key ? trendBreakdown[key] : '—';
  };

  return <>
    <Heading eyebrow="DIREKTORI PESERTA" title="Direktori & Riwayat Karyawan"
      description="Cari profil karyawan, tinjau pengukuran dan snapshot kalkulasi dari pemeriksaan tersimpan."
      action={<div className="heading-actions"><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" onClick={exportHistory} disabled={!profile}><Icon name="download" size={17} /> Ekspor riwayat</Btn></div>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <Panel title="Cari Karyawan" subtitle="Data aktif dari direktori karyawan.">
      <label className="search-box directory-search"><Icon name="search" /><input className="search wide-search" placeholder="Cari nama, nomor karyawan, atau unit…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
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
          <span>BMI<strong>{latest?.calculations?.bmi?.value ?? '—'}</strong></span>
          <span>BMR<strong>{latest?.calculations?.bmr?.value ?? '—'}</strong></span>
          <span>TDEE<strong>{latest?.calculations?.tdee?.value ?? '—'}</strong></span>
        </div>
        {chartHistory.length > 1 ? <div className="mini-trend trend-dual">
          <div><b>Berat (kg)</b><svg viewBox="0 0 400 115" preserveAspectRatio="none" aria-label="Grafik tren berat"><path d={trendPath(chartHistory.map((item) => metricValue(item, 'weight_kg')))} fill="none" stroke="currentColor" strokeWidth="3" /></svg></div>
          <div><b>BMI</b><svg viewBox="0 0 400 115" preserveAspectRatio="none" aria-label="Grafik tren BMI"><path d={trendPath(chartHistory.map((item) => Number(item.calculations?.bmi?.value)))} fill="none" stroke="currentColor" strokeWidth="3" /></svg></div>
          <div className="trend-months">Urutan pemeriksaan dari lama ke terbaru</div>
        </div> : <p className="empty-state">Grafik tren berat dan BMI tersedia setelah ada minimal dua pemeriksaan final.</p>}
        <div className="profile-facts trend-facts">
          <div><small>PERUBAHAN BERAT</small><b>{latest?.calculations?.weight_change?.value ?? '—'}{latest?.calculations?.weight_change?.value != null ? '%' : ''}</b></div>
          <div><small>WHtR</small><b>{latest?.calculations?.waist_height_ratio?.value ?? '—'}</b></div>
          <div><small>RATA-RATA BERGERAK 3 BLN</small><b>{getTrendValue('moving_average_3m','ma3','moving_average')}</b></div>
          <div><small>SLOPE TREN 6 BLN</small><b>{getTrendValue('slope_6m','slope')}</b></div>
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
