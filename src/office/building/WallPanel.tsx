import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { fontsReady } from '../textures.ts';
import { drawPanel, PANEL_W, type PanelData } from './panel.ts';
import { PLAN, type WallItem } from './plan.ts';

/** Screen of a wall panel. Redrawn only when what it says changes. */
export function WallPanel({ item, data, glow }: { item: WallItem; data: PanelData; glow: number }) {
  const h = Math.round((PANEL_W * item.h) / item.w);
  const parts = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = PANEL_W;
    canvas.height = h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    material.color.setScalar(glow > 1 ? 1.25 : 1);
    return { ctx: canvas.getContext('2d')!, texture, material };
  }, [h, glow]);
  useEffect(
    () => () => {
      parts.texture.dispose();
      parts.material.dispose();
    },
    [parts],
  );
  const key = JSON.stringify(data);
  useEffect(() => {
    let live = true;
    const draw = () => {
      if (!live) return;
      drawPanel(parts.ctx, PANEL_W, h, JSON.parse(key) as PanelData);
      parts.texture.needsUpdate = true;
    };
    draw();
    void fontsReady().then(draw);
    return () => {
      live = false;
    };
  }, [parts, h, key]);
  const back = item.wall === 'back';
  return (
    <mesh position={back ? [item.u, item.y, PLAN.minZ + 0.098] : [PLAN.minX + 0.098, item.y, item.u]} rotation-y={back ? 0 : Math.PI / 2} material={parts.material}>
      <planeGeometry args={[item.w, item.h]} />
    </mesh>
  );
}
