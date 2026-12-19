import { CaretLeftIcon, CaretRightIcon, StarIcon } from '@phosphor-icons/react';
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Card } from '../../shared/types.ts';
import { useI18n } from '../lib/i18n.ts';
import { titleKey } from '../lib/progress.ts';

export const titlePath = (c: { kind: string; id: string }): string => `/title/${c.kind}/${c.id}`;
export const watchPath = (c: { kind: string; id: string }, season?: number, episode?: number): string => `/watch/${c.kind}/${c.id}${episode !== undefined ? `/${season ?? 1}/${episode}` : ''}`;

/** An image that falls back to the title when it is missing or fails to load. */
export function Art({ src, title, wide, eager }: { src?: string; title: string; wide?: boolean; eager?: boolean }) {
  const [broken, setBroken] = useState<string>();
  return (
    <span className={`art ${wide ? 'art-wide' : ''}`}>
      {src && broken !== src ? <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(src)} /> : <span className="art-empty">{title}</span>}
    </span>
  );
}

interface TitleCardProps { card: Card; wide?: boolean; to?: string; note?: ReactNode; progress?: number; action?: ReactNode }
export function TitleCard({ card, wide, to, note, progress, action }: TitleCardProps) {
  return (
    <div className="card">
      <Link to={to ?? titlePath(card)}>
        <span className="card-art">
          <Art src={wide ? (card.backdrop ?? card.poster) : card.poster} title={card.title} wide={wide} />
          {progress !== undefined && <span className="card-progress" style={{ width: `${Math.max(2, Math.min(100, progress * 100))}%` }} />}
        </span>
        <span className="card-title">{card.title}</span>
        <span className="card-meta">
          {note ?? <>{card.year && <span>{card.year}</span>}{card.rating ? <span className="rating"><StarIcon weight="fill" size={12} aria-hidden />{card.rating.toFixed(1)}</span> : null}</>}
        </span>
      </Link>
      {action}
    </div>
  );
}

export function Grid({ items }: { items: Card[] }) {
  return <div className="grid">{items.map((c) => <TitleCard key={titleKey(c)} card={c} />)}</div>;
}

export function Rail({ title, more, wide, children }: { title: string; more?: string; wide?: boolean; children: ReactNode }) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const move = (dir: 1 | -1): void => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.current?.scrollBy({ left: dir * track.current.clientWidth * 0.85, behavior: calm ? 'auto' : 'smooth' });
  };
  return (
    <section className="rail">
      <header>
        <h2>{title}</h2>
        {more && <Link className="text-link" to={more} aria-label={`${t('seeAll')}: ${title}`}>{t('seeAll')}</Link>}
        <div className="rail-arrows" aria-hidden>
          <button tabIndex={-1} className="icon-btn" onClick={() => move(-1)}><CaretLeftIcon size={18} /></button>
          <button tabIndex={-1} className="icon-btn" onClick={() => move(1)}><CaretRightIcon size={18} /></button>
        </div>
      </header>
      <div ref={track} className={`rail-track ${wide ? 'rail-wide' : ''}`}>{children}</div>
    </section>
  );
}
