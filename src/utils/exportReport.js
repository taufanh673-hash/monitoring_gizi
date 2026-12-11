function download(name, content) {
  const url = URL.createObjectURL(content);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportReport({ format = 'csv', filename, beforeExport }) {
  const normalized = String(format).toLowerCase();
  if (!['csv', 'pdf', 'zip'].includes(normalized)) throw new Error('Format ekspor harus CSV, PDF, atau ZIP.');
  if (typeof beforeExport !== 'function') throw new Error('Sumber ekspor backend belum dikonfigurasi.');
  const { blob, disposition = '' } = await beforeExport(normalized);
  const serverName = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  download(serverName || `${filename}.${normalized}`, blob);
}
