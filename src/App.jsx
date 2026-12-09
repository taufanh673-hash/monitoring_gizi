import { useEffect, useState } from 'react';
import LoginPage from './pages/LoginPage.jsx';
import AppShell from './components/AppShell.jsx';

const roleLabels = { admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' };

function normalizeUser(account) {
  const role = account?.roles?.find((item) => roleLabels[item]);
  return account && role
    ? { ...account, name: account.name || account.email, role, roleLabel: roleLabels[role] }
    : null;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'include' })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (active) setUser(normalizeUser(result?.user)); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } finally {
      setUser(null);
    }
  }

  if (checkingSession) return <main className="login-screen"><p role="status">Memeriksa sesi…</p></main>;
  return user ? <AppShell user={user} onLogout={logout} /> : <LoginPage onLogin={(account) => setUser(normalizeUser(account))} />;
}
