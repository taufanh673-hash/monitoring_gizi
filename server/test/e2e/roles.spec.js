import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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

    const exportButton = journey.key === 'EMPLOYEE' ? 'Unduh laporan' : 'Ekspor';
    const exportFormat = journey.key === 'EMPLOYEE' ? 'zip' : journey.key === 'ADMIN' ? 'csv' : 'pdf';
    await page.getByRole('button', { name: exportButton, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /Atur/ });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Format file').selectOption(exportFormat);
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Unduh', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename().toLowerCase()).toMatch(new RegExp(`\\.${exportFormat}$`));
    const file = await readFile(await download.path());
    if (exportFormat === 'csv') expect(file.subarray(0, 3).toString('hex')).toBe('efbbbf');
    if (exportFormat === 'pdf') expect(file.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    if (exportFormat === 'zip') expect(file.readUInt32LE(0)).toBe(0x04034b50);

    await page.getByRole('button', { name: new RegExp(`Menu profil .*${journey.role}`) }).click();
    await page.getByRole('menuitem', { name: 'Keluar' }).click();
    await expect(page.getByRole('heading', { name: 'Selamat Datang' })).toBeVisible();
  });
}

test('Petugas melihat peserta setelah membuat jadwal dan status draft tersinkron', async ({ page }) => {
  const account = accounts.users.EXAMINER;
  await page.goto('/');
  await page.getByLabel('Username / Email').fill(account.email);
  await page.getByRole('textbox', { name: 'Kata Sandi' }).fill(accounts.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard Operasional', exact: true })).toBeVisible();

  const periodDate = new Date(); periodDate.setMonth(periodDate.getMonth() + 1);
  const period = `${periodDate.getFullYear()}-${String(periodDate.getMonth() + 1).padStart(2, '0')}`;
  const suffix = account.email.match(/e2e-examiner-(.+)@/)[1];
  await page.getByRole('button', { name: 'Jadwal Pemeriksaan', exact: true }).click();
  await page.getByRole('button', { name: 'Buat Jadwal' }).click();
  const scheduleForm = page.locator('form.crud-modal');
  await scheduleForm.getByLabel('Periode').fill(period);
  await scheduleForm.getByLabel('Unit Kerja').selectOption({ label: `E2E Dummy ${suffix}` });
  await scheduleForm.getByLabel('Tanggal Tenggat').fill(`${period}-28`);
  await scheduleForm.getByRole('button', { name: 'Simpan Jadwal' }).click();
  await expect(page.getByText('Jadwal pemeriksaan berhasil dibuat.')).toBeVisible();

  await page.route('**/api/petugas/examination-queue*', (route) => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Gangguan antrean simulasi.' }),
  }));
  await page.getByRole('button', { name: 'Pemeriksaan Gizi', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pemeriksaan Gizi', exact: true })).toBeVisible();
  const scheduleSelect = page.getByLabel('Jadwal pemeriksaan');
  await expect(scheduleSelect.locator('option').filter({ hasText: `E2E Dummy ${suffix} · ${period}` })).toHaveCount(1);
  await expect(scheduleSelect).toHaveValue(/\d+/);
  await expect(page.getByRole('alert')).toContainText('Gangguan antrean simulasi.');
  await page.unroute('**/api/petugas/examination-queue*');
  await page.getByRole('button', { name: 'Jadwal Pemeriksaan', exact: true }).click();
  await page.getByRole('button', { name: 'Pemeriksaan Gizi', exact: true }).click();
  await page.getByLabel('Filter periode jadwal').fill(period);
  const employeeName = accounts.users.EMPLOYEE.displayName.replace('EMPLOYEE E2E ', 'E2E Employee ');
  const queuePanel = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Daftar Peserta Pemeriksaan' }) });
  const participant = queuePanel.locator('.saved-check-row').filter({ hasText: employeeName });
  await expect(participant).toContainText('Belum Diperiksa');
  await participant.getByRole('button', { name: 'Mulai' }).click();
  await expect(page.getByLabel('Pilih karyawan')).toHaveValue(/\d+/);
  await page.getByRole('button', { name: 'Simpan Draft' }).click();
  await expect(page.getByText('Draft pemeriksaan tersimpan.')).toBeVisible();
  await expect(participant).toContainText('Draft');
  await expect(participant.getByRole('button', { name: 'Buka Draft' })).toBeVisible();
});
