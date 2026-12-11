import { useCallback, useEffect, useState } from 'react';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { api, jsonBody } from '../../api.js';

const currentPeriod = () => new Date().toISOString().slice(0, 7);
const showDate = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`)) : '—';

export function SchedulesPage({ onToast }) {
  const [period, setPeriod] = useState(currentPeriod);
  const [unitId, setUnitId] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState([]);
  const [units, setUnits] = useState([]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ period: currentPeriod(), unit_id: '', due_date: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ period });
      if (unitId) query.set('unit_id', unitId);
      if (status) query.set('status', status);
      const [scheduleData, unitData] = await Promise.all([
        api(`/api/petugas/schedules?${query}`), api('/api/petugas/units'),
      ]);
      setRows(scheduleData.items || []);
      setUnits((unitData.items || []).filter((unit) => unit.status === 'active'));
      return true;
    } catch (e) { setError(e.message); return false; }
    finally { setLoading(false); }
  }, [period, unitId, status]);

  useEffect(() => { load(); }, [load]);
  const openCreate = () => {
    setForm({ period, unit_id: units[0]?.id ? String(units[0].id) : '', due_date: `${period}-28` });
    setEditing(true);
  };
  const save = async (event) => {
    event.preventDefault();
    try {
      await api('/api/petugas/schedules', { method: 'POST', body: jsonBody({ ...form, unit_id: Number(form.unit_id) }) });
      setEditing(false); const refreshed = await load();
      onToast(refreshed ? 'Jadwal pemeriksaan berhasil dibuat.' : 'Jadwal tersimpan, tetapi daftar gagal dimuat ulang.');
    } catch (e) { setError(e.message); }
  };
  const updateStatus = async (row, nextStatus) => {
    try {
      await api(`/api/petugas/schedules/${row.id}`, { method: 'PATCH', body: jsonBody({ status: nextStatus }) });
      const refreshed = await load(); onToast(refreshed ? 'Status jadwal diperbarui.' : 'Status tersimpan, tetapi daftar gagal dimuat ulang.');
    } catch (e) { setError(e.message); }
  };
  const remove = async (row) => {
    if (!window.confirm(`Hapus permanen jadwal ${row.unit_name} periode ${String(row.period).slice(0, 7)}? Jadwal yang memiliki pemeriksaan akan ditolak agar histori tetap utuh.`)) return;
    try {
      await api(`/api/petugas/schedules/${row.id}`, { method: 'DELETE' });
      const refreshed = await load(); onToast(refreshed ? 'Jadwal dihapus permanen.' : 'Jadwal terhapus, tetapi daftar gagal dimuat ulang.');
    } catch (e) { setError(e.message); }
  };

  const participants = rows.reduce((sum, row) => sum + Number(row.participants || 0), 0);
  const finalized = rows.reduce((sum, row) => sum + Number(row.finalized || 0), 0);
  const reminders = rows.reduce((sum, row) => sum + Number(row.reminders || 0), 0);
  return <>
    <Heading eyebrow="PENJADWALAN PEMERIKSAAN" title="Jadwal Pemeriksaan"
      description="Kelola jadwal berdasarkan unit dan periode. Pengingat masuk ke antrean notifikasi setelah jadwal dibuat."
      action={<Btn kind="primary" onClick={openCreate}><Icon name="plus" size={17} /> Buat Jadwal</Btn>} />

    <div className="filter-row">
      <label>Periode<input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
      <label>Unit Kerja<select value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Semua unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option><option value="scheduled">Terjadwal</option><option value="open">Berjalan</option><option value="completed">Selesai</option><option value="cancelled">Dibatalkan</option></select></label>
      <div className="filter-note"><Icon name="clock" size={16} /> Pengingat dibuat sebagai notifikasi terjadwal</div>
    </div>
    <div className="metric-grid compact-metrics">
      <Metric label="Unit Terjadwal" value={rows.length} delta="Sesuai filter saat ini" icon="schedules" />
      <Metric label="Pemeriksaan Final" value={finalized} delta={`Dari ${participants} peserta aktif`} icon="check" color="blue" />
      <Metric label="Belum Diperiksa" value={Math.max(0, participants - finalized)} delta="Peserta dalam jadwal" icon="clock" color="orange" />
      <Metric label="Pengingat di Antrean" value={reminders} delta="Menunggu pemrosesan notifikasi" icon="mail" color="purple" />
    </div>
    <Panel title="Jadwal per Unit Kerja" subtitle={`Periode ${period ? new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date(`${period}-01T00:00:00`)) : '—'}`}>
      {error && <div className="alert" role="alert">{error}</div>}
      <SimpleTable headers={["UNIT KERJA", "TENGGAT", "PROGRES", "PENGINGAT", "STATUS", "AKSI"]}>
        {rows.map((row) => {
          const percent = row.participants ? Math.round(row.finalized * 100 / row.participants) : 0;
          const statusLabel = { scheduled: 'Terjadwal', open: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan' }[row.status] || row.status;
          return <tr key={row.id}>
            <td><b>{row.unit_name}</b><small className="cell-sub">{row.unit_code} · {String(row.period).slice(0, 7)}</small></td>
            <td>{showDate(row.due_date)}</td>
            <td><span className="mini-progress"><i style={{ width: `${percent}%` }} /></span>{percent}%<small className="cell-sub">{row.finalized}/{row.participants} final</small></td>
            <td><Pill tone={row.reminders ? 'green' : 'muted'}>{row.reminders} antrean</Pill></td>
            <td><Pill tone={row.status === 'completed' ? 'green' : row.status === 'cancelled' ? 'muted' : 'blue'}>{statusLabel}</Pill></td>
            <td><div className="toolbar">
              <select aria-label={`Ubah status jadwal ${row.unit_name}`} value={row.status} onChange={(e) => updateStatus(row, e.target.value)}>
                <option value="scheduled">Terjadwal</option><option value="open">Berjalan</option><option value="completed">Selesai</option><option value="cancelled">Dibatalkan</option>
              </select>
              {row.status !== 'cancelled' && <button className="more-btn" title="Hapus permanen jadwal tanpa pemeriksaan" aria-label="Hapus permanen jadwal tanpa pemeriksaan" onClick={() => remove(row)}><Icon name="trash" size={17} /></button>}
            </div></td>
          </tr>;
        })}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat jadwal…</p>}
      {!loading && !error && rows.length === 0 && <p className="empty-state">Belum ada jadwal pada periode dan filter ini. Buat jadwal untuk memulai.</p>}
    </Panel>

    {editing && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(false); }}>
      <form className="crud-modal" onSubmit={save}>
        <h2>Buat Jadwal Pemeriksaan</h2>
        <p>Pengingat H-7, H-1, dan H+1 dimasukkan ke antrean notifikasi aplikasi.</p>
        <label>Periode<input required type="month" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value, due_date: `${e.target.value}-28` })} /></label>
        <label>Unit Kerja<select required value={form.unit_id} onChange={(e) => setForm({ ...form, unit_id: e.target.value })}><option value="" disabled>Pilih unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        <label>Tanggal Tenggat<input required type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></label>
        <div className="modal-actions"><button type="button" className="btn outline" onClick={() => setEditing(false)}>Batal</button><button className="btn primary" disabled={!units.length}>Simpan Jadwal</button></div>
      </form>
    </div>}
  </>;
}
