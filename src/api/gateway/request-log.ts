/**
 * DEVELOPER NOTE – the request log
 * Remembers every request the gateway saw (sent, refused, failed), with its size and time. The
 * Request inspector at the bottom of the app shows it, so anyone can see what the widget asked.
 */
export type LogOutcome = 'rejected' | 'ok' | 'error';

export interface RequestLogEntry {
  readonly id: number;
  readonly time: number;
  readonly method: string;
  readonly service: string;
  readonly path: string;
  readonly query?: Readonly<Record<string, unknown>>;
  /** Request body as sent (only for allowed calls). */
  readonly body?: unknown;
  readonly purpose: string;
  readonly endpoint?: string;
  readonly requestBytes: number;
  readonly outcome: LogOutcome;
  readonly reason?: string;
  readonly status?: number;
  readonly responseBytes?: number;
  readonly durationMs?: number;
}

type Listener = (entries: readonly RequestLogEntry[]) => void;

/** In-memory, bounded log of every request the gateway saw (allowed or rejected). */
export class RequestLog {
  private entries: RequestLogEntry[] = [];
  private readonly listeners = new Set<Listener>();

  constructor(private readonly capacity = 1000) {}

  add(entry: RequestLogEntry): void {
    this.entries.push(Object.freeze({ ...entry }));
    if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity);
    this.emit();
  }

  update(id: number, patch: Partial<Omit<RequestLogEntry, 'id'>>): void {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return;
    this.entries[i] = Object.freeze({ ...(this.entries[i] as RequestLogEntry), ...patch });
    this.emit();
  }

  all(): readonly RequestLogEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries = [];
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = this.all();
    for (const l of this.listeners) l(snapshot);
  }
}
