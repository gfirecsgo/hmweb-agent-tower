/**
 * HMWEB: the emergency stop. While it is on, nothing new starts; what was running is told to stop and only counts as
 * stopped once Hermes confirms. The order is on disk, so closing or restarting the office does not lift it.
 * It never ends the Hermes process. Whoever starts work must look at `active` first.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EmergencyState } from '../../shared/control.ts';

export interface EmergencyOptions {
  /** Where the order is saved. Null: memory only. */
  file: string | null;
  /** Profiles with work in progress. */
  running: () => string[];
  /** Stops all of it. Resolves with the profiles Hermes did not confirm. */
  stopAll: () => Promise<string[]>;
  onChange?: () => void;
}

export class Emergency {
  private s: EmergencyState = { active: false, stopping: [], unconfirmed: [] };
  private round = 0;

  constructor(private readonly opts: EmergencyOptions) {
    if (!opts.file || !fs.existsSync(opts.file)) return;
    let since: number | undefined;
    try {
      since = (JSON.parse(fs.readFileSync(opts.file, 'utf8')) as { desde?: number }).desde;
    } catch {
      // A damaged file still means that somebody pressed the button.
    }
    this.s = { active: true, since: typeof since === 'number' ? since : undefined, stopping: [], unconfirmed: [] };
    void this.stopRunning();
  }

  get active(): boolean {
    return this.s.active;
  }

  get state(): EmergencyState {
    return structuredClone(this.s);
  }

  /** Also used to try again while some stop is not confirmed. */
  async stop(): Promise<void> {
    if (!this.s.active) {
      this.s = { active: true, since: Date.now(), stopping: [], unconfirmed: [] };
      this.s.unsaved = !this.save() || undefined;
    }
    await this.stopRunning();
  }

  /** False while a stop is being confirmed, or when the saved order could not be removed. */
  release(): boolean {
    if (!this.s.active) return true;
    if (this.s.stopping.length) return false;
    try {
      if (this.opts.file) fs.rmSync(this.opts.file, { force: true });
    } catch {
      return false;
    }
    this.s = { active: false, stopping: [], unconfirmed: [] };
    this.opts.onChange?.();
    return true;
  }

  private async stopRunning(): Promise<void> {
    const round = ++this.round;
    this.s.stopping = [...new Set(this.opts.running())];
    this.s.unconfirmed = [];
    this.opts.onChange?.();
    const before = this.s.stopping;
    const left = await this.opts.stopAll().catch(() => before);
    if (round !== this.round) return;
    this.s.stopping = [];
    this.s.unconfirmed = [...new Set(left)];
    this.opts.onChange?.();
  }

  private save(): boolean {
    if (!this.opts.file) return true;
    try {
      fs.mkdirSync(path.dirname(this.opts.file), { recursive: true });
      fs.writeFileSync(this.opts.file, JSON.stringify({ desde: this.s.since }), { mode: 0o600 });
      return true;
    } catch {
      return false;
    }
  }
}
