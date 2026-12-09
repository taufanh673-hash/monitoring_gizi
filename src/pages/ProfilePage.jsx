import { Heading, Panel } from '../components/ui.jsx';

export default function ProfilePage({ user }) {
  return <><Heading eyebrow="PENGATURAN AKUN" title="Profil Saya" description="Informasi akun dan peran akses Anda."/><Panel title="Informasi Profil" subtitle="Data akun yang sedang digunakan"><div className="profile-facts"><div><small>NAMA LENGKAP</small><b>{user.name}</b></div><div><small>EMAIL</small><b>{user.email}</b></div><div><small>PERAN</small><b>{user.roleLabel}</b></div><div><small>STATUS AKUN</small><b><span className="pill green">Aktif</span></b></div></div></Panel></>;
}
