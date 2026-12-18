import { useCallback, useEffect, useMemo, useState } from 'react';
import { Heading, Btn, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';
import { api, jsonBody } from '../../api.js';
import { employeeAgeAtDate } from '../../utils/employeeAge.js';

const initialForm = () => ({ id: null, schedule_id: '', employee_id: '', checked_at: new Date().toISOString().slice(0, 10), notes: '', measurements: { height_cm: '', weight_kg: '', waist_cm: '', activity_factor: '' } });
const dateText = (value) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`)) : '—';

export function ExaminationPage({ user, onToast }) {
  const [form, setForm] = useState(initialForm);
  const [schedules, setSchedules] = useState([]);
  const [queue, setQueue] = useState([]);
  const [periodFilter, setPeriodFilter] = useState('');
  const [employees, setEmployees] = useState([]);
  const [checks, setChecks] = useState([]);
  const [lastCheck, setLastCheck] = useState(null);
  const [employeeProfile, setEmployeeProfile] = useState(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const voiceSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  useEffect(() => () => { if (voiceSupported) window.speechSynthesis.cancel(); }, [voiceSupported]);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const selectedSchedule = schedules.find((item) => String(item.id) === String(form.schedule_id));
  const selectedEmployee = employees.find((item) => String(item.id) === String(form.employee_id))
    || (String(employeeProfile?.id) === String(form.employee_id) ? employeeProfile : null);
  const employeeAge = employeeAgeAtDate(selectedEmployee?.birth_date, form.checked_at);
  const speakEmployee = (employee) => {
    if (!voiceSupported || !employee) return;
    const age = employeeAgeAtDate(employee.birth_date, form.checked_at);
    const utterance = new SpeechSynthesisUtterance(`Karyawan ${employee.name}.${age === null ? '' : ` Usia ${age} tahun.`}`);
    utterance.lang = 'id-ID';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };
  const eligibleEmployees = useMemo(() => employees.filter((item) => item.status === 'active'
    && (!selectedSchedule || Number(item.unit_id) === Number(selectedSchedule.unit_id))), [employees, selectedSchedule]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    setScheduleLoading(true);
    const scheduleRoute = periodFilter
      ? `/api/petugas/schedules?period=${encodeURIComponent(periodFilter)}`
      : '/api/petugas/schedules';
    const results = await Promise.allSettled([
      api(`/api/petugas/examination-queue${periodFilter ? `?period=${encodeURIComponent(periodFilter)}` : ''}`),
      api(scheduleRoute),
      api('/api/petugas/employees'),
      api('/api/petugas/checks'),
    ]);
    const [queueResult, scheduleResult, employeeResult, checkResult] = results;
    let availableSchedules = [];
    if (queueResult.status === 'fulfilled') {
      availableSchedules = queueResult.value.schedules || [];
      setQueue(queueResult.value.items || []);
    }
    if (!availableSchedules.length && scheduleResult.status === 'fulfilled') {
      // Jadwal tetap dapat dipilih walau endpoint daftar peserta gagal.
      const fallbackSchedules = (scheduleResult.value.items || []).filter((item) => ['scheduled', 'open'].includes(item.status));
      if (fallbackSchedules.length) {
        availableSchedules = fallbackSchedules;
        if (queueResult.status !== 'fulfilled') setQueue([]);
      }
    }
    setSchedules(availableSchedules);
    setEmployees(employeeResult.status === 'fulfilled' ? employeeResult.value.items || [] : []);
    setChecks(checkResult.status === 'fulfilled' ? checkResult.value.items || [] : []);
    setForm((prev) => {
      if (prev.id || availableSchedules.some((item) => String(item.id) === String(prev.schedule_id))) return prev;
      return { ...prev, schedule_id: availableSchedules[0] ? String(availableSchedules[0].id) : '', employee_id: '' };
    });
    const failedResult = [queueResult, scheduleResult, employeeResult, checkResult].find((item) => item.status === 'rejected');
    if (failedResult) setError(failedResult.reason?.message || 'Sebagian data pemeriksaan gagal dimuat.');
    setScheduleLoading(false);
    setLoading(false);
  }, [periodFilter]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    setEmployeeProfile(null);
    if (!form.employee_id) { setLastCheck(null); return; }
    let active = true;
    api(`/api/petugas/employees/${form.employee_id}/history`).then((data) => {
      if (active) {
        setEmployeeProfile(data.employee || null);
        setLastCheck(data.history?.find((item) => item.status === 'final') || null);
      }
    }).catch(() => { if (active) setLastCheck(null); });
    return () => { active = false; };
  }, [form.employee_id]);

  const setMeasurement = (key, value) => setForm((prev) => ({ ...prev, measurements: { ...prev.measurements, [key]: value } }));
  const reset = () => { setAttachments([]); setForm({ ...initialForm(), schedule_id: schedules[0]?.id ? String(schedules[0].id) : '' }); };
  const startParticipant = (participant) => {
    setAttachments([]); setError('');
    setForm({ ...initialForm(), schedule_id: String(participant.schedule_id), employee_id: String(participant.employee_id) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const editDraft = async (id) => {
    setError('');
    try {
      const { item } = await api(`/api/petugas/checks/${id}`);
      setAttachments(item.attachments || []);
      setForm({ id: item.id, schedule_id: String(item.schedule_id), employee_id: String(item.employee_id), checked_at: String(item.checked_at).slice(0, 10), notes: item.notes || '', measurements: { height_cm: item.measurements.height_cm || '', weight_kg: item.measurements.weight_kg || '', waist_cm: item.measurements.waist_cm || '', activity_factor: item.measurements.activity_factor || '' } });
    } catch (e) { setError(e.message); }
  };
  const uploadAttachment = async (event) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (!form.id) { setError('Simpan draft pemeriksaan sebelum menambahkan lampiran.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Ukuran lampiran maksimal 5 MB.'); return; }
    if (!['image/jpeg','image/png','application/pdf'].includes(file.type)) { setError('Format lampiran harus JPG, PNG, atau PDF.'); return; }
    setUploading(true); setError('');
    try {
      const response = await fetch(`/api/petugas/checks/${form.id}/attachments`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type }, body: file });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || `Unggah gagal (${response.status}).`);
      setAttachments((items) => [...items, result.item]); onToast('Lampiran berhasil ditambahkan.');
    } catch (e) { setError(e.message); }
    finally { setUploading(false); }
  };
  const deleteAttachment = async (id) => {
    try {
      const result = await api(`/api/petugas/attachments/${id}`, { method: 'DELETE' });
      setAttachments((items) => items.filter((item) => item.id !== id));
      onToast(result.file_deleted === false ? result.warning : 'Lampiran dihapus dari database dan folder penyimpanan.');
    }
    catch (e) { setError(e.message); }
  };
  const saveDraft = async (event) => {
    event.preventDefault(); setError('');
    if (!form.schedule_id || !selectedSchedule) { setError('Belum ada jadwal pemeriksaan yang berjalan. Buka menu Jadwal Pemeriksaan, buat jadwal untuk unit, lalu ubah statusnya menjadi Berjalan.'); return; }
    if (!form.employee_id) { setError('Pilih karyawan peserta pemeriksaan terlebih dahulu.'); return; }
    if (!form.checked_at) { setError('Tanggal pemeriksaan wajib diisi.'); return; }
    setSaving(true);
    try {
      const payload = { employee_id: Number(form.employee_id), schedule_id: Number(form.schedule_id), checked_at: form.checked_at, notes: form.notes, measurements: form.measurements };
      if (form.id) await api(`/api/petugas/checks/${form.id}`, { method: 'PATCH', body: jsonBody(payload) });
      else {
        const result = await api('/api/petugas/checks', { method: 'POST', body: jsonBody(payload) });
        setForm((prev) => ({ ...prev, id: result.item.id }));
      }
      onToast('Draft pemeriksaan tersimpan.'); await load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };
  const finalize = async () => {
    if (!form.id) { setError('Simpan pemeriksaan sebagai draft sebelum finalisasi.'); return; }
    setError(''); setSaving(true);
    try {
      await api(`/api/petugas/checks/${form.id}/finalize`, { method: 'POST', body: '{}' });
      onToast('Pemeriksaan berhasil difinalisasi.'); reset(); await load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };
  const removeDraft = async (id) => {
    if (!window.confirm('Hapus draft pemeriksaan ini? Tindakan ini tidak dapat dibatalkan.')) return;
    try {
      const result = await api(`/api/petugas/checks/${id}`, { method: 'DELETE' });
      if (form.id === id) reset();
      onToast(result.file_deleted === false ? result.warning : 'Draft pemeriksaan dan lampirannya dihapus dari database dan penyimpanan.'); await load();
    } catch (e) { setError(e.message); }
  };

  return <>
    <Heading eyebrow="PENCATATAN PEMERIKSAAN" title="Pemeriksaan Gizi"
      description="Catat pengukuran sebagai draft, periksa kembali, lalu finalisasi ketika mesin dan aturan kalkulasi aktif."
      action={<Pill tone="blue">Petugas: {user?.name || 'Akun aktif'}</Pill>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="exam-layout">
      <form onSubmit={saveDraft} className="exam-form">
        <Panel title="Identitas Pemeriksaan" subtitle="Pilih jadwal aktif dan karyawan dari unit terjadwal.">
          <div className="form-grid">
            <label>Jadwal pemeriksaan<select disabled={Boolean(form.id) || scheduleLoading} value={form.schedule_id} onChange={(e) => setForm({ ...form, schedule_id: e.target.value, employee_id: '' })}><option value="">{scheduleLoading ? 'Memuat jadwal…' : 'Pilih jadwal'}</option>{form.id && !schedules.some((item) => String(item.id) === String(form.schedule_id)) && <option value={form.schedule_id}>Jadwal tersimpan #{form.schedule_id}</option>}{schedules.map((schedule) => <option key={schedule.id} value={schedule.id}>{schedule.unit_name} · {String(schedule.period).slice(0,7)} · tenggat {dateText(schedule.due_date)}</option>)}</select></label>
            <label>Pilih karyawan<select disabled={Boolean(form.id)} value={form.employee_id} onChange={(e) => { const id = e.target.value; setForm({ ...form, employee_id: id }); if (voiceEnabled) speakEmployee(eligibleEmployees.find((employee) => String(employee.id) === id)); }}><option value="">Pilih peserta</option>{eligibleEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employee_no}</option>)}</select></label>
            <label>Tanggal pemeriksaan<input required type="date" value={form.checked_at} onChange={(e) => setForm({ ...form, checked_at: e.target.value })} /></label>
            <label>Usia saat pemeriksaan<input name="employee_age" value={employeeAge === null ? '' : `${employeeAge} tahun`} placeholder={form.employee_id ? 'Tanggal lahir belum tersedia' : 'Pilih karyawan dahulu'} readOnly /></label>
            <label>Petugas pemeriksa<input value={user?.name || ''} readOnly /></label>
          </div>
          {voiceSupported && <div className="form-actions"><label><input type="checkbox" style={{ width: 'auto' }} checked={voiceEnabled} onChange={(event) => { setVoiceEnabled(event.target.checked); if (!event.target.checked) window.speechSynthesis.cancel(); }} /> Bacakan nama dan usia saat dipilih</label><button type="button" className="link-btn" disabled={!selectedEmployee} onClick={() => speakEmployee(selectedEmployee)}>Bacakan ulang</button></div>}
          {schedules.length === 0 && !scheduleLoading && <p className="empty-state">Jadwal tidak ditemukan untuk periode ini. Periksa filter periode dan pastikan endpoint jadwal berhasil dimuat.</p>}
        </Panel>
        <Panel title="Pengukuran Antropometri" subtitle="Simpan draft untuk melengkapi data nanti. Validasi tinggi dan berat diterapkan saat finalisasi.">
          <div className="form-grid">
            <label>Tinggi badan <span className="unit-label">cm</span><input type="number" min="0" step="0.1" placeholder="Contoh: 165" value={form.measurements.height_cm} onChange={(e) => setMeasurement('height_cm', e.target.value)} /></label>
            <label>Berat badan <span className="unit-label">kg</span><input type="number" min="0" step="0.1" placeholder="Contoh: 68.5" value={form.measurements.weight_kg} onChange={(e) => setMeasurement('weight_kg', e.target.value)} /></label>
            <label>Lingkar pinggang <span className="unit-label">cm · opsional</span><input type="number" min="0" step="0.1" placeholder="Contoh: 82" value={form.measurements.waist_cm} onChange={(e) => setMeasurement('waist_cm', e.target.value)} /></label>
            <label>Faktor aktivitas<select value={form.measurements.activity_factor} onChange={(e) => setMeasurement('activity_factor', e.target.value)}><option value="">Tidak dicatat</option><option value="1.2">1.2 · Sedentari</option><option value="1.375">1.375 · Ringan</option><option value="1.55">1.55 · Sedang</option><option value="1.725">1.725 · Berat</option><option value="1.9">1.9 · Sangat Berat</option></select></label>
          </div>
          <label className="full-label">Catatan pemeriksaan<textarea placeholder="Catatan pemeriksaan non-diagnostik…" rows="3" maxLength="4000" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        </Panel>
        <Panel title="Validasi dan Finalisasi" subtitle="Nilai wajib dicek dan aturan aktif digunakan sebelum pemeriksaan dapat difinalisasi.">
          <div className="validation-note"><span><Icon name="info" size={17} /></span><p>Nilai kosong berbeda dari nol dan dapat tetap disimpan pada draft. Tinggi atau berat nol/negatif ditolak saat finalisasi. Finalisasi juga membutuhkan versi aturan aktif serta layanan kalkulasi yang sesuai SRS.</p></div>
          <div className="form-actions">
            <Btn kind="outline" type="submit" disabled={saving}>{saving ? 'Memproses…' : form.id ? 'Simpan Perubahan Draft' : 'Simpan Draft'}</Btn>
            <Btn kind="primary" type="button" onClick={finalize} disabled={saving}>Finalisasi Pemeriksaan <Icon name="arrow-right" size={17} /></Btn>
            {form.id && <Btn kind="outline" type="button" onClick={reset}>Pemeriksaan Baru</Btn>}
          </div>
        </Panel>
        <Panel title="Lampiran Pemeriksaan" subtitle="Opsional · JPG, PNG, atau PDF · maksimal 5 MB per file. Lampiran tersimpan bersama draft.">
          <label className="attachment-picker">{uploading ? 'Mengunggah…' : 'Tambah lampiran'}<input type="file" accept="image/jpeg,image/png,application/pdf" disabled={!form.id || uploading} onChange={uploadAttachment} /></label>
          {!form.id && <p className="muted-text">Simpan draft terlebih dahulu untuk mengunggah lampiran.</p>}
          {attachments.length > 0 && <div className="saved-checks">{attachments.map((item) => <div className="saved-check-row" key={item.id}>
            <a href={`/api/petugas/attachments/${item.id}`} target="_blank" rel="noreferrer">{item.mime_type === 'application/pdf' ? 'Dokumen PDF' : 'Gambar'} · {(item.size_bytes / 1024).toFixed(0)} KB</a>
            <button type="button" className="more-btn" aria-label="Hapus lampiran" onClick={() => deleteAttachment(item.id)}><Icon name="trash" size={16} /></button>
          </div>)}</div>}
        </Panel>
      </form>
      <aside className="side-info">
        <Panel title="Daftar Peserta Pemeriksaan" subtitle="Peserta berasal dari karyawan aktif pada unit dan jadwal yang dipilih.">
          <div className="filter-row compact-filter">
            <label>Periode jadwal<input type="month" aria-label="Filter periode jadwal" value={periodFilter} onChange={(event) => setPeriodFilter(event.target.value)} /></label>
            <button type="button" className="btn outline" onClick={() => setPeriodFilter('')}>Semua periode</button>
          </div>
          {queue.length > 0 ? <div className="saved-checks">{queue.map((participant) => {
            const status = participant.participant_status === 'final' ? ['Final', 'green']
              : participant.participant_status === 'draft' ? ['Draft', 'amber'] : ['Belum Diperiksa', 'muted'];
            return <div className="saved-check-row" key={`${participant.schedule_id}-${participant.employee_id}`}>
              <div className="saved-check-open"><b>{participant.employee_name}</b><small>{participant.employee_no} · {participant.unit_name} · {String(participant.period).slice(0, 7)}</small></div>
              <Pill tone={status[1]}>{status[0]}</Pill>
              {participant.can_start && <button type="button" className="btn outline" onClick={() => startParticipant(participant)}>Mulai</button>}
              {participant.can_resume && <button type="button" className="btn outline" onClick={() => editDraft(participant.check_id)}>Buka Draft</button>}
            </div>;
          })}</div> : !loading && !error ? <p className="empty-state">Belum ada peserta aktif pada periode ini. Jadwal tanpa karyawan tetap tercantum di pilihan jadwal, tetapi tidak memiliki baris peserta.</p> : null}
          {loading && <p className="empty-state">Memuat daftar peserta…</p>}
        </Panel>
        <Panel title="Ringkasan Peserta" subtitle={form.employee_id ? 'Profil dari direktori karyawan' : 'Pilih peserta untuk menampilkan ringkasan'}>
          {form.employee_id && <div className="profile-mini"><span className="avatar large">{eligibleEmployees.find((e) => String(e.id) === String(form.employee_id))?.name.slice(0,1) || 'K'}</span><div><b>{eligibleEmployees.find((e) => String(e.id) === String(form.employee_id))?.name}</b><small>{eligibleEmployees.find((e) => String(e.id) === String(form.employee_id))?.employee_no}</small><small>{eligibleEmployees.find((e) => String(e.id) === String(form.employee_id))?.unit_name}</small></div></div>}
          <div className="info-row"><span>Pemeriksaan terakhir</span><b>{lastCheck ? dateText(lastCheck.checked_at) : '—'}</b></div>
          <div className="info-row"><span>Berat terakhir</span><b>{lastCheck?.measurements?.weight_kg?.value ? `${lastCheck.measurements.weight_kg.value} kg` : '—'}</b></div>
          <div className="info-row"><span>Versi aturan aktif</span><b>Dicek saat finalisasi</b></div>
        </Panel>
        {checks.length > 0 && <Panel title="Pemeriksaan Tersimpan" subtitle="Draft dapat dibuka kembali atau dihapus. Pemeriksaan final terkunci.">
          <div className="saved-checks">{checks.map((check) => <div className="saved-check-row" key={check.id}>
            <button type="button" className="saved-check-open" onClick={() => check.status === 'draft' && editDraft(check.id)} disabled={check.status !== 'draft'}><b>{check.employee_name}</b><small>{check.employee_no} · {dateText(check.checked_at)}</small></button>
            <Pill tone={check.status === 'final' ? 'green' : 'amber'}>{check.status === 'final' ? 'Final' : 'Draft'}</Pill>
            {check.status === 'draft' && <button type="button" className="more-btn" aria-label="Hapus draft" onClick={() => removeDraft(check.id)}><Icon name="trash" size={16} /></button>}
          </div>)}</div>
        </Panel>}
        {loading && <p className="empty-state">Memuat data formulir…</p>}
      </aside>
    </div>
  </>;
}
