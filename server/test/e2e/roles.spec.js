import { test, expect } from '@playwright/test';

const accounts = JSON.parse(process.env.E2E_ACCOUNTS || '{}');

const journeys = [
  { key: 'ADMIN', role: 'Admin', heading: 'Dashboard Agregat', endpoint: '/api/admin/dashboard', visible: ['Dashboard Agregat', 'Data Unit & Karyawan', 'Manajemen Pengguna'], hidden: ['Dashboard Operasional', 'Jadwal Pemeriksaan', 'Beranda & Riwayat Saya'] },
  { key: 'EXAMINER', role: 'Petugas Gizi', heading: 'Dashboard Operasional', endpoint: '/api/petugas/dashboard', visible: ['Dashboard Operasional', 'Jadwal Pemeriksaan', 'Pemeriksaan Gizi'], hidden: ['Dashboard Agregat', 'Manajemen Pengguna', 'Beranda & Riwayat Saya'] },
  { key: 'EMPLOYEE', role: 'Karyawan', heading: 'Beranda & Riwayat Gizi Saya', endpoint: '/api/employee/me/history', visible: ['Beranda & Riwayat Saya'], hidden: ['Dashboard Agregat', 'Dashboard Operasional', 'Jadwal Pemeriksaan'] },
];

test('akun dummy tersedia untuk tiga role', async () => {
  expect(Object.keys(accounts.users || {}).sort()).toEqual(['ADMIN', 'EMPLOYEE', 'EXAMINER']);
});

for (const journey of journeys) {
  test(`${journey.role} login, portal sesuai role, logout`, async ({ page }) => {
    const account = accounts.users[journey.key];
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Selamat Datang' })).toBeVisible();
    await page.getByLabel('Username / Email').fill(account.email);
    await page.getByRole('textbox', { name: 'Kata Sandi' }).fill(accounts.password);
    const dashboardResponse = page.waitForResponse((response) => response.url().includes(journey.endpoint));
    await page.getByRole('button', { name: 'Masuk' }).click();

    expect((await dashboardResponse).status()).toBe(200);
    await expect(page.getByRole('heading', { name: journey.heading, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`Menu profil .*${journey.role}`) })).toBeVisible();
    for (const label of journey.visible) await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    for (const label of journey.hidden) await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: new RegExp(`Menu profil .*${journey.role}`) }).click();
    await page.getByRole('menuitem', { name: 'Keluar' }).click();
    await expect(page.getByRole('heading', { name: 'Selamat Datang' })).toBeVisible();
  });
}
