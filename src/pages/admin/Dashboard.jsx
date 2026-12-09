import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonBody } from '../../api.js';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { exportReport } from '../../utils/exportReport.js';

const numberText = (value, digits = 1) => value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(Number(value));
const percentage = (part, whole) => Number(whole) ? `${numberText((Number(part || 0) / Number(whole)) * 100)}%` : '—';

export function AdminDashboard({ onNavigate, onToast }) {
  const today = new Date();
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const [period, setPeriod] = useState(currentMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportFormat, setExportFormat] = useState('csv');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api(`/api/admin/dashboard?period=${encodeURIComponent(period)}`)); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [period]);
  useEffect(() => { load(); }, [load]);

  const options = useMemo(() => {
    const year = today.getFullYear();
    return [{ value: String(year), label: `Tahun ${year}` }, ...Array.from({ length: 12 }, (_, month) => {
      const value = `${year}-${String(month + 1).padStart(2, '0')}`;
      return { value, label: new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date(year, month, 1)) };
    })];
  }, []);

  const summary = data?.summary || {};
  const exportData = async () => {
    if (!data) return;
    const headers = ['Unit Kerja', 'Karyawan Terjadwal', 'Pemeriksaan Final', 'Cakupan', 'Rata-rata BMI', 'Risiko Tinggi'];
    const rows = (data.units || []).map((unit) => [unit.unit_name, unit.participants, unit.suppressed ? '<5' : unit.screened, unit.suppressed ? '—' : percentage(unit.screened, unit.participants), unit.suppressed ? '—' : unit.average_bmi, unit.suppressed ? '—' : unit.high_risk]);
    try {
      await exportReport({ format: exportFormat, filename: `ringkasan-gizi-${period}`, title: 'Dashboard Agregat Gizi', headers, rows,
        beforeExport: (format) => api('/api/master/exports', { method: 'POST', body: jsonBody({ report: 'dashboard_aggregate', format, filters: { period }, row_count: rows.length }) }) });
      onToast(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Ekspor agregat berhasil dan sudah dicatat di audit.');
    } catch (e) { setError(e.message); }
  };

  const distribution = Object.entries(summary.bmi_distribution || {});
  const distributionTotal = distribution.reduce((total, [, count]) => total + Number(count || 0), 0);
  return <>
    <Heading eyebrow="RINGKASAN ORGANISASI" title="Dashboard Agregat" description="Ringkasan organisasi tanpa data kesehatan individu." action={<div className="heading-actions"><select aria-label="Pilih periode" value={period} onChange={(event) => setPeriod(event.target.value)}>{options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" onClick={exportData} disabled={!data}><Icon name="download" size={17} /> Ekspor</Btn></div>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="metric-grid">
      <Metric label="Karyawan Terjadwal" value={numberText(summary.participants, 0)} delta={`${numberText(summary.schedules, 0)} jadwal pada periode`} icon="users" />
      <Metric label="Pemeriksaan Final" value={numberText(summary.screened, 0)} delta={`${percentage(summary.screened, summary.participants)} dari peserta terjadwal`} icon="check" color="blue" />
      <Metric label="Rata-rata BMI" value={numberText(summary.average_bmi)} delta="Agregat pemeriksaan final" icon="heart" color="purple" />
      <Metric label="Risiko Tinggi" value={numberText(summary.high_risk, 0)} delta="Berdasarkan hasil yang tersimpan" icon="flag" color="orange" />
    </div>
    <div className="dashboard-grid">
      <Panel title="Distribusi Kategori BMI" subtitle="Hasil final pada periode terpilih">
        {distribution.length ? <div className="aggregate-distribution">{distribution.map(([label, count]) => <div className="aggregate-distribution-row" key={label}><span>{label}</span><div><i style={{ width: `${distributionTotal ? (Number(count) * 100 / distributionTotal) : 0}%` }} /></div><b>{count}</b></div>)}</div> : <p className="empty-state">Belum ada hasil BMI final untuk periode ini.</p>}
      </Panel>
      <Panel title="Rekap Unit Kerja" subtitle="Ringkasan agregat; kelompok kecil disamarkan" action={<button className="link-btn" onClick={() => onNavigate('master')}>Lihat data master <Icon name="arrow-right" size={16} /></button>}>
        <SimpleTable headers={['UNIT KERJA', 'PESERTA', 'TERPERIKSA', 'CAKUPAN', 'RATA-RATA BMI', 'RISIKO TINGGI']}>
          {(data?.units || []).map((unit) => <tr key={unit.unit_id}><td>{unit.unit_name}</td><td>{numberText(unit.participants, 0)}</td><td>{unit.suppressed ? <Pill tone="muted">&lt;5</Pill> : numberText(unit.screened, 0)}</td><td>{unit.suppressed ? '—' : percentage(unit.screened, unit.participants)}</td><td>{unit.suppressed ? '—' : numberText(unit.average_bmi)}</td><td>{unit.suppressed ? '—' : numberText(unit.high_risk, 0)}</td></tr>)}
        </SimpleTable>
        {loading && <p className="empty-state">Memuat ringkasan…</p>}
        {!loading && !error && (data?.units || []).length === 0 && <p className="empty-state">Belum ada unit kerja aktif.</p>}
        <div className="privacy-note"><Icon name="info" size={16} /> Data klinis unit dengan kurang dari lima pemeriksaan disamarkan.</div>
      </Panel>
    </div>
  </>;
}
