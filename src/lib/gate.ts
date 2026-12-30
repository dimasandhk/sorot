// Optional client-side password gate. It keeps casual visitors out of the UI:
// only a PBKDF2 hash of the password is shipped, never the password itself.
// Someone who reads the bundle or sets the storage flag by hand can still get in.

export type GateEnv = Record<string, string | undefined>;

export interface GateConfig {
  /** Hex salt, 8 to 32 bytes, shared by every password. */
  salt: string;
  /** Base64url PBKDF2-HMAC-SHA256 hashes (32 bytes = 43 characters); any of them unlocks. */
  hashes: string[];
  iterations: number;
}

export const DEFAULT_ITERATIONS = 600_000;
const SESSION_KEY = 'sorot:gate';
const REMEMBER_MS = 30 * 864e5;

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^(?:[0-9a-fA-F]{2}){8,64}$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function base64url(bytes: Uint8Array): string {
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Reads VITE_APP_PASSWORD_HASH, _SALT and _ITERATIONS. HASH may hold several
 * comma-separated hashes, one per accepted password. Null when no gate is set.
 */
export function gateConfig(env: GateEnv | undefined): GateConfig | null {
  const salt = env?.VITE_APP_PASSWORD_SALT?.trim() ?? '';
  const hashes = (env?.VITE_APP_PASSWORD_HASH ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  if (!hexToBytes(salt) || !hashes.length || !hashes.every((h) => /^[A-Za-z0-9_-]{43}$/.test(h))) return null;
  const n = Number(env?.VITE_APP_PASSWORD_ITERATIONS);
  return { salt, hashes, iterations: Number.isInteger(n) && n >= 10_000 && n <= 10_000_000 ? n : DEFAULT_ITERATIONS };
}

export async function deriveHash(password: string, saltHex: string, iterations: number): Promise<string> {
  const salt = hexToBytes(saltHex);
  if (!salt) throw new Error('Invalid salt');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return base64url(new Uint8Array(bits));
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function checkPassword(password: string, cfg: GateConfig): Promise<boolean> {
  if (!password) return false;
  try {
    const derived = await deriveHash(password, cfg.salt, cfg.iterations);
    let ok = false;
    for (const hash of cfg.hashes) ok = same(derived, hash) || ok;
    return ok;
  } catch {
    return false;
  }
}

/** Whether this browser was unlocked. The flag is a convenience, not a secret. */
export function gateUnlocked(now = Date.now()): boolean {
  try {
    if (sessionStorage.getItem(SESSION_KEY) === '1') return true;
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as { until?: unknown } | null;
    if (saved && typeof saved.until === 'number' && saved.until > now) return true;
  } catch { /* storage blocked, for example in a third-party iframe */ }
  return false;
}

export function unlockGate(remember: boolean): void {
  try {
    if (remember) localStorage.setItem(SESSION_KEY, JSON.stringify({ until: Date.now() + REMEMBER_MS }));
    else sessionStorage.setItem(SESSION_KEY, '1');
  } catch { /* the page stays unlocked until it is reloaded */ }
}

export function lockGate(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch { /* nothing stored */ }
}

const env = (import.meta as ImportMeta & { env?: GateEnv }).env;
/** The gate configured for this build, or null when none is set. */
export const GATE: GateConfig | null = gateConfig(env);
