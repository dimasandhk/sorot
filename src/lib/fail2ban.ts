// Tiny client-side fail2ban for the password gate. After FAIL2BAN.maxAttempts
// wrong passwords inside the window, this browser is locked for the ban time.
// Kept in localStorage, so reloading or reopening the tab does not reset it;
// clearing site data does. No library: npm's fail2ban packages talk to a server.

export interface BanState {
  /** Wrong attempts in the current window. */
  failures: number;
  /** Start of the current window, 0 when none is open. */
  firstFailAt: number;
  /** Timestamp until which attempts are refused, 0 when not banned. */
  bannedUntil: number;
}

export interface BanRules {
  /** Wrong attempts allowed before a ban. */
  maxAttempts: number;
  /** Failures older than this do not count together. */
  windowMs: number;
  /** How long a ban lasts. */
  banMs: number;
}

export const FAIL2BAN: BanRules = {
  maxAttempts: 5,
  windowMs: 10 * 60_000,
  banMs: 10 * 60_000,
};

export const NO_BAN: Readonly<BanState> = Object.freeze({ failures: 0, firstFailAt: 0, bannedUntil: 0 });

export const isBanned = (s: BanState, now: number): boolean => s.bannedUntil > now;
export const banLeft = (s: BanState, now: number): number => Math.max(0, s.bannedUntil - now);

/** Tries left before a ban; an expired window counts as a fresh start. */
export function attemptsLeft(s: BanState, now: number, rules: BanRules = FAIL2BAN): number {
  if (isBanned(s, now)) return 0;
  const open = s.firstFailAt > 0 && now - s.firstFailAt < rules.windowMs;
  return Math.max(0, rules.maxAttempts - (open ? s.failures : 0));
}

/** Records one wrong password. A ban starts when the last try is used up. */
export function recordFailure(s: BanState, now: number, rules: BanRules = FAIL2BAN): BanState {
  if (isBanned(s, now)) return s;
  const open = s.firstFailAt > 0 && now - s.firstFailAt < rules.windowMs;
  const failures = (open ? s.failures : 0) + 1;
  if (failures >= rules.maxAttempts) return { failures: 0, firstFailAt: 0, bannedUntil: now + rules.banMs };
  return { failures, firstFailAt: open ? s.firstFailAt : now, bannedUntil: 0 };
}

export const BAN_STORAGE_KEY = 'sorot:gate:ban';

function clean(raw: unknown): BanState {
  if (!raw || typeof raw !== 'object') return { ...NO_BAN };
  const r = raw as Partial<BanState>;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return { failures: n(r.failures), firstFailAt: n(r.firstFailAt), bannedUntil: n(r.bannedUntil) };
}

export function readBan(): BanState {
  try {
    return clean(JSON.parse(localStorage.getItem(BAN_STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...NO_BAN };
  }
}

export function writeBan(s: BanState): void {
  try {
    if (s.failures === 0 && s.firstFailAt === 0 && s.bannedUntil === 0) localStorage.removeItem(BAN_STORAGE_KEY);
    else localStorage.setItem(BAN_STORAGE_KEY, JSON.stringify(s));
  } catch { /* storage blocked: the gate keeps its copy in memory */ }
}

export const clearBan = (): void => writeBan({ ...NO_BAN });
