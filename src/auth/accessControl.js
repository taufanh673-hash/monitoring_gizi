import { menus } from '../config/navigation.js';

export const ROLE_LABELS = { admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' };
export const rolePages = menus;
export function canAccessPage(role, pageId) {
  return Boolean(rolePages[role]?.some(([id]) => id === pageId));
}
