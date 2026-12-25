/** The lit faces of the desk monitors on one floor. */
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import type { AgentState } from '../../../shared/protocol.ts';
import { animationsOn, animSpeed } from '../runtime.ts';
import { deskScreens } from './pieces.ts';
import type { Piece } from './plan.ts';
import { createScreen, FPS, modeOf, paint, slotGeometry } from './screens.ts';

export interface DeskUse {
  state: AgentState;
  color: string;
  seated: boolean;
}

export function DeskScreens({ desks, use, glow }: { desks: Piece[]; use: (index: number) => DeskUse | undefined; glow: number }) {
  const screens = useMemo(() => desks.map((d) => createScreen(deskScreens(d).length > 1, glow)), [desks, glow]);
  useEffect(
    () => () => {
      for (const s of screens) {
        s.texture.dispose();
        s.material.dispose();
      }
    },
    [screens],
  );

  useFrame((_, delta) => {
    const animate = animationsOn();
    const dt = Math.min(delta, 0.1) * animSpeed();
    screens.forEach((s, i) => {
      const owner = use(i);
      const mode = modeOf(owner?.state, owner?.seated ?? false);
      const color = owner?.color ?? s.color;
      const changed = mode !== s.mode || color !== s.color;
      s.color = color;
      if (animate) {
        s.t += dt;
        if (mode === 'code') s.scroll += dt * 26;
      }
      s.wait -= dt;
      const fps = FPS[mode];
      if (changed || (animate && fps > 0 && s.wait <= 0)) {
        s.mode = mode;
        s.wait = fps > 0 ? 1 / fps : Infinity;
        paint(s, mode, i * 0.137 + 0.05);
      }
    });
  });

  return (
    <>
      {desks.map((d, i) => (
        <group key={i} position={[d.x, 0, d.z]} rotation-y={d.yaw ?? 0}>
          {deskScreens(d).map((m, slot) => (
            <group key={slot} position={[m.x, m.y, m.z]} rotation-y={m.ry}>
              <mesh position={[0, 0, -0.0135]} rotation-y={Math.PI} geometry={slotGeometry(m.w - 0.03, m.h - 0.03, slot as 0 | 1)} material={screens[i].material} />
            </group>
          ))}
        </group>
      ))}
    </>
  );
}
