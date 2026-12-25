import { describe, expect, it } from 'vitest';
import type { AgentState } from '../../../shared/protocol.ts';
import { placeOf } from '../place.ts';
import { Crowd, type CrowdAgent } from './crowd.ts';

const place = placeOf('desenvolvimento');
const { grid, desks, exits } = place;
const ANIM = { animate: true, speed: 1 };

function agent(key: string, state: AgentState, deskIndex: number): CrowdAgent {
  return { key, state, deskIndex };
}

/** Advance the crowd; asserts walking characters always stay on walkable cells. */
function run(crowd: Crowd, seconds: number, opts = ANIM) {
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) {
    crowd.update(dt, opts);
    for (const s of crowd.list()) {
      if (s.phase === 'walking') {
        // turning a corner may shave the edge of a cell: 1 cm of a 24 cm body margin
        const free = [-0.01, 0, 0.01].some((e) => grid.isWalkable(s.x + e, s.z + e) || grid.isWalkable(s.x + e, s.z - e));
        expect(free, `${s.key} walked into a blocked cell at (${s.x.toFixed(2)}, ${s.z.toFixed(2)})`).toBe(true);
      }
    }
  }
}

function freshCrowd(): Crowd {
  const crowd = new Crowd(place);
  run(crowd, 2); // leave the "initial snapshot" window so new agents walk in from the door
  return crowd;
}

describe('Crowd simulation', () => {
  it('snaps agents present at start directly to their spots', () => {
    const crowd = new Crowd(place);
    crowd.sync([agent('a', 'working', 3)]);
    const s = crowd.get('a')!;
    expect(s.phase).toBe('idle');
    expect(s.sit).toBe(1);
    expect(Math.hypot(s.x - desks[3].seat.x, s.z - desks[3].seat.z)).toBeLessThan(0.1);
  });

  it('walks a new working agent from the door to its desk and sits down to type', () => {
    const crowd = freshCrowd();
    crowd.sync([agent('a', 'working', 4)]);
    const s = crowd.get('a')!;
    expect(s.phase).toBe('entering');
    run(crowd, 40);
    expect(s.phase).toBe('idle');
    expect(s.activity).toBe('type');
    expect(s.sit).toBeCloseTo(1, 3);
    expect(s.seatedDesk).toBe(4);
    expect(s.fade).toBeCloseTo(1, 3);
  });

  it('handles every state transition for ten agents without leaving the walkable area', () => {
    const crowd = freshCrowd();
    const states: AgentState[] = ['working', 'available', 'waiting', 'done', 'error', 'unknown', 'available', 'working', 'available', 'working'];
    const list = states.map((st, i) => agent(`k${i}`, st, i));
    crowd.sync(list);
    run(crowd, 45);
    for (const s of crowd.list()) expect(['idle', 'walking', 'settling', 'rising']).toContain(s.phase);
    // rotate states a few times
    for (let round = 1; round < 4; round++) {
      crowd.sync(list.map((a, i) => ({ ...a, state: states[(i + round * 3) % states.length] })));
      run(crowd, 30);
    }
  });

  it('available agents reserve distinct points of interest', () => {
    const crowd = freshCrowd();
    const list = Array.from({ length: 8 }, (_, i) => agent(`w${i}`, 'available', i));
    crowd.sync(list);
    run(crowd, 40);
    const spots = crowd.list().map((s) => s.spot?.id);
    const poiSpots = spots.filter((id) => id?.startsWith('poi:'));
    expect(new Set(poiSpots).size).toBe(poiSpots.length);
  });

  it('sits only who is working', () => {
    const crowd = freshCrowd();
    const states: AgentState[] = ['working', 'available', 'waiting', 'done', 'delivered', 'blocked', 'inactive', 'stopped'];
    crowd.sync(states.map((s, i) => agent(`a${i}`, s, i)));
    run(crowd, 60);
    for (let i = 0; i < 600; i++) {
      run(crowd, 0.2);
      states.forEach((s, j) => s !== 'working' && expect(crowd.get(`a${j}`)!.sit, s).toBe(0));
    }
    expect(crowd.get('a0')!.sit).toBeCloseTo(1, 3);
  });

  it('celebrates when done, then stands beside the desk', () => {
    const crowd = freshCrowd();
    crowd.sync([agent('a', 'working', 0)]);
    run(crowd, 40);
    crowd.sync([agent('a', 'done', 0)]);
    run(crowd, 4);
    const s = crowd.get('a')!;
    expect(s.celebrateCount).toBe(1);
    run(crowd, 15);
    expect(s.activity).toBe('idle');
    expect(s.sit).toBeCloseTo(0, 3);
  });

  it('sends disconnected agents to the exit area as grey ghosts, and removed agents out of the door', () => {
    const crowd = freshCrowd();
    crowd.sync([agent('a', 'working', 2)]);
    run(crowd, 40);
    crowd.sync([agent('a', 'disconnected', 2)]);
    run(crowd, 40);
    const s = crowd.get('a')!;
    expect(s.phase).toBe('idle');
    expect(exits.some((e) => Math.hypot(e.x - s.x, e.z - s.z) < 0.1)).toBe(true);
    expect(s.grey).toBeCloseTo(1, 3);
    expect(s.fade).toBeLessThan(0.5);
    crowd.sync([]);
    expect(crowd.get('a')!.leaving).toBe(true);
    run(crowd, 30);
    expect(crowd.get('a')).toBeUndefined();
  });

  it('gives agents without a desk an overflow seat', () => {
    const crowd = freshCrowd();
    crowd.sync([agent('x', 'working', -1)]);
    run(crowd, 45);
    const s = crowd.get('x')!;
    expect(s.activity).toBe('laptop');
    expect(s.sit).toBeCloseTo(1, 3);
    expect(s.spot?.id.startsWith('poi:meeting-')).toBe(true);
  });

  it('snaps instead of walking when animations are disabled', () => {
    const crowd = freshCrowd();
    crowd.sync([agent('a', 'working', 5)]);
    run(crowd, 0.1, { animate: false, speed: 1 });
    const s = crowd.get('a')!;
    expect(s.phase).toBe('idle');
    expect(s.seatedDesk).toBe(5);
    crowd.sync([]);
    run(crowd, 0.1, { animate: false, speed: 1 });
    expect(crowd.get('a')).toBeUndefined();
  });
});
