// Imports the Node build in dist-node/, made by `npm run passport:check` (so it is left out of tsconfig.node.json).
// Tests the 3DPassport login only: logs in with the settings from the environment, logs out
// again, and reads no data. Usage: see docs/admin-install.md ("Login with user name and password").
import { existsSync, readFileSync } from 'node:fs';
import { checkPassportLogin, describeConfig, loadConfigFromEnv } from '../dist-node/passport.js';

// Reads .env (git-ignored) if present; variables already set in the shell win.
const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined && value !== '') process.env[m[1]] = value;
  }
}

try {
  const config = loadConfigFromEnv(process.env);
  console.log('Checking the 3DPassport login with', describeConfig(config));
  await checkPassportLogin(config);
  console.log('Login OK: logged in and out again.');
} catch (err) {
  console.error(`Login check FAILED: ${err instanceof Error ? err.message : String(err)}`);
  if (err && typeof err === 'object' && 'detail' in err && err.detail) console.error(`Detail: ${err.detail}`);
  process.exit(1);
}
