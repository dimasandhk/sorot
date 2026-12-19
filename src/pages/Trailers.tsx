import { PlayIcon } from '@phosphor-icons/react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Trailer } from '../../shared/types.ts';
import { Art, titlePath } from '../components/Cards.tsx';
import { TrailerDialog } from '../components/Dialog.tsx';
import { ErrorState } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';

export function Trailers() {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<Trailer | null>(null);
  const q = useInfiniteQuery({
    queryKey: ['trailers', lang],
    queryFn: ({ pageParam, signal }) => api.trailers(pageParam, lang, signal),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.length && all.length < 20 ? all.length + 1 : undefined),
  });
  const items = [...new Map((q.data?.pages ?? []).flat().map((x) => [x.youtube, x])).values()];
  return (
    <div className="page">
      <title>{`${t('trailers')} | Sorot`}</title>
      <h1>{t('trailers')}</h1>
      <p className="lead">{t('trailersBody')}</p>
      {q.isError && !items.length ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : (
        <div className="trailers">
          {q.isPending ? Array.from({ length: 9 }, (_, i) => <div key={i} className="skeleton wide" />) : items.map((x) => (
            <article key={x.youtube}>
              <button onClick={() => setOpen(x)} aria-label={`${t('play')}: ${x.card.title}`}>
                <Art src={x.card.backdrop ?? x.card.poster} title={x.card.title} wide />
                <span className="trailer-play"><PlayIcon weight="fill" size={22} /></span>
              </button>
              <Link to={titlePath(x.card)}>{x.card.title}</Link>
              <small>{t(x.card.kind)}{x.card.year ? `, ${x.card.year}` : ''}</small>
            </article>
          ))}
        </div>
      )}
      {q.hasNextPage && <div className="grid-end"><button className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{t('loadMore')}</button></div>}
      {open && <TrailerDialog youtube={open.youtube} title={`${t('trailer')}: ${open.card.title}`} onClose={() => setOpen(null)} />}
    </div>
  );
}
