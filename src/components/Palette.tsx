import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';
import { titleKey } from '../lib/progress.ts';
import { history, useStore } from '../lib/store.ts';
import { Art, titlePath } from './Cards.tsx';
import { Dialog } from './Dialog.tsx';

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function Palette({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const listId = useId();
  const recent = Object.values(useStore(history)).sort((a, b) => b.at - a.at).slice(0, 5).map((e) => e.card);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const typed = text.trim();
  const q = useDebounced(typed, 250);
  const enabled = q.length >= 2;
  const { data, isFetching, error } = useQuery({ queryKey: ['search', q.toLowerCase(), lang], queryFn: ({ signal }) => api.search(q, lang, signal), enabled });
  const found = data ? [...data.free, ...data.screen.slice(0, 6), ...data.anime.slice(0, 6)].slice(0, 9) : [];
  const items = typed ? (enabled ? found : []) : recent;
  const showAll = !!typed && enabled && found.length > 0;
  const total = items.length + (showAll ? 1 : 0);
  useEffect(() => setActive(0), [q]);

  const go = (path: string): void => { onClose(); void navigate(path); };
  const choose = (i: number): void => {
    const c = items[i];
    if (c) go(titlePath(c));
    else if (typed) go(`/search?q=${encodeURIComponent(typed)}`);
  };
  const status = error ? t('errorTitle') : typed.length === 1 ? t('searchStart') : enabled && !isFetching && data && !found.length ? t('searchEmpty', { q }) : '';

  return (
    <Dialog label={t('search')} className="palette" onClose={onClose}>
      <div className="palette-input">
        <MagnifyingGlassIcon size={20} aria-hidden />
        <input autoFocus type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('searchHint')} aria-label={t('searchHint')}
          role="combobox" aria-expanded={total > 0} aria-controls={listId} aria-activedescendant={total ? `${listId}-${active}` : undefined}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (total) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : total - 1)) % total);
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              // Results for an older query must not be opened by a fast Enter.
              if (typed && typed !== q) go(`/search?q=${encodeURIComponent(typed)}`);
              else if (total || typed.length >= 2) choose(total ? active : items.length);
            }
          }} />
      </div>
      {!typed && recent.length > 0 && <p className="palette-label">{t('recent')}</p>}
      <div id={listId} role="listbox" aria-label={t('search')} className={isFetching ? 'palette-list is-busy' : 'palette-list'}>
        {items.map((c, i) => (
          <button key={titleKey(c)} id={`${listId}-${i}`} role="option" aria-selected={i === active} tabIndex={-1} onPointerMove={() => setActive(i)} onClick={() => choose(i)}>
            <Art src={c.poster} title="" /><span><strong>{c.title}</strong><small>{t(c.kind)}{c.year ? `, ${c.year}` : ''}</small></span>
          </button>
        ))}
        {showAll && (
          <button id={`${listId}-${items.length}`} role="option" aria-selected={active === items.length} tabIndex={-1} onPointerMove={() => setActive(items.length)} onClick={() => choose(items.length)}>
            <span><strong>{t('searchAll')}</strong></span>
          </button>
        )}
      </div>
      <p className="palette-label" role="status">{status}</p>
    </Dialog>
  );
}
