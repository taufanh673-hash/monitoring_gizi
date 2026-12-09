import { useState } from 'react';
import { Icon } from '../components/Icon.jsx';

const roleLabels = { admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' };

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier: email.trim().toLowerCase(), password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || 'Email atau kata sandi tidak valid.');
      const account = result.user;
      const role = account?.roles?.find((item) => roleLabels[item]);
      if (!account || !role) throw new Error('Akun ini belum memiliki peran aplikasi. Hubungi administrator.');
      onLogin({ ...account, name: account.name || account.email, role, roleLabel: roleLabels[role] });
    } catch (cause) {
      setError(cause instanceof TypeError
        ? 'Layanan login tidak dapat dihubungi. Pastikan API dan database sedang berjalan.'
        : cause.message || 'Login gagal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return <main className="login-screen"><section className="login-card"><div className="brand login-brand"><span className="brand-mark">PG</span><span><b>Monitoring Gizi Karyawan</b><small>Sistem Pemantauan Gizi Karyawan</small></span></div><div className="login-heading"><span className="eyebrow">PORTAL KARYAWAN</span><h1>Selamat Datang</h1><p>Masuk ke portal pemantauan gizi karyawan sesuai peran Anda.</p></div><form onSubmit={submit} className="login-form"><label>Username / Email<input value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" required/></label><div className="password-field"><div className="password-row"><label htmlFor="login-password">Kata Sandi</label><button type="button" className="forgot-link" onClick={()=>setError('Hubungi administrator untuk bantuan akses akun.')}>Lupa Kata Sandi?</button></div><span className="password-control"><input id="login-password" type={show?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required/><button type="button" className="eye-btn" onClick={()=>setShow(!show)} aria-label="Tampilkan atau sembunyikan kata sandi"><Icon name={show?'eye-off':'eye'} size={18}/></button></span></div>{error&&<div className="alert" role="alert">{error}</div>}<button className="login-submit" disabled={loading}>{loading ? 'Memeriksa…' : 'Masuk'} {!loading&&<Icon name="arrow-right" size={17}/>}</button></form><p className="login-privacy">Screening dan rekomendasi bersifat non-diagnostik.</p></section></main>;
}
