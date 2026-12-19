import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Grid } from '../components/Cards.tsx';
import { useDebounced } from '../components/Palette.tsx';
import { ErrorState, Message, SkeletonGrid } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';

export function Search() {
  const { t, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const inUrl = params.get('q') ?? '';
  const [text, setText] = useState(inUrl);
  const q = useDebounced(text.trim(), 350);

  // Typing updates the address. Changing the address (back button, palette) updates the box.
  const written = useRef(inUrl);
  useEffect(() => {
    if (inUrl !== written.current) { written.current = inUrl; setText(inUrl); }
  }, [inUrl]);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setParams(q ? { q } : {}, { replace: true });
  }, [q, setParams]);

  const enabled = q.length >= 2;
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['search', q.toLowerCase(), lang], queryFn: ({ signal }) => api.search(q, lang, signal), enabled });
  const groups = data ? ([
    ['free', data.free],
    ['movie', data.screen.filter((c) => c.kind === 'movie')],
    ['tv', data.screen.filter((c) => c.kind === 'tv')],
    ['anime', data.anime],
  ] as const).filter(([, items]) => items.length) : [];
  return (
    <div className="page">
      <title>{`${t('search')} | Sorot`}</title>
      <h1>{t('search')}</h1>
      <label className="field field-wide"><span>{t('searchHint')}</span><input type="search" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {!enabled ? <p className="muted">{t('searchStart')}</p> : error ? <ErrorState error={error} retry={() => void refetch()} /> : isPending ? <SkeletonGrid count={12} /> : (
        <>
          {data.failed.length > 0 && <p className="notice" role="status">{t('failed', { x: data.failed.join(', ') })}</p>}
          {groups.length === 0 ? <Message title={t('searchEmpty', { q })} body={t('searchEmptyBody')} /> : groups.map(([k, items]) => <section key={k} className="section"><h2>{t(k)}</h2><Grid items={items} /></section>)}
        </>
      )}
    </div>
  );
}
