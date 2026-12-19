import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Art, titlePath } from '../components/Cards.tsx';
import { ErrorState, Message } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';

/** Local midnight, in seconds, so the days match the visitor's clock. */
const startOfDay = (offset: number): number => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime() / 1000;
};

export function Calendar() {
  const { t, locale } = useI18n();
  const [day, setDay] = useState(0);
  const from = startOfDay(0);
  const { data, error, refetch } = useQuery({ queryKey: ['calendar', from], queryFn: ({ signal }) => api.calendar(from, signal) });
  const items = data?.filter((a) => a.at >= startOfDay(day) && a.at < startOfDay(day + 1));
  const dayName = (i: number): string => (i === 0 ? t('today') : new Date(startOfDay(i) * 1000).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' }));
  return (
    <div className="page">
      <title>{`${t('calendar')} | Sorot`}</title>
      <h1>{t('calendar')}</h1>
      <p className="lead">{t('calendarBody')}</p>
      <div className="tabs">{Array.from({ length: 7 }, (_, i) => <button key={i} aria-pressed={day === i} onClick={() => setDay(i)}>{dayName(i)}</button>)}</div>
      {error && !data ? <ErrorState error={error} retry={() => void refetch()} />
        : !items ? <div className="airings" aria-hidden>{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton airing-skeleton" />)}</div>
        : items.length === 0 ? <Message title={t('nothingToday')} /> : (
          <div className="airings">
            {items.map((a) => (
              <Link key={`${a.card.id}-${a.episode}`} to={titlePath(a.card)} className="airing">
                <time className="tabular" dateTime={new Date(a.at * 1000).toISOString()}>{new Date(a.at * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</time>
                <Art src={a.card.poster} title="" />
                <span><strong>{a.card.title}</strong><small>{t('episodeN', { n: a.episode })}</small></span>
              </Link>
            ))}
          </div>
        )}
    </div>
  );
}
