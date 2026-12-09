import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonBody } from '../../api.js';
import { Heading, Btn, Panel, Pill } from '../../components/ui.jsx';
import { Icon } from '../../components/Icon.jsx';

const localDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const versionText = (item) => `v${item.version}`;

export function RulesPage({ onToast }) {
  const [items, setItems] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [effectiveFrom, setEffectiveFrom] = useState(localDate);
  const [json, setJson] = useState('{}');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const selected = items.find((item) => item.id === selectedId) || null;

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await api('/api/admin/rule-versions');
      setItems(result.items || []);
      if (!selectedId && result.items?.length) setSelectedId(result.items[0].id);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [selectedId]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (creating) return;
    if (!selected) { setJson('{}'); return; }
    setJson(JSON.stringify(selected.config_json, null, 2));
    setEffectiveFrom(String(selected.effective_from).slice(0, 10));
  }, [selected, creating]);

  const activeId = useMemo(() => {
    const today = localDate();
    return items.filter((item) => String(item.effective_from).slice(0, 10) <= today)
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0]?.id;
  }, [items]);

  const startNew = () => {
    setError(''); setCreating(true); setSelectedId(null); setEffectiveFrom(localDate()); setJson('{}');
  };
  const selectVersion = (item) => { setCreating(false); setSelectedId(item.id); };
  const publish = async () => {
    setError('');
    let config;
    try { config = JSON.parse(json); }
    catch { setError('JSON tidak valid. Perbaiki format sebelum menerbitkan.'); return; }
    setSaving(true);
    try {
      const result = await api('/api/admin/rule-versions', { method: 'POST', body: jsonBody({ effective_from: effectiveFrom, config_json: config }) });
      setItems((versions) => [result.item, ...versions]); setSelectedId(result.item.id); setCreating(false);
      onToast(`${versionText(result.item)} diterbitkan dan tercatat di audit.`);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  return <>
    <Heading eyebrow="KONFIGURASI SISTEM" title="Versi Aturan Rumus"
      description="Aturan tersimpan di server sebagai versi tetap. Perubahan harus diterbitkan sebagai versi baru."
      action={<Btn kind="primary" onClick={startNew}><Icon name="plus" size={17} /> Versi Baru</Btn>} />
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="rules-layout">
      <Panel title="Riwayat Versi" subtitle="Versi yang diterbitkan tidak dapat diedit atau dihapus.">
        <div className="version-list">
          {items.map((item) => {
            const status = item.id === activeId ? 'Aktif' : String(item.effective_from).slice(0, 10) > localDate() ? 'Terjadwal' : 'Arsip';
            return <button className={`version-item ${selectedId === item.id && !creating ? 'selected' : ''}`}
              onClick={() => selectVersion(item)} key={item.id}>
              <span className="version-top"><b>{versionText(item)}</b><Pill tone={status === 'Aktif' ? 'green' : status === 'Terjadwal' ? 'amber' : 'muted'}>{status}</Pill></span>
              <small>Kode aturan: {item.code}</small>
              <small>Berlaku mulai: {String(item.effective_from).slice(0, 10)}</small>
            </button>;
          })}
          {!loading && items.length === 0 && <p className="empty-state">Belum ada aturan diterbitkan.</p>}
          {loading && <p className="empty-state">Memuat versi aturan…</p>}
        </div>
      </Panel>
      <Panel title={creating ? 'Terbitkan Versi Baru' : `Konfigurasi JSON · ${selected ? versionText(selected) : '—'}`}
        subtitle={creating ? 'Server akan memeriksa struktur aturan dan menyimpannya sebagai versi immutable.' : 'Konfigurasi versi tersimpan di database.'}
        action={<Pill tone={creating ? 'amber' : 'green'}>{creating ? <><Icon name="pencil" size={15} /> Draf baru</> : <><Icon name="shield" size={15} /> Immutable</>}</Pill>}>
        <div className="rule-info">
          <b><Icon name="info" size={16} /> Gunakan aturan yang sudah disetujui</b>
          <span>Ambang kategori BMI, metode dan threshold anomali, bobot risiko, kebijakan indikator kosong, kategori prioritas, dan SLA harus berasal dari persetujuan Petugas Gizi/Pembimbing. Nilai asumsi tidak dipasang sebagai default.</span>
        </div>
        {creating && <label className="editor-label">Mulai berlaku<input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} /></label>}
        <label className="editor-label">Parameter aturan (JSON)
          <textarea className="code-editor" spellCheck="false" value={json} onChange={(e) => setJson(e.target.value)} disabled={!creating} />
        </label>
        {creating && <div className="editor-foot">
          <span><Icon name="info" size={16} /> Versi yang diterbitkan tidak dapat diubah. Koreksi dilakukan melalui versi baru.</span>
          <Btn kind="primary" onClick={publish} disabled={saving}>{saving ? 'Menerbitkan…' : 'Terbitkan Aturan'}</Btn>
        </div>}
      </Panel>
    </div>
  </>;
}
