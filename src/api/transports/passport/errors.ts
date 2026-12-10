/** Errors of the 3DPassport login and the calls made with that session. */

export class PassportAuthError extends Error {
  override readonly name = 'PassportAuthError';
  constructor(detail?: string) {
    super('3DPassport authentication failed');
    if (detail) this.detail = detail;
  }
  /** Extra information for the log (never contains the password). */
  readonly detail?: string;
}

export class SecurityContextError extends Error {
  override readonly name = 'SecurityContextError';
  constructor(readonly status: number) {
    super('Security Context not authorized');
  }
}

export class ProxyTimeoutError extends Error {
  override readonly name = 'ProxyTimeoutError';
  constructor() {
    super('3DSpace proxy timeout');
  }
}

/** A request that came back with an error status that has no more specific error. */
export class HttpStatusError extends Error {
  override readonly name = 'HttpStatusError';
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`Request to ${url} failed with status ${status}`);
  }
}
