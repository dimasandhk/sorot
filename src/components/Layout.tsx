import { BookmarkSimpleIcon, CalendarBlankIcon, ClockCounterClockwiseIcon, CodeIcon, FilmSlateIcon, FilmStripIcon, GearSixIcon, HouseIcon, ListIcon, MagnifyingGlassIcon, SparkleIcon, TelevisionIcon, YoutubeLogoIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useNavigation, useRouteError } from 'react-router';
import { useI18n } from '../lib/i18n.ts';
import { useAppearance } from '../lib/theme.ts';
import { Dialog } from './Dialog.tsx';
import { Palette } from './Palette.tsx';
import { Message } from './States.tsx';

const MAIN = [['/free', 'free', FilmStripIcon], ['/movie', 'movie', FilmSlateIcon], ['/tv', 'tv', TelevisionIcon], ['/anime', 'anime', SparkleIcon], ['/trailers', 'trailers', YoutubeLogoIcon], ['/calendar', 'calendar', CalendarBlankIcon]] as const;
const PERSONAL = [['/list', 'list', BookmarkSimpleIcon], ['/history', 'history', ClockCounterClockwiseIcon], ['/settings', 'settings', GearSixIcon], ['/embed-builder', 'embed', CodeIcon]] as const;
const TABS = [['/', 'home', HouseIcon], ['/free', 'free', FilmStripIcon]] as const;

export function Layout() {
  useAppearance();
  const { t } = useI18n();
  const busy = useNavigation().state !== 'idle';
  const [open, setOpen] = useState<'search' | 'menu' | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        setOpen((o) => (o === 'search' ? null : 'search'));
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <a className="skip-link" href="#main">{t('skip')}</a>
      <header className="topbar">
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width={26} height={26} />Sorot</Link>
        <nav className="topnav" aria-label={t('menu')}>{MAIN.map(([to, key]) => <NavLink key={to} to={to}>{t(key)}</NavLink>)}</nav>
        <button className="search-btn" onClick={() => setOpen('search')} aria-keyshortcuts="Control+K"><MagnifyingGlassIcon size={18} aria-hidden /><span>{t('search')}</span><kbd>Ctrl K</kbd></button>
        {PERSONAL.slice(0, 3).map(([to, key, Icon]) => <NavLink key={to} to={to} className="icon-btn top-personal" aria-label={t(key)} title={t(key)}><Icon size={21} /></NavLink>)}
        {busy && <span className="route-progress" />}
      </header>
      <main id="main" tabIndex={-1}><Outlet /></main>
      <footer className="footer">
        <nav aria-label="Footer">{PERSONAL.map(([to, key]) => <Link key={to} to={to}>{t(key)}</Link>)}</nav>
        <p>Data: <a href="https://www.themoviedb.org">TMDB</a>, <a href="https://anilist.co">AniList</a>, <a href="https://archive.org">Internet Archive</a>, <a href="https://www.wikipedia.org">Wikipedia</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </footer>
      <nav className="tabbar" aria-label={t('menu')}>
        {TABS.map(([to, key, Icon]) => <NavLink key={to} to={to} end={to === '/'}><Icon size={22} /><span>{t(key)}</span></NavLink>)}
        <button onClick={() => setOpen('search')}><MagnifyingGlassIcon size={22} /><span>{t('search')}</span></button>
        <NavLink to="/list"><BookmarkSimpleIcon size={22} /><span>{t('list')}</span></NavLink>
        <button onClick={() => setOpen('menu')}><ListIcon size={22} /><span>{t('more')}</span></button>
      </nav>
      {open === 'search' && <Palette onClose={() => setOpen(null)} />}
      {open === 'menu' && (
        <Dialog label={t('menu')} className="sheet" onClose={() => setOpen(null)}>
          <nav>{[...MAIN.slice(1), ...PERSONAL.slice(1)].map(([to, key, Icon]) => <Link key={to} to={to} onClick={() => setOpen(null)}><Icon size={22} />{t(key)}</Link>)}</nav>
        </Dialog>
      )}
      {/* Every first load has the key "default", so tell those apart by path. */}
      <ScrollRestoration getKey={(l) => (l.key === 'default' ? l.pathname : l.key)} />
    </>
  );
}

export function Crash() {
  useAppearance();
  const { t } = useI18n();
  const error = useRouteError();
  useEffect(() => console.error(error), [error]);
  return (
    <div className="page">
      <Message title={t('errorTitle')}><button className="btn btn-primary" onClick={() => location.reload()}>{t('retry')}</button><a className="btn" href="/">{t('goHome')}</a></Message>
    </div>
  );
}
