/**
 * HMWEB: free calls left today, read from OpenRouter itself (GET /api/v1/key, `free_model_daily_requests`).
 * The day turns at midnight UTC and the count is of the whole account. The key never leaves this process
 * except to OpenRouter.
 */
import type { ControlState, FreeCalls } from '../../shared/control.ts';

const URL_KEY = 'https://openrouter.ai/api/v1/key';
const EVERY_MS = 5 * 60_000;
const REQUEST_MS = 15_000;
/** The count can take a moment to include the last call. */
const AFTER_WORK_MS = 3000;

export class FreeCallsReader {
  state: ControlState['calls'];
  private timer: NodeJS.Timeout | undefined;
  private soon: NodeJS.Timeout | undefined;
  private reading = false;

  constructor(private readonly opts: { key?: string; fetchFn?: typeof fetch; onChange?: () => void; url?: string }) {}

  start(): void {
    void this.read();
    this.timer = setInterval(() => void this.read(), EVERY_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.soon);
  }

  afterWork(): void {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.read(), AFTER_WORK_MS);
    this.soon.unref();
  }

  async read(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    const got = await this.ask();
    this.reading = false;
    this.state = typeof got === 'string' ? { error: got, last: this.state?.last } : { last: got };
    this.opts.onChange?.();
  }

  private async ask(): Promise<FreeCalls | NonNullable<NonNullable<ControlState['calls']>['error']>> {
    const key = this.opts.key?.trim();
    if (!key) return 'no_key';
    try {
      const res = await (this.opts.fetchFn ?? fetch)(this.opts.url ?? URL_KEY, {
        headers: { authorization: `Bearer ${key}` },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_MS),
      });
      if (res.status === 401 || res.status === 403) return 'refused';
      if (!res.ok) return 'offline';
      const body = (await res.json()) as { data?: { free_model_daily_requests?: Record<string, unknown> } };
      const { used, limit, remaining } = body.data?.free_model_daily_requests ?? {};
      const ok = [used, limit, remaining].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
      return ok ? { used: used as number, limit: limit as number, remaining: remaining as number, at: Date.now() } : 'not_reported';
    } catch {
      return 'offline';
    }
  }
}
