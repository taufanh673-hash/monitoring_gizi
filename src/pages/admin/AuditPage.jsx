import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonBody } from '../../api.js';
import { Icon } from '../../components/Icon.jsx';
import { Heading, Btn, Metric, Panel, Pill, SimpleTable } from '../../components/ui.jsx';
import { exportReport } from '../../utils/exportReport.js';

const PAGE_SIZE = 20;
const dateLabel = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'medium' }).format(date);
};

export function AuditPage({ onToast }) {
  const [rows, setRows] = useState([]);
  const [query, setQuery] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportFormat, setExportFormat] = useState('csv');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (query.trim()) params.set('q', query.trim());
      if (action) params.set('action', action);
      const result = await api(`/api/master/audit?${params}`);
      setRows(result.items || []); setTotal(result.total || 0);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [page, query, action]);
  useEffect(() => { load(); }, [load]);

  const actionOptions = useMemo(() => [...new Set(rows.map((row) => row.action).filter(Boolean))], [rows]);
  const exportCsv = async () => {
    const printWindow = exportFormat === 'pdf' ? window.open('', '_blank') : null;
    if (exportFormat === 'pdf' && !printWindow) { setError('Popup laporan diblokir. Izinkan popup untuk membuka dialog cetak/PDF.'); return; }
    let exportRows = [];
    try {
      const params = new URLSearchParams({ page: '1', limit: '100' });
      if (query.trim()) params.set('q', query.trim());
      if (action) params.set('action', action);
      const first = await api(`/api/master/audit?${params}`);
      exportRows = [...(first.items || [])];
      const pageCount = Math.min(100, Math.ceil((first.total || 0) / 100));
      for (let pageIndex = 2; pageIndex <= pageCount; pageIndex += 1) {
        params.set('page', String(pageIndex));
        const result = await api(`/api/master/audit?${params}`);
        exportRows.push(...(result.items || []));
      }
      const headers = ['Waktu', 'Pelaku', 'Aksi', 'Entitas', 'ID entitas', 'IP'];
      const data = exportRows.map((row) => [dateLabel(row.occurred_at), row.actor, row.action, row.entity_type, row.entity_id, row.ip]);
      await exportReport({ format: exportFormat, filename: 'log-audit', title: 'Log Audit Sistem', headers, rows: data, printWindow,
        beforeExport: (format) => api('/api/master/exports', { method: 'POST', body: jsonBody({ report: 'audit_log', format, filters: { query, action }, row_count: data.length }) }) });
    }
    catch (e) { printWindow?.close(); setError(e.message); return; }
    onToast(exportFormat === 'pdf' ? 'Dialog cetak laporan dibuka.' : 'Laporan audit berhasil diekspor dan tercatat.');
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return <>
    <Heading eyebrow="KEAMANAN & KEPATUHAN" title="Log Audit Sistem" description="Telusuri aktivitas sistem. Data payload pemeriksaan tidak ditampilkan pada role Admin." action={<div className="heading-actions"><select aria-label="Format ekspor" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="csv">CSV</option><option value="xls">Excel</option><option value="pdf">Cetak / PDF</option></select><Btn kind="outline" onClick={exportCsv} disabled={!rows.length}><Icon name="download" size={17} /> Ekspor</Btn></div>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="audit-banner"><span className="audit-lock"><Icon name="shield" size={17} /></span><div><b>Jejak audit bersifat permanen</b><p>Log menampilkan metadata kejadian untuk menjaga pemisahan akses terhadap data kesehatan individu.</p></div><Pill tone="green">APPEND-ONLY</Pill></div>
    <Metric label="Aktivitas tercatat" value={total} delta="Sesuai filter saat ini" icon="audit" />
    <Panel title="Aktivitas Terbaru" subtitle="Daftar dimuat dari database." action={<div className="toolbar"><span className="search-box"><Icon name="search" /><input className="search" placeholder="Cari pelaku atau entitas…" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></span><select aria-label="Filter aksi" value={action} onChange={(event) => { setAction(event.target.value); setPage(1); }}><option value="">Semua aksi</option>{actionOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select></div>}>
      <SimpleTable headers={['WAKTU KEJADIAN', 'PELAKU', 'AKSI', 'TIPE ENTITAS', 'ID ENTITAS', 'IP']}>
        {rows.map((row) => <tr key={row.id}><td>{dateLabel(row.occurred_at)}</td><td>{row.actor || 'Sistem'}</td><td><span className="action-code">{row.action}</span></td><td>{row.entity_type}</td><td className="mono">{row.entity_id}</td><td className="mono">{row.ip || '—'}</td></tr>)}
      </SimpleTable>
      {loading && <p className="empty-state">Memuat log…</p>}
      {!loading && rows.length === 0 && <p className="empty-state">Tidak ada aktivitas yang cocok dengan filter.</p>}
      <div className="table-foot">Menampilkan {total ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, total)} dari {total} aktivitas<div className="pagination"><button aria-label="Halaman sebelumnya" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>‹</button><span className="current">{page} / {pageCount}</span><button aria-label="Halaman berikutnya" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>›</button></div></div>
    </Panel>
  </>;
}
