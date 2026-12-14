/**
 * Node.js only: the passport session's logger, with passwords, cookies and bodies redacted.
 */
import { pino, type DestinationStream, type Logger } from 'pino';

export type { Logger };

/** Fields that must never reach a log line, whatever code logs them. */
export const REDACTED_PATHS = [
  'password',
  '*.password',
  'config.password',
  'data',
  '*.data',
  'headers.cookie',
  'headers.Cookie',
  '*.headers.cookie',
  '*.headers.Cookie',
  'headers["set-cookie"]',
];

/**
 * The logger of the passport session. The password, request bodies and cookies are redacted;
 * callers also never pass them in.
 */
export function createLogger(options: { level?: string; destination?: DestinationStream } = {}): Logger {
  const settings = { name: 'insight-passport', level: options.level ?? 'info', redact: { paths: REDACTED_PATHS, censor: '[redacted]' } };
  return options.destination ? pino(settings, options.destination) : pino(settings);
}
