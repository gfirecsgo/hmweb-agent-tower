/**
 * HMWEB: the controls over the whole company, shared by the service and the browser.
 *   GET  /api/control            ControlState
 *   POST /api/control { action } 'stop' | 'release', header CHAT_TOKEN_HEADER
 */
export interface EmergencyState {
  /** No employee may start anything. Survives a restart of the office. */
  active: boolean;
  since?: number;
  /** Profiles told to stop, still waiting for Hermes to confirm. */
  stopping: string[];
  /** Profiles Hermes did not confirm. They may still be working. */
  unconfirmed: string[];
  /** The order could not be saved, so it would not survive a restart. */
  unsaved?: boolean;
}

/** Free calls of the day, as OpenRouter counts them for the whole account. Never an estimate. */
export interface FreeCalls {
  used: number;
  limit: number;
  remaining: number;
  /** When OpenRouter was asked. */
  at: number;
}

export interface ControlState {
  emergency: EmergencyState;
  /** Absent: not read yet. `error`: the last reading failed, and `last` is the one before it. */
  calls?: { last?: FreeCalls; error?: 'no_key' | 'refused' | 'offline' | 'not_reported' };
}

export type ControlAction = 'stop' | 'release';
export const isControlAction = (v: unknown): v is ControlAction => v === 'stop' || v === 'release';
