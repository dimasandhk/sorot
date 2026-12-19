import { DownloadSimpleIcon, LockKeyIcon, UploadSimpleIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { api } from '../lib/api.ts';
import { GATE, lockGate } from '../lib/gate.ts';
import { useI18n } from '../lib/i18n.ts';
import { ACCENTS, exportBackup, history, importBackup, list, setSetting, settings, useStore } from '../lib/store.ts';
import { ConfirmButton } from './Library.tsx';

function Pick<V extends string>({ label, value, options, onPick }: { label: string; value: V; options: [V, ReactNode][]; onPick: (v: V) => void }) {
  return (
    <fieldset className="pick">
      <legend>{label}</legend>
      <div className="tabs">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{l}</button>)}</div>
    </fieldset>
  );
}

export function Settings() {
  const { t } = useI18n();
  const s = useStore(settings);
  const { data: status } = useQuery({ queryKey: ['status'], queryFn: ({ signal }) => api.status(signal), staleTime: 0 });
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const download = (): void => {
    const url = URL.createObjectURL(new Blob([exportBackup()], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `sorot-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const restore = async (file: File): Promise<void> => {
    try {
      const r = importBackup(await file.text());
      setNote({ text: t('imported', { a: r.titles, b: r.saved }) });
    } catch {
      setNote({ text: t('importBad'), bad: true });
    }
  };
  return (
    <div className="page settings">
      <title>{`${t('settings')} | Sorot`}</title>
      <h1>{t('settings')}</h1>
      <section>
        <h2>{t('display')}</h2>
        <Pick label={t('language')} value={s.lang} options={[['id', 'Bahasa Indonesia'], ['en', 'English']]} onPick={(lang) => setSetting({ lang })} />
        <Pick label={t('theme')} value={s.theme} options={(['dark', 'light', 'system'] as const).map((v) => [v, t(`theme.${v}`)])} onPick={(theme) => setSetting({ theme })} />
        <Pick label={t('accent')} value={s.accent} options={ACCENTS.map((v) => [v, <><i className="swatch" data-accent={v} />{t(`accent.${v}`)}</>])} onPick={(accent) => setSetting({ accent })} />
      </section>
      <section>
        <h2>{t('playback')}</h2>
        <label className="check"><input type="checkbox" checked={s.autoNext} onChange={(e) => setSetting({ autoNext: e.target.checked })} />{t('autoNext')}</label>
        <label className="field"><span>{t('subtitleSize')}: {Math.round(s.subtitleSize * 100)}%</span><input type="range" min={0.7} max={2} step={0.1} value={s.subtitleSize} onChange={(e) => setSetting({ subtitleSize: Number(e.target.value) })} /></label>
      </section>
      <section id="tmdb">
        <h2>{t('connection')}</h2>
        <p>{status ? t(status.tmdbMode === 'key' ? 'keyOn' : status.tmdbMode === 'proxy' ? 'proxyOn' : 'keyOff') : '...'}</p>
        {status && <p className="muted">{t(status.embed ? 'embedOn' : 'embedOff')}</p>}
      </section>
      {GATE && (
        <section>
          <h2>{t('access')}</h2>
          <p className="muted">{t('accessBody')}</p>
          <button className="btn" onClick={() => { lockGate(); location.reload(); }}><LockKeyIcon size={18} />{t('lockNow')}</button>
        </section>
      )}
      <section>
        <h2>{t('data')}</h2>
        <p>{t('dataBody')}</p>
        <div className="actions">
          <button className="btn" onClick={download}><DownloadSimpleIcon size={18} />{t('export')}</button>
          <label className="btn"><UploadSimpleIcon size={18} />{t('import')}<input className="sr-only" type="file" accept="application/json,.json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ''; }} /></label>
          <ConfirmButton label={t('clearData')} onConfirm={() => { history.set({}); list.set([]); setNote({ text: t('cleared') }); }} />
        </div>
        <p role="status" className={note?.bad ? 'bad' : 'muted'}>{note?.text}</p>
      </section>
    </div>
  );
}
