import { useEffect, useMemo, useState } from 'react';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { api } from '../../api.js';
import { exportReport } from '../../utils/exportReport.js';

const currentPeriod = () => new Date().toISOString().slice(0, 7);
const dateText = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`)) : '—';
const distributionText = (value) => Object.entries(value || {}).map(([category, count]) => `${category}: ${count}`).join(' · ') || 'Belum tersedia';

export function OpsDashboard({ onNavigate, onToast }) {
  const [data, setData] = useState(null);
  const [units, setUnits] = useState([]);
  const [error, setError] = useState('');
  const [granularity, setGranularity] = useState('month');
  const [period, setPeriod] = useState(currentPeriod);
  const [unitId, setUnitId] = useState('');
  const [bmiCategory, setBmiCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [exportFormat, setExportFormat] = useState('csv');

  useEffect(() => { api('/api/petugas/units').then((result) => setUnits(result.items || [])).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (granularity === 'year' && !/^\d{4}$/.test(period)) setPeriod(String(new Date().getFullYear()));
    if (granularity === 'month' && !/^\d{4}-\d{2}$/.test(period)) setPeriod(currentPeriod());
  }, [granularity, period]);
  useEffect(() => {
    if (granularity === 'year' ? !/^\d{4}$/.test(period) : !/^\d{4}-\d{2}$/.test(period)) return;
    let active = true;
    setLoading(true); setError('');
    const query = new URLSearchParams({ granularity, period });
    if (unitId) query.set('unit_id', unitId);
    if (bmiCategory) query.set('bmi_category', bmiCategory);
    api(`/api/petugas/dashboard?${query}`).then((result) => { if (active) setData(result); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [granularity, period, unitId, bmiCategory]);

  const summary = data?.summary || {};
  const categoryOptions = useMemo(() => [...new Set((data?.units || []).flatMap((row) => Object.keys(row.bmi_distribution || {})).filter((key) => key !== 'Belum dihitung'))], [data]);
  const dueLabel = (date) => {
    if (!date) return '—';
    const days = Math.floor((new Date(`${String(date).slice(0, 10)}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return days < 0 ? `Terlambat ${Math.abs(days)} hari` : days === 0 ? 'Hari ini' : dateText(date);
  };
  const periodLabel = granularity === 'year' ? `Tahun ${period}` : period ? new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date(`${period}-01T00:00:00`)) : 'Pilih periode';
  const exportAggregate = async () => {
    if (!data) return;
    const headers = ['Periode','Unit','Peserta Terscreening','Pemeriksaan Final','Rata-rata BMI','Median BMI','Rata-rata Risk Score','Median Risk Score','Risiko Tinggi','Anomali','Distribusi BMI'];
    const values = [[period, unitId ? units.find((unit) => String(unit.id) === unitId)?.name : 'Semua Unit', summary.screened, summary.final_checks, summary.average_bmi, summary.median_bmi, summary.average_risk_score, summary.median_risk_score, summary.high_risk, summary.anomalies, distributionText(summary.bmi_distribution)], ...data.units.map((row) => [period, row.unit_name, row.screened, row.final_checks, row.average_bmi, row.median_bmi, row.average_risk_score, row.median_risk_score, row.high_risk, row.anomalies, distributionText(row.bmi_distribution)])];
    try {
      await exportReport({ format: exportFormat, filename: `ringkasan-gizi-${period}`, title: 'Ringkasan Agregat Pemantauan Gizi', headers, rows: values,
        beforeExport: (format) => api('/api/petugas/exports', { method: 'POST', body: JSON.stringify({ report: 'nutrition_aggregate', format, filters: { granularity, period, unit_id: unitId || null, bmi_category: bmiCategory || null }, row_count: values.length }) }) });
      onToast?.(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Laporan agregat sesuai filter berhasil diekspor.');
    } catch (e) { setError(e.message); }
  };

  return <>
    <Heading eyebrow="OPERASIONAL PEMERIKSAAN" title="Dashboard Operasional"
      description="Progres pemeriksaan, distribusi indikator agregat, dan kasus prioritas untuk Petugas Gizi."
      action={<div className="heading-actions"><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" disabled={!data} onClick={exportAggregate}><Icon name="download" size={17} /> Ekspor</Btn><Btn kind="primary" onClick={() => onNavigate('exam')}><Icon name="plus" size={17} /> Catat pemeriksaan</Btn></div>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="filter-row dashboard-period">
      <label>Periode<select value={granularity} onChange={(e) => { setGranularity(e.target.value); setPeriod(e.target.value === 'year' ? String(new Date().getFullYear()) : currentPeriod()); }}><option value="month">Bulanan</option><option value="year">Tahunan</option></select></label>
      <label>{granularity === 'year' ? 'Tahun' : 'Bulan'}<input type={granularity === 'year' ? 'number' : 'month'} min={granularity === 'year' ? '2000' : undefined} max={granularity === 'year' ? '2100' : undefined} value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
      <label>Unit Kerja<select value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Semua unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <label>Kategori BMI<select value={bmiCategory} onChange={(e) => setBmiCategory(e.target.value)}><option value="">Semua kategori</option>{categoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
    </div>
    <div className="metric-grid">
      <Metric label="Progres Pemeriksaan" value={data ? `${summary.progress || 0}%` : '—'} delta={`${summary.finalized ?? 0} final dari ${summary.participants ?? 0} peserta terjadwal`} icon="clock" />
      <Metric label="Peserta Terscreening" value={summary.screened ?? '—'} delta={`${summary.schedules ?? 0} jadwal · ${summary.drafts ?? 0} draft`} icon="users" color="blue" />
      <Metric label="Kasus Risiko Tinggi" value={summary.high_risk ?? '—'} delta={`Rata-rata risk score ${summary.average_risk_score ?? '—'}`} icon="flag" color="orange" />
      <Metric label="Anomali Ditandai" value={summary.anomalies ?? '—'} delta="Perlu verifikasi petugas" icon="alert" color="purple" />
    </div>
    <div className="dashboard-grid">
      <Panel title="Progres Pemeriksaan" subtitle={periodLabel}>
        <div className="progress-big">
          <div className="donut" style={{ '--progress': `${summary.progress || 0}%` }}><div><strong>{data ? `${summary.progress || 0}%` : '—'}</strong><small>selesai</small></div></div>
          <div className="progress-stats">
            <p><i className="dot green-dot" />Final <b>{summary.finalized ?? '—'}</b></p>
            <p><i className="dot gray-dot" />Belum final <b>{data ? Math.max(0, (summary.participants || 0) - (summary.finalized || 0)) : '—'}</b></p>
            <p><i className="dot orange-dot" />Draft <b>{summary.drafts ?? '—'}</b></p>
            <small>Peserta terjadwal dari unit dan periode yang dipilih.</small>
          </div>
        </div>
        {data && summary.participants === 0 && <p className="empty-state">Belum ada jadwal aktif pada periode ini.</p>}
      </Panel>
      <Panel title="Distribusi Agregat" subtitle="Rata-rata dan median BMI serta risk score pada pemeriksaan final.">
        <div className="aggregate-stats">
          <div><small>RATA-RATA BMI</small><b>{summary.average_bmi ?? '—'}</b></div>
          <div><small>MEDIAN BMI</small><b>{summary.median_bmi ?? '—'}</b></div>
          <div><small>RATA-RATA RISK SCORE</small><b>{summary.average_risk_score ?? '—'}</b></div>
          <div><small>MEDIAN RISK SCORE</small><b>{summary.median_risk_score ?? '—'}</b></div>
        </div>
        <div className="distribution-block"><b>Kategori BMI</b><p>{distributionText(summary.bmi_distribution)}</p></div>
        <div className="distribution-block"><b>Kategori risiko</b><p>{distributionText(summary.risk_distribution)}</p></div>
      </Panel>
    </div>
    <Panel title="Ringkasan per Unit" subtitle="Agregat pemeriksaan final sesuai filter; halaman ini tidak menampilkan data individu.">
      <SimpleTable headers={["UNIT KERJA", "PESERTA", "RATA-RATA BMI", "MEDIAN BMI", "RATA-RATA RISIKO", "RISIKO TINGGI", "ANOMALI", "DISTRIBUSI BMI"]}>
        {(data?.units || []).map((row) => <tr key={row.unit_id}>
          <td><b>{row.unit_name}</b><small className="cell-sub">{row.unit_code}</small></td><td>{row.screened}</td><td>{row.average_bmi ?? '—'}</td><td>{row.median_bmi ?? '—'}</td><td>{row.average_risk_score ?? '—'}</td><td>{row.high_risk}</td><td>{row.anomalies}</td><td>{distributionText(row.bmi_distribution)}</td>
        </tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat ringkasan…</p>}
      {!loading && data?.units?.length === 0 && <p className="empty-state">Belum ada pemeriksaan final pada filter ini. Data agregat akan muncul setelah kalkulasi tersedia.</p>}
    </Panel>
    <Panel title="Antrean Prioritas" subtitle="Urutan berdasarkan risk score, keterlambatan, lalu waktu pembuatan."
      action={<button className="link-btn" onClick={() => onNavigate('followups')}>Buka antrean <Icon name="arrow-right" size={16} /></button>}>
      <SimpleTable headers={["KARYAWAN", "SKOR", "PRIORITAS", "TENGGAT"]}>
        {(data?.priorities || []).map((row) => <tr key={row.id}>
          <td><b>{row.name}</b><small className="cell-sub">{row.unit_name}</small></td><td>{row.risk_score || '—'}</td>
          <td><Pill tone={['urgent','high'].includes(row.priority) ? 'red' : row.priority === 'medium' ? 'amber' : 'blue'}>{row.priority}</Pill></td><td>{dueLabel(row.due_date)}</td>
        </tr>)}
      </SimpleTable>
      {data && data.priorities.length === 0 && <p className="empty-state">Tidak ada kasus aktif pada antrean Anda.</p>}
    </Panel>
  </>;
}
