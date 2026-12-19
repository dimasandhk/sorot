import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import type { Kind } from '../../shared/types.ts';
import { Grid } from '../components/Cards.tsx';
import { ErrorState, Message, SkeletonGrid } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { useI18n, type Key } from '../lib/i18n.ts';
import { titleKey } from '../lib/progress.ts';

const CATS: Record<Kind, [string, Key][]> = {
  free: [['', 'cat.picked'], ['newest', 'cat.newest'], ['oldest', 'cat.oldest'], ['az', 'cat.az']],
  movie: [['', 'cat.popular'], ['now', 'cat.now.movie'], ['top', 'cat.top'], ['soon', 'cat.soon']],
  tv: [['', 'cat.popular'], ['now', 'cat.now.tv'], ['top', 'cat.top'], ['today', 'cat.today']],
  anime: [['', 'cat.trending'], ['popular', 'cat.popular'], ['top', 'cat.top'], ['loved', 'cat.loved']],
};
// Country choices for the discover filters.
const COUNTRIES = ['ID', 'US', 'KR', 'JP', 'CN', 'TW', 'HK', 'TH', 'PH', 'MY', 'IN', 'GB', 'FR', 'ES', 'DE', 'IT', 'TR', 'MX', 'BR', 'AU', 'CA'];
const ANIME_COUNTRIES = ['JP', 'CN', 'KR', 'TW'];
const DECADES = [2010, 2000, 1960, 1950, 1940, 1930, 1920, 1900];
const FILTERS = ['cat', 'country', 'year', 'genre', 'provider'] as const;

export function Browse() {
  const { t, lang, locale } = useI18n();
  const kind = useLocation().pathname.split('/')[1] as Kind;
  const [params, setParams] = useSearchParams();
  // The address is the only place filters live, so every view can be shared.
  const active: Record<string, string> = Object.fromEntries(FILTERS.flatMap((f) => { const v = params.get(f); return v ? [[f, v]] : []; }));
  const set = (name: string, value: string): void => {
    setParams((p) => { if (value) p.set(name, value); else p.delete(name); return p; }, { replace: true, preventScrollReset: true });
  };

  const filters = useQuery({ queryKey: ['filters', kind, lang], queryFn: ({ signal }) => api.filters(kind, lang, signal), staleTime: Infinity });
  const q = useInfiniteQuery({
    queryKey: ['browse', kind, active, lang],
    queryFn: ({ pageParam, signal }) => api.browse(kind, active, pageParam, lang, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
  // Popularity shifts between requests, so the same title can appear on two pages.
  const items = [...new Map((q.data?.pages ?? []).flatMap((p) => p.items).map((c) => [titleKey(c), c])).values()];

  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetching, isError, fetchNextPage } = q;
  useEffect(() => {
    if (!hasNextPage || isFetching || isError || !end.current) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) void fetchNextPage(); }, { rootMargin: '600px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [hasNextPage, isFetching, isError, fetchNextPage, items.length]);

  const names = new Intl.DisplayNames([locale], { type: 'region' });
  const thisYear = new Date().getFullYear();
  const years: [string, string][] = kind === 'free' ? DECADES.map((y) => [String(y), `${y}s`]) : Array.from({ length: thisYear + 2 - 1960 }, (_, i) => [String(thisYear + 1 - i), String(thisYear + 1 - i)]);
  const select = (name: string, label: string, options: (readonly [string, string])[]) => options.length > 0 && (
    <label className="field"><span>{label}</span>
      <select value={active[name] ?? ''} onChange={(e) => set(name, e.target.value)}><option value="">{t('all')}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  );
  const narrowed = Object.keys(active).some((k) => k !== 'cat');
  const needsKey = q.isError && !items.length;
  return (
    <div className="page">
      <title>{`${t(kind)} | Sorot`}</title>
      <h1>{t(kind)}</h1>
      {!needsKey && <>
        <div className="tabs">{CATS[kind].map(([v, k]) => <button key={v} aria-pressed={(active.cat ?? '') === v} onClick={() => set('cat', v)}>{t(k)}</button>)}</div>
        <div className="filters">
          {select('genre', t('genre'), (filters.data?.genres ?? []).map((g) => [g.id, g.name] as const))}
          {kind !== 'free' && select('country', t('country'), (kind === 'anime' ? ANIME_COUNTRIES : COUNTRIES).map((c) => [c, names.of(c) ?? c] as const))}
          {select('year', t(kind === 'free' ? 'decade' : 'year'), years)}
          {select('provider', t('service'), (filters.data?.providers ?? []).map((p) => [p.id, p.name] as const))}
          {narrowed && <button className="btn" onClick={() => setParams(active.cat ? { cat: active.cat } : {}, { replace: true })}>{t('clear')}</button>}
        </div>
      </>}
      {q.isPending ? <SkeletonGrid /> : needsKey ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : !items.length ? <Message title={t('noResults')} body={t('noResultsBody')} /> : <Grid items={items} />}
      <div ref={end} className="grid-end">
        {hasNextPage && items.length > 0 && <button className="btn" disabled={q.isFetchingNextPage} onClick={() => void fetchNextPage()}>{t(q.isFetchNextPageError ? 'retry' : 'loadMore')}</button>}
      </div>
    </div>
  );
}
