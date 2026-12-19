import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.ts';

export function Message({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return <div className="message"><h2>{title}</h2>{body && <p>{body}</p>}{children && <div className="actions">{children}</div>}</div>;
}

export function KeyNotice() {
  const { t } = useI18n();
  return <Message title={t('noKeyTitle')} body={t('noKeyBody')}><Link className="btn btn-primary" to="/settings#tmdb">{t('noKeyAction')}</Link></Message>;
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useI18n();
  const client = useQueryClient();
  if (error instanceof ApiError && error.code === 'tmdb_key_missing') return <KeyNotice />;
  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return <NotFound />;
  const body = error instanceof ApiError && error.code !== 'offline' ? error.message : t('offline');
  return <div role="alert"><Message title={t('errorTitle')} body={body}><button className="btn btn-primary" onClick={retry ?? (() => void client.refetchQueries({ type: 'active' }))}>{t('retry')}</button></Message></div>;
}

export function NotFound() {
  const { t } = useI18n();
  return <div className="page"><title>{`${t('notFound')} | Sorot`}</title><Message title={t('notFound')} body={t('notFoundBody')}><Link className="btn btn-primary" to="/">{t('goHome')}</Link></Message></div>;
}

export function SkeletonGrid({ count = 18 }: { count?: number }) {
  return <div className="grid" aria-hidden>{Array.from({ length: count }, (_, i) => <div key={i}><div className="skeleton poster" /><div className="skeleton line" /></div>)}</div>;
}

export function Skeleton() {
  return <div className="page" aria-busy="true"><div className="skeleton hero-skeleton" /><SkeletonGrid count={6} /></div>;
}
