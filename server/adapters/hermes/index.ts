/**
 * Hermes Agent adapter (HMWEB). Receives Hermes' own outbound webhooks (`hooks.outbound` in the
 * profile's config.yaml) directly at POST /api/events/hermes, signed with HMAC-SHA256.
 *
 * One Hermes profile = one employee: events are keyed by profile, not by session. An employee may
 * run several sessions at once, so "finished" is only reported when the last one ends.
 *
 * Privacy: tool arguments, results, prompts and commands are in the payload but never forwarded.
 */
import crypto from 'node:crypto';
import type { NormalizedEvent, NormalizedEventKind } from '../../../shared/protocol.ts';
import { PROFILE_RE } from '../../employees.ts';
import type { ProviderAdapter } from '../types.ts';

export const HERMES_SIGNATURE_HEADER = 'x-hermes-signature-256';
/** post_tool_call carries the tool result, so the default 64 KiB is not enough. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Accepted clock difference; older (or replayed) deliveries are dropped. */
const MAX_SKEW_MS = 5 * 60_000;
/** A session silent for this long no longer counts as running (its process may have been killed). */
const SESSION_IDLE_MS = 30 * 60_000;
const MAX_TRACKED = 2000;

const TOOL_NAME_RE = /^[\w.:/-]{1,80}$/;
const ID_RE = /^[\w.:-]{1,128}$/;

function text(value: unknown, re: RegExp): string | undefined {
  return typeof value === 'string' && re.test(value) ? value : undefined;
}

/** Drop the oldest entries of an insertion-ordered collection. */
function trim(c: Map<string, unknown>): void {
  for (const key of c.keys()) {
    if (c.size <= MAX_TRACKED) return;
    c.delete(key);
  }
}

export function verifyHermesSignature(raw: Buffer, header: string | undefined, secret: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(`sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`);
  const got = Buffer.from(header);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export function createHermesAdapter(): ProviderAdapter {
  /** `${profile}:${session}` -> last event (epoch ms), for sessions in the middle of a turn. */
  const running = new Map<string, number>();
  /** Session of a delegated helper -> true, so its events never look like the employee's own. */
  const helpers = new Map<string, boolean>();
  const deliveries = new Map<string, number>();

  function normalize(body: unknown, receivedAt: number): NormalizedEvent[] {
    const p = body as Record<string, unknown> | null;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return [];
    const profile = text(p.profile, PROFILE_RE);
    const delivery = text(p.delivery_id, ID_RE);
    const ts = typeof p.timestamp === 'string' ? Date.parse(p.timestamp) : NaN;
    if (!profile || !delivery || !(Math.abs(receivedAt - ts) <= MAX_SKEW_MS)) return [];
    if (deliveries.has(delivery)) return [];
    deliveries.set(delivery, ts);
    trim(deliveries);

    const x = (p.extra && typeof p.extra === 'object' ? p.extra : {}) as Record<string, unknown>;
    const session = text(p.session_id, ID_RE);
    const child = text(x.child_session_id, ID_RE);
    const agentId = p.hook_event_name !== 'subagent_start' && session && helpers.has(session) ? session : undefined;
    const slot = `${profile}:${session ?? ''}`;

    const event = (kind: NormalizedEventKind, more: Partial<NormalizedEvent> = {}): NormalizedEvent[] => [
      {
        provider: 'hermes',
        kind,
        ts,
        sessionId: profile,
        agentId,
        agentType: agentId ? 'ajudante' : undefined,
        // Profiles outside the employee list still show up, under their own name.
        agentName: agentId ? undefined : profile,
        toolName: text(p.tool_name, TOOL_NAME_RE),
        toolUseId: text(x.tool_call_id, ID_RE),
        model: typeof x.model === 'string' ? x.model.slice(0, 80) : undefined,
        ...more,
      },
    ];
    const touch = () => {
      running.delete(slot);
      running.set(slot, ts);
      trim(running);
    };

    switch (p.hook_event_name) {
      case 'on_stream_start':
        // Fired for every model call; only the first one opens the turn.
        touch();
        return x.iteration === 1 ? event('prompt.submit') : [];
      case 'pre_tool_call':
        touch();
        return event('tool.start');
      case 'post_tool_call':
        touch();
        return x.status === 'error' || x.status === 'timeout'
          ? event('tool.error', { errorKind: text(x.error_type, ID_RE) })
          : event('tool.end');
      case 'on_human_input_request':
        return event('permission.request');
      case 'on_human_input_resolved':
        return event(['once', 'session', 'always', 'provided', 'submitted'].includes(String(x.outcome)) ? 'tool.end' : 'permission.denied');
      case 'subagent_start':
        if (!child) return [];
        helpers.set(child, true);
        trim(helpers);
        return event('subagent.start', { agentId: child, agentType: 'ajudante', agentName: undefined });
      case 'on_session_end': {
        // Despite its name, Hermes fires it at the end of every turn.
        running.delete(slot);
        if (agentId) {
          helpers.delete(agentId);
          return event('subagent.stop');
        }
        if (x.failed === true) return event('turn.error', { errorKind: text(x.failure_class, ID_RE) });
        for (const [key, last] of running) {
          const [owner, other] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
          if (owner === profile && !helpers.has(other) && ts - last < SESSION_IDLE_MS) return [];
        }
        return event('turn.stop');
      }
      default:
        return [];
    }
  }

  return {
    id: 'hermes',
    displayName: 'Hermes Agent',
    implemented: true,
    maxBodyBytes: MAX_BODY_BYTES,
    signatureHeader: HERMES_SIGNATURE_HEADER,
    verifySignature: verifyHermesSignature,
    normalize,
  };
}
