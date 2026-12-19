import { EyeIcon, EyeSlashIcon, LockKeyIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { checkPassword, unlockGate, type GateConfig } from '../lib/gate.ts';
import { useI18n } from '../lib/i18n.ts';
import { useAppearance } from '../lib/theme.ts';

/** Shown instead of the app until the password matches the hash in this build. */
export function Gate({ config, onUnlock }: { config: GateConfig; onUnlock: () => void }) {
  const { t } = useI18n();
  useAppearance();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setWrong(false);
    const ok = await checkPassword(password, config);
    if (ok) {
      unlockGate(remember);
      onUnlock();
    } else {
      setBusy(false);
      setWrong(true);
      input.current?.select();
    }
  };

  return (
    <main className="gate">
      <title>{`${t('gateTitle')} | Sorot`}</title>
      <form className="gate-card" onSubmit={(e) => void submit(e)}>
        <div className="gate-brand"><img src="/icon.svg" alt="" width={28} height={28} /><span>Sorot</span></div>
        <div className="gate-icon" aria-hidden><LockKeyIcon size={26} weight="fill" /></div>
        <div>
          <h1>{t('gateTitle')}</h1>
          <p>{t('gateBody')}</p>
        </div>
        <label className="field" htmlFor="gate-password">
          <span>{t('gatePassword')}</span>
          <span className="gate-pass">
            <input ref={input} id="gate-password" type={show ? 'text' : 'password'} value={password} autoComplete="current-password"
              onChange={(e) => { setPassword(e.target.value); setWrong(false); }} aria-invalid={wrong || undefined} aria-describedby={wrong ? 'gate-error' : undefined} />
            <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={t(show ? 'gateHide' : 'gateShow')} aria-pressed={show}>
              {show ? <EyeSlashIcon size={20} /> : <EyeIcon size={20} />}
            </button>
          </span>
        </label>
        {wrong && <p id="gate-error" className="gate-error" role="alert">{t('gateWrong')}</p>}
        <label className="check gate-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t('gateRemember')}</label>
        <button type="submit" className="btn btn-primary" disabled={busy || !password}>{busy ? t('gateChecking') : t('gateUnlock')}</button>
        <p className="gate-note">{t('gateNote')}</p>
      </form>
    </main>
  );
}
