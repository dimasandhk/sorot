// Prints the VITE_* values for the optional client-side password gate.
// Usage: npm run gate -- "your long password"
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const DEFAULT_ITERATIONS = 600_000;
const password = process.argv[2];
if (!password) {
  console.error('Usage: npm run gate -- "your password"');
  process.exit(1);
}
if (password.length < 10) console.error('Tip: use at least 10 characters; the hash ships to the browser and can be guessed offline.\n');
const iterations = DEFAULT_ITERATIONS;
const salt = randomBytes(16).toString('hex');
const hash = pbkdf2Sync(password.normalize('NFKC'), Buffer.from(salt, 'hex'), iterations, 32, 'sha256').toString('base64url');
console.log('# Add these to .env (or your Vercel project environment variables), then rebuild:\n');
console.log(`VITE_APP_PASSWORD_HASH=${hash}`);
console.log(`VITE_APP_PASSWORD_SALT=${salt}`);
console.log(`VITE_APP_PASSWORD_ITERATIONS=${iterations}`);
