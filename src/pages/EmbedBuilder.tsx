import { CopyIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';

const COMMANDS: { action: string; value?: number }[] = [{ action: 'togglePlay' }, { action: 'seekBy', value: 30 }, { action: 'setSpeed', value: 1.5 }, { action: 'mute' }, { action: 'unmute' }, { action: 'restart' }];

export function EmbedBuilder() {
  const { t, lang } = useI18n();
  const { data } = useQuery({ queryKey: ['embed-titles', lang], queryFn: ({ signal }) => api.browse('free', { cat: 'az' }, 1, lang, signal) });
  const [id, setId] = useState('big-buck-bunny');
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);
  const [copied, setCopied] = useState(false);
  const [log, setLog] = useState<{ event: string; time: number }[]>([]);
  const frame = useRef<HTMLIFrameElement>(null);

  const q = new URLSearchParams({ ...(at > 0 ? { t: String(at) } : {}), ...(auto ? { autoplay: '1' } : {}) });
  const src = `${location.origin}/embed/free/${id}${q.size ? `?${q}` : ''}`;
  const code = `<iframe src="${src}" width="640" height="360" style="border:0" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;

  useEffect(() => {
    const listen = (e: MessageEvent): void => {
      if (e.source !== frame.current?.contentWindow || e.data?.source !== 'sorot') return;
      const item = { event: String(e.data.event), time: Number(e.data.state?.time ?? 0) };
      // timeupdate fires several times a second, so it updates one line in place.
      setLog((l) => (item.event === 'timeupdate' && l[0]?.event === 'timeupdate' ? [item, ...l.slice(1)] : [item, ...l].slice(0, 8)));
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const send = (msg: object): void => frame.current?.contentWindow?.postMessage({ target: 'sorot', ...msg }, location.origin);
  const copy = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(code); } catch { return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="page">
      <title>{`${t('embed')} | Sorot`}</title>
      <h1>{t('embedTitle')}</h1>
      <p className="lead">{t('embedBody')}</p>
      <div className="builder">
        <div className="builder-form">
          <label className="field"><span>{t('title')}</span><select value={id} onChange={(e) => { setId(e.target.value); setLog([]); }}>{(data?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <label className="field"><span>{t('startAt')}</span><input type="number" min={0} value={at} onChange={(e) => setAt(Math.max(0, Math.floor(Number(e.target.value)) || 0))} /></label>
          <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />{t('autoplay')}</label>
          <label className="field"><span>{t('code')}</span><textarea readOnly rows={6} value={code} onFocus={(e) => e.target.select()} /></label>
          <button className="btn btn-primary" onClick={() => void copy()}><CopyIcon size={18} /><span aria-live="polite">{t(copied ? 'copiedCode' : 'copy')}</span></button>
        </div>
        <div>
          <iframe ref={frame} key={src} src={src} title={t('preview')} allow="autoplay; fullscreen; picture-in-picture" />
          <h2>{t('control')}</h2>
          <div className="tabs">{COMMANDS.map((m) => <button key={m.action} onClick={() => send(m)}>{m.action}{m.value !== undefined && ` ${m.value}`}</button>)}</div>
          <h2>{t('events')}</h2>
          {log.length ? <ol className="events tabular">{log.map((l, i) => <li key={i}>{l.event} <span>{l.time.toFixed(1)} s</span></li>)}</ol> : <p className="muted">{t('noEvents')}</p>}
        </div>
      </div>
    </div>
  );
}
