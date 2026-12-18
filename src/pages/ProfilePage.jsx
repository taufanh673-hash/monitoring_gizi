import { useEffect, useState } from 'react';
import { Heading, Panel } from '../components/ui.jsx';
import { api } from '../api.js';

const roles = { admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' };
const sexes = { male: 'Laki-laki', female: 'Perempuan', other: 'Lainnya', undisclosed: 'Tidak dicantumkan' };
const statuses = { active: 'Aktif', inactive: 'Tidak aktif', locked: 'Terkunci' };

function dateLabel(value, withTime = false) {
  if (!value) return 'Belum dicatat';
  const date = new Date(withTime ? value : `${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return 'Belum dicatat';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'long', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
  }).format(date);
}

function Facts({ items }) {
  return <div className="profile-facts">{items.map(([label, value]) =>
    <div key={label}><small>{label}</small><b>{value || 'Belum dicatat'}</b></div>
  )}</div>;
}

export default function ProfilePage({ user }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setProfile(null);
    setError('');
    api('/api/auth/profile').then(data => { if (active) setProfile(data); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [user.id, attempt]);

  const account = profile?.account;
  const employee = profile?.employee;
  return <>
    <Heading eyebrow="PENGATURAN AKUN" title="Profil Saya" description="Informasi akun dan data karyawan yang terhubung."/>
    {error && <div className="alert" role="alert">{error} <button type="button" onClick={() => setAttempt(n => n + 1)}>Coba lagi</button></div>}
    {!profile && !error && <p role="status">Memuat profil…</p>}
    {account && <>
      <Panel title="Informasi Akun" subtitle="Data pengguna yang sedang login">
        <Facts items={[
          ['NAMA AKUN', account.name], ['USERNAME', account.username], ['EMAIL', account.email],
          ['PERAN', account.roles?.map(role => roles[role] || role).join(', ')],
          ['STATUS AKUN', statuses[account.status] || account.status],
          ['LOGIN TERAKHIR', dateLabel(account.last_login_at, true)]
        ]}/>
      </Panel>
      <Panel title="Data Karyawan" subtitle="Data karyawan yang ditautkan ke akun ini">
        {employee ? <Facts items={[
          ['NAMA LENGKAP', employee.name], ['NOMOR KARYAWAN', employee.employee_no],
          ['UNIT KERJA', employee.unit_name], ['JABATAN', employee.job_title_name],
          ['JENIS KELAMIN', sexes[employee.sex]], ['TANGGAL LAHIR', dateLabel(employee.birth_date)],
          ['TANGGAL BERGABUNG', dateLabel(employee.join_date)], ['STATUS KARYAWAN', statuses[employee.status] || employee.status]
        ]}/> : <p>Akunnya belum ditautkan ke data karyawan.</p>}
      </Panel>
    </>}
  </>;
}
