/** HMWEB: changes the work register of the local service. The new state comes back by WebSocket. */
import type { WorkAction, WorkError, WorkInfo } from '../../shared/building.ts';
import { CHAT_TOKEN_HEADER } from '../../shared/chat.ts';
import { useOfficeStore } from '../state/store.ts';

let token: string | null = null;

async function getToken(): Promise<string | null> {
  if (token) return token;
  const res = await fetch('/api/work', { headers: { accept: 'application/json' }, cache: 'no-store' });
  const info = res.ok ? ((await res.json()) as WorkInfo) : { enabled: false };
  token = (info.enabled && info.token) || null;
  return token;
}

/** Resolves null when it worked, or the reason why it did not. */
export async function sendWork(action: WorkAction): Promise<WorkError | null> {
  try {
    for (let attempt = 0; ; attempt++) {
      const t = await getToken();
      if (!t) return 'disabled';
      const res = await fetch('/api/work', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [CHAT_TOKEN_HEADER]: t },
        body: JSON.stringify({ ...action, locale: useOfficeStore.getState().settings.locale }),
      });
      if (res.ok) return null;
      // The office was restarted: the token of the previous run no longer works.
      if ((res.status === 401 || res.status === 403) && attempt === 0) {
        token = null;
        continue;
      }
      if (res.status === 429) return 'busy';
      const body = (await res.json().catch(() => ({}))) as { reason?: WorkError };
      return body.reason ?? 'network';
    }
  } catch {
    return 'network';
  }
}
