import { XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n.ts';

/** Native <dialog>: the browser handles focus, Escape and the backdrop. Mount it to open it. */
export function Dialog({ label, className = '', onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={className} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-body">
        {children}
        <button className="icon-btn dialog-close" onClick={onClose} aria-label={t('close')}><XIcon size={20} /></button>
      </div>
    </dialog>
  );
}

export function TrailerDialog({ youtube, title, onClose }: { youtube: string; title: string; onClose: () => void }) {
  return (
    <Dialog label={title} className="dialog-video" onClose={onClose}>
      <iframe src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtube)}?autoplay=1&rel=0`} title={title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
    </Dialog>
  );
}
