// Loads server/.env (if present) before any other module reads process.env.
// Must be imported FIRST in index.js so AUTH_SECRET/PORT are available to auth.js etc.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dirname, '..', '.env');

if (existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
    console.log('Loaded environment from .env');
  } catch (e) {
    console.warn('Could not load .env:', e.message);
  }
}
