// Prints the VITE_* values for the optional client-side password gate.
// Usage: npm run gate -- "your long password" ["a second password" ...]
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const DEFAULT_ITERATIONS = 600_000;
const passwords = process.argv.slice(2);
if (!passwords.length) {
  console.error('Usage: npm run gate -- "your password" ["a second password" ...]');
  process.exit(1);
}
if (passwords.some((p) => p.length < 10)) console.error('Tip: use at least 10 characters; the hashes ship to the browser and can be guessed offline.\n');
const iterations = DEFAULT_ITERATIONS;
const salt = randomBytes(16).toString('hex');
// One salt for every password, so the browser derives the hash only once per try.
const hashes = passwords.map((p) => pbkdf2Sync(p.normalize('NFKC'), Buffer.from(salt, 'hex'), iterations, 32, 'sha256').toString('base64url'));
console.log(`# Add these to .env (or your Vercel project environment variables), then rebuild.`);
console.log(`# Any of the ${passwords.length} password(s) unlocks the site.\n`);
console.log(`VITE_APP_PASSWORD_HASH=${hashes.join(',')}`);
console.log(`VITE_APP_PASSWORD_SALT=${salt}`);
console.log(`VITE_APP_PASSWORD_ITERATIONS=${iterations}`);
