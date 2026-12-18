import { useEffect, useRef, useState } from 'react';
import { menus } from '../config/navigation.js';
import { canAccessPage, rolePages } from '../auth/access.js';
import { AdminDashboard, MasterPage, UsersPage, RulesPage, AuditPage } from '../pages/admin/index.js';
import { OpsDashboard, SchedulesPage, ExaminationPage, FollowupsPage, DirectoryPage } from '../pages/petugas/index.js';
import { EmployeeHome } from '../pages/karyawan/index.js';
import ProfilePage from '../pages/ProfilePage.jsx';
import { Icon } from './Icon.jsx';

const titleMap = {
  dashboard: 'Dashboard Agregat', master: 'Data Unit & Karyawan', users: 'Manajemen Pengguna',
  rules: 'Versi Aturan Rumus', audit: 'Log Audit Sistem', ops: 'Dashboard Operasional',
  schedules: 'Jadwal Pemeriksaan', exam: 'Pemeriksaan Gizi', followups: 'Antrean Tindak Lanjut',
  directory: 'Direktori & Riwayat', myhome: 'Beranda & Riwayat Saya', profile: 'Profil Saya',
};
const pages = {
  dashboard: AdminDashboard, master: MasterPage, users: UsersPage, rules: RulesPage, audit: AuditPage,
  ops: OpsDashboard, schedules: SchedulesPage, exam: ExaminationPage, followups: FollowupsPage,
  directory: DirectoryPage, myhome: EmployeeHome, profile: ProfilePage,
};

export default function AppShell({ user, onLogout }) {
  const allowed = rolePages[user.role] || [];
  const items = menus[user.role] || [];
  const [page, setPage] = useState(allowed[0] || 'myhome');
  const [navigationContext, setNavigationContext] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationMenuOpen, setNotificationMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [toast, setToast] = useState('');
  const profileMenuRef = useRef(null);
  const notificationMenuRef = useRef(null);
  const notify = (message) => { setToast(message); setTimeout(() => setToast(''), 3200); };
  const navigate = (id, context = null) => {
    if (canAccessPage(user.role, id)) {
      setPage(id);
      setNavigationContext(context);
      setSidebarOpen(false);
    }
  };
  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
      if (!notificationMenuRef.current?.contains(event.target)) setNotificationMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') { setProfileMenuOpen(false); setNotificationMenuOpen(false); }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  const toggleNotifications = async () => {
    const open = !notificationMenuOpen;
    setNotificationMenuOpen(open);
    setProfileMenuOpen(false);
    if (open) {
      try { const result = await fetch('/api/notifications', { credentials: 'include' }); if (result.ok) setNotifications((await result.json()).items || []); }
      catch { setNotifications([]); }
    }
  };
  const Page = canAccessPage(user.role, page) ? pages[page] : pages[allowed[0]];
  const props = { onToast: notify, onNavigate: navigate, navigationContext, user };

  return (
    <div className="app-frame">
      <button className="sidebar-overlay" aria-label="Tutup menu" onClick={() => setSidebarOpen(false)} />
      <aside className={`app-sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="brand sidebar-brand">
          <span className="brand-mark sidebar-logo"><img src="/sismg-logo.png" alt="Logo SisMG" /></span>
          <span><b>Pantauan Gizi</b><small>MONITORING KARYAWAN</small></span>
          <button className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Tutup menu"><Icon name="close" /></button>
        </div>
        <div className="sidebar-label">MENU UTAMA</div>
        <nav className="main-nav">
          {items.map(([id, , label]) => (
            <button key={id} onClick={() => navigate(id)} className={`nav-link ${page === id ? 'active' : ''}`}>
              <span className="nav-icon"><Icon name={id} /></span><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <div className="note-icon"><Icon name="shield" /></div>
          <b>Privasi terlindungi</b>
          <p>Data kesehatan hanya dapat diakses sesuai peran dan kewenangan.</p>
        </div>
      </aside>

      <main className="app-main">
        <header className="top-header">
          <button className="hamburger-btn" aria-label="Buka menu" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
          <div className="breadcrumb"><span>Ruang Kerja</span><b>/</b><strong>{titleMap[page]}</strong></div>
          <div className="top-tools">
            <div className="notification-menu-wrap" ref={notificationMenuRef}>
              <button className="top-icon" aria-label="Notifikasi" aria-haspopup="dialog" aria-expanded={notificationMenuOpen} onClick={toggleNotifications}>
                <Icon name="bell" />{notifications.length > 0 && <i />}
              </button>
              {notificationMenuOpen && <div className="notification-menu" role="dialog" aria-label="Notifikasi pemeriksaan">
                <b className="notification-menu-title">Notifikasi</b>
                {notifications.length === 0 ? <p className="notification-empty">Belum ada pengingat yang diterima.</p> : notifications.map((item) => <div className="notification-item" key={item.id}>
                  <span className="notification-item-icon"><Icon name="calendar" size={17} /></span>
                  <span><b>Pengingat pemeriksaan · {item.unit_name}</b><small>{item.reminder_offset === 'h7' ? '7 hari sebelum tenggat' : item.reminder_offset === 'h1' ? '1 hari sebelum tenggat' : '1 hari setelah tenggat'} · Tenggat {new Date(`${String(item.due_date).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID')}</small></span>
                </div>)}
              </div>}
            </div>
            <div className="profile-menu-wrap" ref={profileMenuRef}>
              <button className="profile-trigger" aria-label={`Menu profil ${user.name}, ${user.roleLabel}`} aria-haspopup="menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen((open) => !open)}>
                <span className="avatar small-avatar">{user.name.slice(0, 1)}</span>
                <span className="profile-trigger-text"><b>{user.name}</b><small>{user.roleLabel}</small></span>
              </button>
              {profileMenuOpen && <div className="profile-menu" role="menu">
                <button role="menuitem" className="profile-menu-item logout-menu-item" onClick={() => { setProfileMenuOpen(false); onLogout(); }}>
                  <Icon name="logout" size={18} />Keluar
                </button>
              </div>}
            </div>
          </div>
        </header>
        <div className="page-content"><Page {...props} /></div>
        {toast && <div className="toast"><span><Icon name="check" size={15} /></span>{toast}<button aria-label="Tutup notifikasi" onClick={() => setToast('')}><Icon name="close" size={16} /></button></div>}
      </main>
    </div>
  );
}
