import { useMemo, useState } from 'react';
import { Btn } from './ui.jsx';

export function ExportDialog({ label = 'Ekspor', title = 'Atur unduhan laporan', reports, report, formats = ['csv', 'pdf'], sections = [], summary, disabled = false, onExport, onSuccess }) {
  const reportOptions = useMemo(() => reports?.length ? reports : [{ value: report, label: title }], [reports, report, title]);
  const [open, setOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState(report || reportOptions[0]?.value || '');
  const [format, setFormat] = useState(formats[0] || 'csv');
  const [selectedSections, setSelectedSections] = useState(sections.map((item) => item.value));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const activeReport = reportOptions.find((item) => item.value === selectedReport) || reportOptions[0];
  const sectionOptions = activeReport?.sections || [];
  const filterFields = activeReport?.filterFields || [];

  const download = async () => {
    setError(''); setLoading(true);
    try {
      await onExport({ report: selectedReport, format, sections: selectedSections, filters: Object.fromEntries(filterFields.map((field) => [field.key, field.value])) });
      setOpen(false); onSuccess?.();
    } catch (cause) { setError(cause.message || 'Laporan gagal diunduh.'); }
    finally { setLoading(false); }
  };

  return <>
    <Btn kind="outline" onClick={() => { setError(''); setSelectedSections((activeReport?.sections || []).map((item) => item.value)); setOpen(true); }} disabled={disabled || loading}>{label}</Btn>
    {open && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !loading) setOpen(false); }}>
      <section className="crud-modal export-modal" role="dialog" aria-modal="true" aria-labelledby="export-dialog-title">
        <h2 id="export-dialog-title">{title}</h2>
        {reportOptions.length > 1 && <label>Jenis laporan<select value={selectedReport} onChange={(event) => { setSelectedReport(event.target.value); const next = reportOptions.find((item) => item.value === event.target.value); setSelectedSections((next?.sections || []).map((item) => item.value)); }}>{reportOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>}
        {formats.length > 1 && <label>Format file<select value={format} onChange={(event) => setFormat(event.target.value)}>{formats.map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></label>}
        <p>{summary || activeReport?.description || 'Data akan diambil dari server sesuai filter halaman dan hak akses akun.'}</p>
        {filterFields.map((field) => <label key={field.key}>{field.label}<input type={field.type || 'text'} min={field.min} max={field.max} value={field.value} onChange={(event) => field.onChange(event.target.value)} /></label>)}
        {format === 'zip' && sectionOptions.length > 0 && <fieldset className="export-sections"><legend>Isi paket laporan</legend>{sectionOptions.map((item) => <label key={item.value}><input type="checkbox" checked={selectedSections.includes(item.value)} onChange={(event) => setSelectedSections((current) => event.target.checked ? [...current, item.value] : current.filter((value) => value !== item.value))} />{item.label}</label>)}</fieldset>}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="modal-actions"><Btn kind="outline" onClick={() => setOpen(false)} disabled={loading}>Batal</Btn><Btn kind="primary" onClick={download} disabled={loading || (format === 'zip' && sectionOptions.length > 0 && !selectedSections.length)}>{loading ? 'Menyiapkan…' : 'Unduh'}</Btn></div>
      </section>
    </div>}
  </>;
}
