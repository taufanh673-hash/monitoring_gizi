import { useCallback, useEffect, useMemo, useState } from 'react';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { api, jsonBody } from '../../api.js';
import { exportReport } from '../../utils/exportReport.js';

const statusLabel = { open: 'Terbuka', assigned: 'Ditugaskan', in_progress: 'Ditangani', completed: 'Resolved', cancelled: 'Dibatalkan' };
const priorityLabel = { urgent: 'Mendesak', high: 'Tinggi', medium: 'Sedang', low: 'Rendah' };
const formatDate = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`)) : '—';

export function FollowupsPage({ onToast }) {
  const [rows, setRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [units, setUnits] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [events, setEvents] = useState([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exportFormat, setExportFormat] = useState('csv');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams();
      if (statusFilter) query.set('status', statusFilter);
      if (unitFilter) query.set('unit_id', unitFilter);
      const [result, unitResult] = await Promise.all([api(`/api/petugas/follow-ups?${query}`), api('/api/petugas/units')]);
      setRows(result.items || []);
      setUnits((unitResult.items || []).filter((unit) => unit.status === 'active'));
      if (selectedId && !(result.items || []).some((row) => row.id === selectedId)) setSelectedId(null);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [statusFilter, unitFilter, selectedId]);

  useEffect(() => { load(); }, [load]);
  const visibleRows = useMemo(() => rows.filter((row) => !priorityFilter || row.priority === priorityFilter), [rows, priorityFilter]);
  const selected = rows.find((row) => row.id === selectedId);
  useEffect(() => {
    if (!selected) { setEvents([]); setNote(''); return; }
    setNote(selected.action_note || '');
    api(`/api/petugas/follow-ups/${selected.id}/events`).then((result) => setEvents(result.items || [])).catch(() => setEvents([]));
  }, [selected?.id]);

  const save = async (status) => {
    if (!selected) return;
    try {
      await api(`/api/petugas/follow-ups/${selected.id}`, { method: 'PATCH', body: jsonBody({ status, action_note: note }) });
      onToast(`Kasus diperbarui menjadi ${statusLabel[status]}.`); await load();
      const result = await api(`/api/petugas/follow-ups/${selected.id}/events`).catch(() => ({ items: [] }));
      setEvents(result.items || []);
    } catch (e) { setError(e.message); }
  };
  const exportRows = async () => {
    const headers = ['ID', 'Karyawan', 'Unit', 'Prioritas', 'Skor Risiko', 'Tenggat', 'Status', 'Catatan'];
    const data = visibleRows.map((row) => [row.id, row.employee_name, row.unit_name, priorityLabel[row.priority], row.risk_score, row.due_date, statusLabel[row.status], row.action_note]);
    try {
      await exportReport({ format: exportFormat, filename: 'antrean-tindak-lanjut', title: 'Antrean Tindak Lanjut', headers, rows: data,
        beforeExport: (format) => api('/api/petugas/exports', { method: 'POST', body: jsonBody({ report: 'follow_up_queue', format, filters: { status: statusFilter, unit_id: unitFilter, priority: priorityFilter }, row_count: data.length }) }) });
      onToast?.(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Antrean berhasil diekspor.');
    } catch (e) { setError(e.message); }
  };

  const openCount = rows.filter((row) => ['open','assigned'].includes(row.status)).length;
  const overdueCount = rows.filter((row) => ['open','assigned','in_progress'].includes(row.status) && new Date(`${String(row.due_date).slice(0,10)}T00:00:00`) < new Date(new Date().toDateString())).length;
  const activeCount = rows.filter((row) => row.status === 'in_progress').length;
  const completedCount = rows.filter((row) => row.status === 'completed').length;
  return <>
    <Heading eyebrow="PRIORITAS PENDAMPINGAN" title="Antrean Tindak Lanjut"
      description="Kasus yang ditugaskan kepada akun Anda, diurutkan berdasarkan prioritas dan tenggat."
      action={<div className="heading-actions"><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" onClick={exportRows}><Icon name="download" size={17} /> Ekspor antrean</Btn></div>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="metric-grid compact-metrics">
      <Metric label="Kasus Terbuka" value={openCount} delta="Terbuka atau ditugaskan" icon="flag" color="orange" />
      <Metric label="Tenggat Terlewati" value={overdueCount} delta="Kasus dalam antrean Anda" icon="clock" color="red" />
      <Metric label="Sedang Ditangani" value={activeCount} delta="Dalam proses" icon="activity" color="blue" />
      <Metric label="Selesai" value={completedCount} delta="Catatan tindakan tersimpan" icon="check" color="green" />
    </div>
    <div className="filter-row">
      <label>Prioritas<select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="">Semua prioritas</option><option value="urgent">Mendesak</option><option value="high">Tinggi</option><option value="medium">Sedang</option><option value="low">Rendah</option></select></label>
      <label>Status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">Semua status</option><option value="open">Terbuka</option><option value="assigned">Ditugaskan</option><option value="in_progress">Ditangani</option><option value="completed">Resolved</option><option value="cancelled">Dibatalkan</option></select></label>
      <label>Unit Kerja<select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}><option value="">Semua unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <div className="filter-note">Antrean dan catatan dimuat dari database</div>
    </div>
    <Panel title="Kasus Tindak Lanjut" subtitle="Pilih kasus untuk melihat riwayat dan mencatat tindakan.">
      <SimpleTable headers={["PRIORITAS", "KARYAWAN", "SKOR RISIKO", "TENGGAT", "STATUS", "TINJAU"]}>
        {visibleRows.map((row, index) => <tr key={row.id}>
          <td><span className={`priority-num ${['urgent','high'].includes(row.priority) ? 'high' : ''}`}>{index + 1}</span></td>
          <td><b>{row.employee_name}</b><small className="cell-sub">{row.employee_no} · {row.unit_name}</small></td>
          <td><b>{Number(row.risk_score) ? Number(row.risk_score).toFixed(1) : '—'}</b></td>
          <td>{formatDate(row.due_date)}</td>
          <td><Pill tone={row.status === 'completed' ? 'green' : row.status === 'cancelled' ? 'muted' : ['urgent','high'].includes(row.priority) ? 'red' : 'blue'}>{statusLabel[row.status] || row.status}</Pill></td>
          <td><Btn kind="small-outline" onClick={() => setSelectedId(row.id)}>Tinjau</Btn></td>
        </tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat antrean…</p>}
      {!loading && visibleRows.length === 0 && <p className="empty-state">Tidak ada kasus yang sesuai filter. Kasus akan muncul setelah aturan pemeriksaan menghasilkan tindak lanjut.</p>}
    </Panel>
    {selected && <Panel title={`Detail Tindakan · ${selected.employee_name}`} subtitle={`${selected.employee_no} · ${selected.unit_name}`}>
      <div className="follow-detail">
        <div>
          <span className="eyebrow">KASUS {selected.id}</span>
          <h3>{priorityLabel[selected.priority] || selected.priority} · {Number(selected.risk_score) ? `Skor risiko ${Number(selected.risk_score).toFixed(1)}` : 'Skor risiko belum tersedia'}</h3>
          <p>Tenggat tindak lanjut: {formatDate(selected.due_date)}. Catat tindakan secara non-diagnostik dan simpan perubahan status untuk rekam jejak.</p>
          <div className="detail-tags"><Pill tone={['urgent','high'].includes(selected.priority) ? 'red' : 'amber'}>{priorityLabel[selected.priority]}</Pill><Pill tone="muted">{statusLabel[selected.status]}</Pill><Pill tone={selected.anomaly_status === 'flagged' || Number(selected.anomaly_value) > 0 ? 'red' : 'muted'}>{selected.anomaly_status === 'flagged' || Number(selected.anomaly_value) > 0 ? 'Anomali perlu verifikasi' : 'Tidak ada tanda anomali'}</Pill></div>
          {selected.risk_breakdown && Object.keys(selected.risk_breakdown).length > 0 && <div className="score-breakdown"><b>Rincian kontribusi risk score</b><pre>{JSON.stringify(selected.risk_breakdown, null, 2)}</pre></div>}
          {events.length > 0 && <div className="follow-events"><b>Riwayat perubahan</b>{events.map((event) => <p key={event.id}><strong>{statusLabel[event.new_status] || event.new_status}</strong> · {event.actor_name} · {new Date(event.occurred_at).toLocaleString('id-ID')}{event.note && <small className="cell-sub">{event.note}</small>}</p>)}</div>}
        </div>
        <div className="action-form">
          <label>Catatan tindakan<textarea rows="4" maxLength="4000" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Edukasi, komunikasi, atau rujukan non-diagnostik…" /></label>
          <label>Status<select value={selected.status} onChange={(e) => save(e.target.value)}><option value="open">Terbuka</option><option value="assigned">Ditugaskan</option><option value="in_progress">Ditangani</option><option value="completed">Resolved</option><option value="cancelled">Dibatalkan</option></select></label>
          <Btn kind="primary" onClick={() => save(selected.status)}><Icon name="check" size={17} /> Simpan Catatan</Btn>
        </div>
      </div>
    </Panel>}
  </>;
}
