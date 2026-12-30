import { EyeIcon, EyeSlashIcon, LockKeyIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attemptsLeft, banLeft, BAN_STORAGE_KEY, clearBan, isBanned, readBan, recordFailure, writeBan, type BanState } from '../lib/fail2ban.ts';
import { checkPassword, unlockGate, type GateConfig } from '../lib/gate.ts';
import { clock, useI18n } from '../lib/i18n.ts';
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
  const [ban, setBan] = useState<BanState>(() => readBan());
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<HTMLInputElement>(null);
  const wasBanned = useRef(false);
  const banned = isBanned(ban, now);
  const left = attemptsLeft(ban, now);
  const wait = banLeft(ban, now);

  // Count down while banned, then give the input back with a clean slate.
  useEffect(() => {
    if (!banned) return;
    wasBanned.current = true;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [banned]);
  useEffect(() => {
    if (banned) return;
    if (wasBanned.current) {
      wasBanned.current = false;
      setWrong(false);
      setPassword('');
    }
    input.current?.focus();
  }, [banned]);

  // Another tab may record a failure or unlock the site.
  useEffect(() => {
    const sync = (e: StorageEvent): void => {
      if (e.key !== null && e.key !== BAN_STORAGE_KEY) return;
      setBan(readBan());
      setNow(Date.now());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const at = Date.now();
    if (busy || !password || isBanned(ban, at)) return;
    setBusy(true);
    setWrong(false);
    const ok = await checkPassword(password, config);
    if (ok) {
      clearBan();
      unlockGate(remember);
      onUnlock();
      return;
    }
    const when = Date.now();
    const next = recordFailure(ban, when);
    writeBan(next);
    setBan(next);
    setNow(when);
    setBusy(false);
    setWrong(true);
    if (!isBanned(next, when)) input.current?.select();
  };

  const message = banned
    ? t('gateBanned', { time: clock(Math.ceil(wait / 1000)) })
    : wrong ? t('gateAttemptsLeft', { n: left }) : '';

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
            <input ref={input} id="gate-password" type={show ? 'text' : 'password'} value={password} autoComplete="current-password" disabled={banned}
              onChange={(e) => { setPassword(e.target.value); setWrong(false); }} aria-invalid={wrong || banned || undefined} aria-describedby={message ? 'gate-error' : undefined} />
            <button type="button" className="icon-btn" disabled={banned} onClick={() => setShow((s) => !s)} aria-label={t(show ? 'gateHide' : 'gateShow')} aria-pressed={show}>
              {show ? <EyeSlashIcon size={20} /> : <EyeIcon size={20} />}
            </button>
          </span>
        </label>
        {message && <p id="gate-error" className="gate-error" role={banned ? 'status' : 'alert'}>{message}</p>}
        <label className="check gate-remember"><input type="checkbox" checked={remember} disabled={banned} onChange={(e) => setRemember(e.target.checked)} />{t('gateRemember')}</label>
        <button type="submit" className="btn btn-primary" disabled={busy || banned || !password}>{busy ? t('gateChecking') : t('gateUnlock')}</button>
        <p className="gate-note">{t('gateNote')}</p>
      </form>
    </main>
  );
}
