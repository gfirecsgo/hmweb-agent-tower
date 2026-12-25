/** HMWEB: emergency stop and release. The confirmed state always comes from the service. */
import { CHAT_TOKEN_HEADER } from '../../shared/chat.ts';
import type { ControlAction, ControlState } from '../../shared/control.ts';
import { useOfficeStore } from '../state/store.ts';
import { getChatInfo, resetChatInfo } from './chat.ts';

/** False when the order was not accepted. */
export async function sendControl(action: ControlAction): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { token } = await getChatInfo();
      if (token) {
        const res = await fetch('/api/control', {
          method: 'POST',
          headers: { 'content-type': 'application/json', [CHAT_TOKEN_HEADER]: token },
          body: JSON.stringify({ action }),
        });
        if (res.ok) {
          useOfficeStore.getState().setControl((await res.json()) as ControlState);
          return true;
        }
        if (res.status !== 401 && res.status !== 403) return false;
      }
    } catch {
      // tried once more below
    }
    // The office was restarted: the token of the previous run no longer works.
    resetChatInfo();
  }
  return false;
}
