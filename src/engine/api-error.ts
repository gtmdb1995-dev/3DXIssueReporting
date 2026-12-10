/** A non-2xx response from the platform (or the offline transport). */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The message of an error body: 3DSpace `{ errorCode, errorMessage }`. */
export function errorText(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null) {
    const { errorCode, errorMessage } = body as { errorCode?: unknown; errorMessage?: unknown };
    if (typeof errorMessage === 'string' && errorMessage) return typeof errorCode === 'string' && errorCode ? `${errorCode}: ${errorMessage}` : errorMessage;
  }
  return `request failed with status ${status}`;
}
