import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonBody } from '../../api.js';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';

const roleNames = { admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' };
const statusNames = { active: 'Aktif', inactive: 'Nonaktif', locked: 'Terkunci' };

export function UsersPage({ onToast }) {
  const [rows, setRows] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [editing, setEditing] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', employee_id: '', role: 'karyawan', status: 'active' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [users, employeeList] = await Promise.all([
        api('/api/master/users'),
        api('/api/master/employees'),
      ]);
      setRows(users.items || []); setEmployees(employeeList.items || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => rows.filter((user) => {
    const matchQuery = `${user.employee_name || ''} ${user.email || ''}`.toLowerCase().includes(query.toLowerCase());
    const matchRole = !role || user.roles?.includes(role);
    return matchQuery && matchRole;
  }), [rows, query, role]);

  const openForm = (user = null) => {
    setError(''); setEditing(user); setModalOpen(true);
    setForm(user
      ? { email: user.email || '', password: '', employee_id: user.employee_id ? String(user.employee_id) : '', role: user.roles?.[0] || 'karyawan', status: user.status || 'active' }
      : { email: '', password: '', employee_id: '', role: 'karyawan', status: 'active' });
  };

  const save = async (event) => {
    event.preventDefault(); setSaving(true); setError('');
    try {
      if (editing) {
        const payload = { email: form.email, employee_id: form.employee_id || null, role: form.role, status: form.status };
        if (form.password) payload.password = form.password;
        await api(`/api/master/users/${editing.id}`, { method: 'PATCH', body: jsonBody(payload) });
      } else {
        await api('/api/master/users', { method: 'POST', body: jsonBody({ email: form.email, password: form.password, employee_id: form.employee_id || null, role: form.role }) });
      }
      setModalOpen(false); setEditing(null); onToast(editing ? 'Akun berhasil diperbarui.' : 'Akun berhasil dibuat.'); await load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const toggleStatus = async (user) => {
    setError('');
    try {
      if (user.status === 'active') await api(`/api/master/users/${user.id}`, { method: 'DELETE' });
      else await api(`/api/master/users/${user.id}`, { method: 'PATCH', body: jsonBody({ status: 'active' }) });
      onToast(user.status === 'active' ? 'Akun dinonaktifkan.' : 'Akun diaktifkan kembali.'); await load();
    } catch (e) { setError(e.message); }
  };

  const activeCount = rows.filter((user) => user.status === 'active').length;
  return <>
    <Heading eyebrow="AKSES & KEAMANAN" title="Manajemen Pengguna" description="Kelola akun dan peran akses dari database." action={<Btn kind="primary" onClick={() => openForm()}><Icon name="plus" size={17} /> Tambah Pengguna</Btn>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="metric-grid compact-metrics">
      <Metric label="Total Akun" value={rows.length} delta="Akun dalam database" icon="users" />
      <Metric label="Admin" value={rows.filter((user) => user.roles?.includes('admin')).length} delta="Hak kelola sistem" icon="users" color="blue" />
      <Metric label="Petugas Gizi" value={rows.filter((user) => user.roles?.includes('petugas_gizi')).length} delta="Hak pemeriksaan" icon="activity" color="purple" />
      <Metric label="Akun Aktif" value={activeCount} delta="Dapat masuk ke aplikasi" icon="check" color="green" />
    </div>
    <Panel title="Daftar Pengguna" subtitle="Perubahan akun langsung disimpan melalui API." action={<div className="toolbar"><span className="search-box"><Icon name="search" /><input className="search" placeholder="Cari nama atau email..." value={query} onChange={(event) => setQuery(event.target.value)} /></span><select value={role} onChange={(event) => setRole(event.target.value)}><option value="">Semua peran</option>{Object.entries(roleNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></div>}>
      <SimpleTable headers={['PENGGUNA', 'AKUN', 'PERAN', 'STATUS', 'AKSI']}>
        {filtered.map((user) => <tr key={user.id}>
          <td><div className="person"><span className="avatar">{(user.employee_name || user.email || '?').slice(0, 1).toUpperCase()}</span><span><b>{user.employee_name || user.email}</b><small className="cell-sub">{user.employee_id ? `ID karyawan ${user.employee_id}` : 'Belum ditautkan ke karyawan'}</small></span></div></td>
          <td>{user.email}</td>
          <td>{(user.roles || []).map((item) => <Pill key={item} tone={item === 'admin' ? 'blue' : item === 'petugas_gizi' ? 'purple' : 'muted'}>{roleNames[item] || item}</Pill>)}</td>
          <td><Pill tone={user.status === 'active' ? 'green' : user.status === 'locked' ? 'red' : 'muted'}>{statusNames[user.status] || user.status}</Pill></td>
          <td><button type="button" className="more-btn" aria-label={`Edit ${user.email}`} title="Edit akun" onClick={() => openForm(user)}><Icon name="pencil" size={17} /></button><button type="button" className="more-btn" aria-label={user.status === 'active' ? `Nonaktifkan ${user.email}` : `Aktifkan ${user.email}`} title={user.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'} onClick={() => toggleStatus(user)}><Icon name={user.status === 'active' ? 'user-minus' : 'check'} size={17} /></button></td>
        </tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat akun…</p>}
      {!loading && filtered.length === 0 && <p className="empty-state">Tidak ada akun yang cocok dengan pencarian.</p>}
      <div className="table-foot">Menampilkan {filtered.length} dari {rows.length} akun</div>
    </Panel>
    <div className="role-cards">{[['Admin', 'Administrator sistem', 'Kelola akun dan data organisasi.', 'blue'], ['Petugas Gizi', 'Petugas pemeriksaan', 'Kelola jadwal, pemeriksaan, dan tindak lanjut.', 'purple'], ['Karyawan', 'Peserta pemeriksaan', 'Akses data dan riwayat pribadi.', 'green']].map(([title, subtitle, detail, tone]) => <Panel key={title} title={title} subtitle={subtitle}><p>{detail}</p><Pill tone={tone}>Hak akses peran</Pill></Panel>)}</div>
    {modalOpen && <div className="modal-backdrop" onClick={() => setModalOpen(false)}><form className="crud-modal" onSubmit={save} onClick={(event) => event.stopPropagation()}>
      <h2>{editing ? 'Edit Akun' : 'Tambah Pengguna'}</h2>
      <label>Email<input type="email" autoComplete="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
      <label>{editing ? 'Kata sandi baru (opsional)' : 'Kata sandi'}<input type="password" autoComplete="new-password" minLength={12} required={!editing} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Minimal 12 karakter" /></label>
      <label>Tautkan karyawan<select value={form.employee_id} onChange={(event) => setForm({ ...form, employee_id: event.target.value })}><option value="">Tidak ditautkan</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employee_no}</option>)}</select></label>
      <label>Peran<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>{Object.entries(roleNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      {editing && <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{Object.entries(statusNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>}
      <div className="modal-actions"><button type="button" className="btn outline" onClick={() => setModalOpen(false)}>Batal</button><button className="btn primary" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button></div>
    </form></div>}
  </>;
}
