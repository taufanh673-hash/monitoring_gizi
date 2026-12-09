import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonBody } from '../../api.js';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { exportReport } from '../../utils/exportReport.js';

const PAGE_SIZE = 8;
const initialEmployee = () => ({ employee_no: '', name: '', sex: '', birth_date: '', unit_id: '', job_title_id: '', status: 'active' });
const initialUnit = () => ({ code: '', name: '', parent_id: '', status: 'active' });
const statusText = { active: 'Aktif', inactive: 'Nonaktif' };
const csvHeaders = {
  employees: ['id', 'employee_no', 'name', 'sex', 'birth_date', 'unit_id', 'job_title_id', 'join_date', 'status', 'created_at', 'updated_at', 'deleted_at'],
  units: ['code', 'name', 'parent_code'],
};
const normalizeText = (value) => String(value ?? '').trim().toLowerCase();
function normalizeCsvDate(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let year; let month; let day;
  let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [, year, month, day] = match;
  else {
    match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (match) [, day, month, year] = match; // format lokal: DD/MM/YYYY
    else if (/^\d+(\.\d+)?$/.test(raw)) {
      const serial = Number(raw);
      if (serial < 1 || serial > 2958465) return null;
      const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
      year = String(date.getUTCFullYear()); month = String(date.getUTCMonth() + 1); day = String(date.getUTCDate());
    } else return null;
  }
  const y = Number(year); const m = Number(month); const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(cell.trim()); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  if (quoted) throw new Error('CSV memiliki tanda kutip yang tidak berpasangan.');
  if (rows.length < 2) throw new Error('CSV harus berisi header dan minimal satu baris data.');
  const headers = rows.shift().map((header) => header.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw new Error('Nama kolom CSV tidak boleh berulang.');
  return rows.map((values, index) => {
    if (values.length !== headers.length) throw new Error(`Jumlah kolom pada baris ${index + 2} tidak sesuai header.`);
    return Object.fromEntries(headers.map((header, column) => [header, values[column]]));
  });
}
function downloadCsvTemplate(kind) {
  const headers = csvHeaders[kind];
  const blob = new Blob([`\uFEFF${headers.join(',')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob);
  link.download = `template-${kind}.csv`; link.click(); URL.revokeObjectURL(link.href);
}
const ageOf = (value) => {
  if (!value) return '—';
  const birth = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return '—';
  const now = new Date();
  return now.getFullYear() - birth.getFullYear() - (now < new Date(now.getFullYear(), birth.getMonth(), birth.getDate()) ? 1 : 0);
};

export function MasterPage({ onToast }) {
  const [tab, setTab] = useState('employees');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [employees, setEmployees] = useState([]);
  const [units, setUnits] = useState([]);
  const [jobTitles, setJobTitles] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(initialEmployee());
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [exportFormat, setExportFormat] = useState('csv');
  const [entryMode, setEntryMode] = useState('manual');
  const [csvFile, setCsvFile] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [employeeData, unitData, titleData] = await Promise.all([
        api('/api/master/employees'), api('/api/master/units'), api('/api/master/job-titles'),
      ]);
      setEmployees(employeeData.items || []); setUnits(unitData.items || []); setJobTitles(titleData.items || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    const source = tab === 'employees' ? employees : units;
    return source.filter((row) => {
      const haystack = tab === 'employees'
        ? `${row.employee_no} ${row.name} ${row.unit_name || ''} ${row.job_title_name || ''}`
        : `${row.code} ${row.name} ${row.parent_name || ''}`;
      return normalizeText(haystack).includes(normalizeText(query)) && (!statusFilter || row.status === statusFilter);
    });
  }, [tab, employees, units, query, statusFilter]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeEmployees = employees.filter((employee) => employee.status === 'active').length;
  const activeUnits = units.filter((unit) => unit.status === 'active').length;

  const selectTab = (next) => { setTab(next); setPage(1); setQuery(''); setStatusFilter(''); };
  const openForm = (row = null) => {
    setError(''); setCsvFile(null); setEntryMode('manual'); setEditing(row ? { id: row.id, kind: 'edit' } : { kind: 'new' });
    if (!row) setForm(tab === 'employees' ? initialEmployee() : initialUnit());
    else if (tab === 'employees') setForm({ employee_no: row.employee_no || '', name: row.name || '', sex: row.sex || '', birth_date: row.birth_date ? String(row.birth_date).slice(0, 10) : '', unit_id: String(row.unit_id || ''), job_title_id: String(row.job_title_id || ''), status: row.status || 'active' });
    else setForm({ code: row.code || '', name: row.name || '', parent_id: row.parent_id ? String(row.parent_id) : '', status: row.status || 'active' });
  };

  const importCsv = async (event) => {
    event.preventDefault();
    if (!csvFile) { setError('Pilih file CSV terlebih dahulu.'); return; }
    setSaving(true); setError(''); let importedCount = 0;
    try {
      const parsed = parseCsv(await csvFile.text());
      const requiredHeaders = tab === 'employees'
        ? ['employee_no', 'name', 'sex', 'birth_date']
        : csvHeaders[tab];
      const missing = requiredHeaders.filter((header) => !Object.hasOwn(parsed[0], header));
      if (missing.length) throw new Error(`Header CSV belum lengkap. Kolom wajib: ${requiredHeaders.join(', ')}. Tidak ditemukan: ${missing.join(', ')}.`);
      if (tab === 'employees' && !Object.hasOwn(parsed[0], 'unit_id') && !Object.hasOwn(parsed[0], 'unit_code')) throw new Error('CSV karyawan harus menyertakan unit_id atau unit_code. Unduh template terbaru atau tambahkan salah satu kolom itu.');
      const seen = new Set(); const duplicateRows = [];
      const prepared = parsed.map((row, index) => {
        const line = index + 2;
        if (tab === 'employees') {
          const employeeNo = String(row.employee_no ?? '').trim(); const name = String(row.name ?? '').trim();
          const unitId = String(row.unit_id ?? '').trim() ? Number(row.unit_id) : null;
          const unitCode = normalizeText(row.unit_code);
          const unit = units.find((item) => (unitId ? Number(item.id) === unitId : normalizeText(item.code) === unitCode) && item.status === 'active');
          const jobTitleId = String(row.job_title_id ?? '').trim() ? Number(row.job_title_id) : null;
          const jobCode = normalizeText(row.job_code);
          const title = jobTitleId
            ? jobTitles.find((item) => Number(item.id) === jobTitleId && item.status === 'active')
            : jobCode ? jobTitles.find((item) => normalizeText(item.code) === jobCode && item.status === 'active') : null;
          const sex = String(row.sex ?? '').trim().toUpperCase();
          if (!employeeNo || !name) throw new Error(`Baris ${line}: employee_no dan name wajib diisi.`);
          if (!unit) throw new Error(`Baris ${line}: unit_id atau unit_code tidak ditemukan atau unitnya nonaktif.`);
          if ((unitId && !Number.isSafeInteger(unitId))) throw new Error(`Baris ${line}: unit_id harus berupa angka bulat.`);
          if ((String(row.job_title_id ?? '').trim() && (!Number.isSafeInteger(jobTitleId) || !title)) || (jobCode && !title)) throw new Error(`Baris ${line}: job_title_id atau job_code tidak ditemukan atau jabatannya nonaktif.`);
          if (sex && !['M', 'F', 'MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'].includes(sex)) throw new Error(`Baris ${line}: sex harus M, F, male, female, other, undisclosed, atau kosong.`);
          const rawBirthDate = String(row.birth_date ?? '').trim();
          const birthDate = normalizeCsvDate(rawBirthDate);
          if (birthDate === null) throw new Error(`Baris ${line}: birth_date “${rawBirthDate}” tidak valid. Gunakan YYYY-MM-DD atau DD/MM/YYYY.`);
          const rawJoinDate = String(row.join_date ?? '').trim();
          const joinDate = normalizeCsvDate(rawJoinDate);
          if (joinDate === null) throw new Error(`Baris ${line}: join_date “${rawJoinDate}” tidak valid. Gunakan YYYY-MM-DD atau DD/MM/YYYY.`);
          const status = String(row.status ?? '').trim().toLowerCase() || 'active';
          if (!['active', 'inactive'].includes(status)) throw new Error(`Baris ${line}: status harus active atau inactive.`);
          const key = normalizeText(employeeNo);
          if (seen.has(key) || employees.some((item) => normalizeText(item.employee_no) === key)) {
            duplicateRows.push({ line, value: employeeNo });
            return null;
          }
          seen.add(key);
          return { employee_no: employeeNo, name, sex: ['M', 'MALE'].includes(sex) ? 'male' : ['F', 'FEMALE'].includes(sex) ? 'female' : ['OTHER'].includes(sex) ? 'other' : ['UNDISCLOSED'].includes(sex) ? 'undisclosed' : null, birth_date: birthDate || null, unit_id: Number(unit.id), job_title_id: title ? Number(title.id) : null, join_date: joinDate || null, status };
        }
        const code = String(row.code ?? '').trim().toUpperCase(); const name = String(row.name ?? '').trim();
        const key = normalizeText(code);
        if (!code || !name) throw new Error(`Baris ${line}: code dan name wajib diisi.`);
        if (seen.has(key) || units.some((item) => normalizeText(item.code) === key)) throw new Error(`Baris ${line}: kode unit ${code} sudah ada/berulang.`);
        seen.add(key);
        const parentCode = normalizeText(row.parent_code);
        const parent = parentCode ? units.find((item) => normalizeText(item.code) === parentCode && item.status === 'active') : null;
        if (parentCode && !parent) throw new Error(`Baris ${line}: parent_code ${row.parent_code} tidak ditemukan pada unit aktif.`);
        return { code, name, parent_id: parent ? Number(parent.id) : null };
      });
      const endpoint = tab === 'employees' ? '/api/master/employees' : '/api/master/units';
      let skippedDuplicates = duplicateRows.length;
      const rowsToImport = prepared.filter(Boolean);
      for (let index = 0; index < rowsToImport.length; index += 1) {
        try {
          await api(endpoint, { method: 'POST', body: jsonBody(rowsToImport[index]) });
          importedCount += 1;
        } catch (e) {
          if (tab === 'employees' && e.message?.toLowerCase().includes('nomor karyawan sudah digunakan')) {
            skippedDuplicates += 1;
            continue;
          }
          throw new Error(`Gagal pada baris CSV ${index + 2}. ${importedCount} data sebelumnya sudah tersimpan. ${e.message}`);
        }
      }
      setEditing(null);
      const label = tab === 'employees' ? 'karyawan' : 'unit';
      onToast(skippedDuplicates
        ? `${importedCount} ${label} baru ditambahkan; ${skippedDuplicates} baris duplikat dilewati tanpa mengubah data lama.`
        : `${importedCount} ${label} berhasil diimpor dari CSV.`);
      await load();
    } catch (e) {
      if (importedCount) await load();
      setError(e.message);
    }
    finally { setSaving(false); }
  };

  const save = async (event) => {
    event.preventDefault(); setSaving(true); setError('');
    const payload = tab === 'employees'
      ? { ...form, unit_id: Number(form.unit_id), job_title_id: form.job_title_id ? Number(form.job_title_id) : null, birth_date: form.birth_date || null, sex: form.sex || null }
      : { ...form, parent_id: form.parent_id ? Number(form.parent_id) : null };
    const endpoint = tab === 'employees' ? '/api/master/employees' : '/api/master/units';
    try {
      await api(editing.kind === 'edit' ? `${endpoint}/${editing.id}` : endpoint, { method: editing.kind === 'edit' ? 'PATCH' : 'POST', body: jsonBody(payload) });
      setEditing(null); onToast(editing.kind === 'edit' ? 'Data berhasil diperbarui.' : 'Data berhasil ditambahkan.'); await load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const deleteRow = async (row) => {
    const label = row.name;
    if (!window.confirm(`Hapus permanen “${label}” dari database? Tindakan ini tidak dapat dibatalkan. Data yang masih memiliki akun, pemeriksaan, tindak lanjut, unit turunan, atau jadwal akan ditolak agar relasi tetap utuh.`)) return;
    setError('');
    try {
      const endpoint = tab === 'employees' ? '/api/master/employees' : '/api/master/units';
      await api(`${endpoint}/${row.id}`, { method: 'DELETE' });
      onToast('Data berhasil dihapus permanen dari database.'); await load();
    } catch (e) { setError(e.message); }
  };

  const restoreEmployee = async (row) => {
    if (!window.confirm(`Pulihkan “${row.name}” dan tampilkan kembali sebagai peserta aktif?`)) return;
    setError('');
    try {
      await api(`/api/master/employees/${row.id}`, { method: 'PATCH', body: jsonBody({ status: 'active', restore: true }) });
      onToast('Karyawan dipulihkan dan dapat dipilih untuk pemeriksaan.'); await load();
    } catch (e) { setError(e.message); }
  };

  const exportCsv = async () => {
    const report = tab === 'employees' ? 'master_employees' : 'master_units';
    const headers = tab === 'employees'
      ? ['Nomor karyawan', 'Nama', 'Jenis kelamin', 'Tanggal lahir', 'Unit', 'Jabatan', 'Status']
      : ['Kode unit', 'Nama unit', 'Unit induk', 'Jumlah karyawan', 'Status'];
    const data = rows.map((row) => tab === 'employees'
      ? [row.employee_no, row.name, row.sex, row.birth_date, row.unit_name, row.job_title_name, statusText[row.status] || row.status]
      : [row.code, row.name, row.parent_name, employees.filter((employee) => employee.unit_id === row.id && employee.status === 'active').length, statusText[row.status] || row.status]);
    try {
      await exportReport({ format: exportFormat, filename: report, title: tab === 'employees' ? 'Data Karyawan' : 'Data Unit Kerja', headers, rows: data,
        beforeExport: (format) => api('/api/master/exports', { method: 'POST', body: jsonBody({ report, format, filters: { query, status: statusFilter }, row_count: data.length }) }) });
      onToast(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Data berhasil diekspor dan tercatat di audit.');
    } catch (e) { setError(e.message); }
  };

  return <>
    <Heading eyebrow="PENGELOLAAN ORGANISASI" title="Data Unit & Karyawan" description="Kelola data dasar karyawan dan struktur unit organisasi." action={<Btn kind="primary" onClick={() => openForm()}><Icon name="plus" size={17} /> Tambah {tab === 'employees' ? 'Karyawan' : 'Unit'}</Btn>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="metric-grid compact-metrics"><Metric label="Karyawan Aktif" value={activeEmployees} delta="Data karyawan" icon="users" color="blue" /><Metric label="Unit Aktif" value={activeUnits} delta="Struktur organisasi" icon="master" color="green" /></div>
    <div className="tabs"><button className={tab === 'employees' ? 'active' : ''} onClick={() => selectTab('employees')}>Karyawan <span>{employees.length}</span></button><button className={tab === 'units' ? 'active' : ''} onClick={() => selectTab('units')}>Unit Kerja <span>{units.length}</span></button></div>
    <Panel title={tab === 'employees' ? 'Daftar Karyawan' : 'Struktur Unit Kerja'} subtitle="Data dimuat dan disimpan melalui API." action={<div className="toolbar"><span className="search-box"><Icon name="search" /><input className="search" placeholder="Cari nama atau kode…" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></span><select aria-label="Filter status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" onClick={exportCsv}><Icon name="download" size={17} /> Ekspor</Btn></div>}>
      <SimpleTable headers={tab === 'employees' ? ['NO. KARYAWAN', 'NAMA LENGKAP', 'UNIT KERJA', 'JABATAN', 'STATUS', 'AKSI'] : ['KODE UNIT', 'NAMA UNIT', 'UNIT INDUK', 'KARYAWAN', 'STATUS', 'AKSI']}>
        {pageRows.map((row) => <tr key={row.id}>
          {tab === 'employees' ? <><td className="mono">{row.employee_no}</td><td><b>{row.name}</b><small className="cell-sub">{row.sex === 'male' ? 'Pria' : row.sex === 'female' ? 'Wanita' : '—'}{ageOf(row.birth_date) !== '—' ? ` · ${ageOf(row.birth_date)} tahun` : ''}</small></td><td>{row.unit_name}</td><td>{row.job_title_name || '—'}</td></> : <><td className="mono">{row.code}</td><td><b>{row.name}</b></td><td>{row.parent_name || '—'}</td><td>{(() => { const count = employees.filter((employee) => employee.unit_id === row.id && employee.status === 'active').length; return count > 0 && count < 5 ? <Pill tone="muted">&lt;5</Pill> : count; })()}</td></>}
          <td><Pill tone={row.status === 'active' ? 'green' : 'muted'}>{statusText[row.status] || row.status}</Pill></td>
          <td>{tab === 'employees' && row.deleted_at && <button type="button" className="more-btn" aria-label={`Pulihkan karyawan ${row.name}`} title="Pulihkan" onClick={() => restoreEmployee(row)}><Icon name="user-check" size={17} /></button>}{!(tab === 'employees' && row.deleted_at) && <button type="button" className="more-btn" aria-label="Edit data" title="Edit" onClick={() => openForm(row)}><Icon name="pencil" size={17} /></button>}<button type="button" className="more-btn danger" aria-label={`Hapus ${tab === 'employees' ? 'karyawan' : 'unit'} ${row.name}`} title="Hapus permanen" onClick={() => deleteRow(row)}><Icon name="trash" size={17} /></button></td>
        </tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat data…</p>}
      {!loading && pageRows.length === 0 && <p className="empty-state">Tidak ada data yang sesuai filter.</p>}
      <div className="table-foot">Menampilkan {rows.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, rows.length)} dari {rows.length} data<div className="pagination"><button aria-label="Halaman sebelumnya" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>‹</button><span className="current">{page} / {pageCount}</span><button aria-label="Halaman berikutnya" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>›</button></div></div>
    </Panel>
    {editing && <div className="modal-backdrop" onClick={() => setEditing(null)}><form className="crud-modal" onSubmit={entryMode === 'csv' ? importCsv : save} onClick={(event) => event.stopPropagation()}>
      <h2>{editing.kind === 'new' ? 'Tambah' : 'Edit'} {tab === 'employees' ? 'Karyawan' : 'Unit Kerja'}</h2>
      {editing.kind === 'new' && <div className="tabs modal-tabs"><button type="button" className={entryMode === 'manual' ? 'active' : ''} onClick={() => { setEntryMode('manual'); setError(''); }}>Isi manual</button><button type="button" className={entryMode === 'csv' ? 'active' : ''} onClick={() => { setEntryMode('csv'); setError(''); }}>Impor CSV</button></div>}
      {editing.kind === 'new' && entryMode === 'csv' ? <>
        <p className="cell-sub">Gunakan kolom <code>{csvHeaders[tab].join(', ')}</code>. File harus berformat CSV UTF-8. Untuk karyawan, <code>id</code>, waktu pencatatan, dan <code>deleted_at</code> dikelola sistem; biarkan kosong. Isi <code>unit_id</code> dan <code>job_title_id</code> memakai ID yang tersedia di database.</p>
        <Btn type="button" kind="outline" onClick={() => downloadCsvTemplate(tab)}><Icon name="download" size={16} /> Unduh template CSV</Btn>
        <label>File CSV<input type="file" accept=".csv,text/csv" onChange={(event) => { setCsvFile(event.target.files?.[0] || null); setError(''); }} /></label>
        {csvFile && <p className="cell-sub">Dipilih: {csvFile.name}</p>}
        <div className="modal-actions"><button type="button" className="btn outline" onClick={() => setEditing(null)}>Batal</button><button className="btn primary" disabled={saving || !csvFile}>{saving ? 'Mengimpor…' : 'Impor Data'}</button></div>
      </> : <>
      {tab === 'employees' ? <>
        <label>Nomor karyawan<input required value={form.employee_no} onChange={(event) => setForm({ ...form, employee_no: event.target.value })} /></label>
        <label>Nama lengkap<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Jenis kelamin<select value={form.sex} onChange={(event) => setForm({ ...form, sex: event.target.value })}><option value="">Tidak dicatat</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
        <label>Tanggal lahir<input type="date" value={form.birth_date} onChange={(event) => setForm({ ...form, birth_date: event.target.value })} /></label>
        <label>Unit kerja<select required value={form.unit_id} onChange={(event) => setForm({ ...form, unit_id: event.target.value })}><option value="">Pilih unit</option>{units.filter((unit) => unit.status === 'active').map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        <label>Jabatan<select value={form.job_title_id} onChange={(event) => setForm({ ...form, job_title_id: event.target.value })}><option value="">Tidak ditentukan</option>{jobTitles.filter((title) => title.status === 'active').map((title) => <option key={title.id} value={title.id}>{title.name}</option>)}</select></label>
        {editing.kind === 'edit' && <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></label>}
      </> : <>
        <label>Kode unit<input required value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>
        <label>Nama unit<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Unit induk<select value={form.parent_id} onChange={(event) => setForm({ ...form, parent_id: event.target.value })}><option value="">Tanpa induk</option>{units.filter((unit) => unit.status === 'active' && unit.id !== editing.id).map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        {editing.kind === 'edit' && <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></label>}
      </>}
      <div className="modal-actions"><button type="button" className="btn outline" onClick={() => setEditing(null)}>Batal</button><button className="btn primary" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button></div>
      </>}
    </form></div>}
  </>;
}
