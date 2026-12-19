import { TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { KINDS, type Kind } from '../../shared/types.ts';
import { TitleCard } from '../components/Cards.tsx';
import { Message } from '../components/States.tsx';
import { useI18n } from '../lib/i18n.ts';
import { titleKey } from '../lib/progress.ts';
import { history, list, removeHistory, toggleSaved, useStore } from '../lib/store.ts';
import { ContinueCard } from './Home.tsx';

/** Asks once more in place, instead of a browser popup. */
export function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className="btn" onClick={() => setAsking(true)}><TrashIcon size={18} />{label}</button>;
  return (
    <span className="actions">
      <button autoFocus className="btn btn-danger" onClick={() => { setAsking(false); onConfirm(); }}>{t('confirmClear')}</button>
      <button className="btn" onClick={() => setAsking(false)}>{t('cancel')}</button>
    </span>
  );
}

function RemoveButton({ title, onClick }: { title: string; onClick: () => void }) {
  const { t } = useI18n();
  return <button className="card-remove icon-btn" aria-label={`${t('remove')}: ${title}`} onClick={onClick}><TrashIcon size={16} /></button>;
}

export function MyList() {
  const { t } = useI18n();
  const items = useStore(list);
  const [picked, setPicked] = useState<Kind | null>(null);
  const kinds = KINDS.filter((k) => items.some((x) => x.card.kind === k));
  // Removing the last title of a kind also removes its tab, so fall back to all.
  const kind = picked && kinds.includes(picked) ? picked : null;
  const shown = kind ? items.filter((x) => x.card.kind === kind) : items;
  return (
    <div className="page">
      <title>{`${t('list')} | Sorot`}</title>
      <h1>{t('list')}</h1>
      {items.length === 0 ? <Message title={t('listEmpty')} body={t('listEmptyBody')}><Link className="btn btn-primary" to="/free">{t('browseFree')}</Link></Message> : (
        <>
          {kinds.length > 1 && <div className="tabs">{[null, ...kinds].map((k) => <button key={k ?? 'all'} aria-pressed={kind === k} onClick={() => setPicked(k)}>{t(k ?? 'all')}</button>)}</div>}
          <div className="grid">{shown.map(({ card }) => <TitleCard key={titleKey(card)} card={card} action={<RemoveButton title={card.title} onClick={() => toggleSaved(card)} />} />)}</div>
        </>
      )}
    </div>
  );
}

export function HistoryPage() {
  const { t } = useI18n();
  const items = Object.values(useStore(history)).sort((a, b) => b.at - a.at);
  return (
    <div className="page">
      <title>{`${t('history')} | Sorot`}</title>
      <header className="section-head"><h1>{t('history')}</h1>{items.length > 0 && <ConfirmButton label={t('clearAll')} onConfirm={() => history.set({})} />}</header>
      {items.length === 0
        ? <Message title={t('historyEmpty')} body={t('historyEmptyBody')}><Link className="btn btn-primary" to="/free">{t('browseFree')}</Link></Message>
        : <div className="grid grid-wide">{items.map((e) => <ContinueCard key={titleKey(e.card)} entry={e} action={<RemoveButton title={e.card.title} onClick={() => removeHistory(titleKey(e.card))} />} />)}</div>}
    </div>
  );
}
