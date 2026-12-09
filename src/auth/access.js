export const rolePages = {
  admin: ['dashboard', 'master', 'users', 'rules', 'audit', 'profile'],
  petugas_gizi: ['ops', 'schedules', 'exam', 'followups', 'directory', 'profile'],
  karyawan: ['myhome', 'profile'],
};

export function canAccessPage(role, page) {
  return rolePages[role]?.includes(page) ?? false;
}
