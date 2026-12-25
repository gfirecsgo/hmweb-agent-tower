/**
 * HTML pinned to a point of the scene (names, balloons, floor buttons).
 *
 * Every mount gets an element and a React root of its own, and the root is only unmounted after
 * the current render. Sharing one element between mounts is what made React fail with
 * "removeChild: the node is not a child" when people or floors changed.
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { createRoot, type Root } from 'react-dom/client';
import * as THREE from 'three';

export interface OverlayProps {
  children: ReactNode;
  position?: [number, number, number];
  /** Closest and farthest z-index: whoever is nearer stays in front. */
  zIndexRange: [number, number];
}

const _p = new THREE.Vector3();

export function Overlay({ children, position, zIndexRange: [near, far] }: OverlayProps) {
  const anchor = useRef<THREE.Group>(null);
  const dom = useRef<{ el: HTMLDivElement; root: Root } | null>(null);
  const canvas = useThree((s) => s.gl.domElement);

  useLayoutEffect(() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;visibility:hidden';
    const root = createRoot(el);
    canvas.parentElement?.appendChild(el);
    dom.current = { el, root };
    return () => {
      dom.current = null;
      el.remove();
      setTimeout(() => root.unmount());
    };
  }, [canvas]);

  useLayoutEffect(() => {
    dom.current?.root.render(children);
  });

  useFrame(({ camera, size }) => {
    const g = anchor.current;
    const el = dom.current?.el;
    if (!g || !el) return;
    let seen = true;
    for (let o: THREE.Object3D | null = g; o; o = o.parent) seen &&= o.visible;
    _p.setFromMatrixPosition(g.matrixWorld).project(camera);
    seen &&= _p.z > -1 && _p.z < 1;
    el.style.visibility = seen ? 'visible' : 'hidden';
    if (!seen) return;
    el.style.transform = `translate(${((_p.x + 1) / 2) * size.width}px, ${((1 - _p.y) / 2) * size.height}px)`;
    // Depth is not linear, but only the order matters here.
    const cam = camera as THREE.PerspectiveCamera;
    const depth = (2 * cam.near * cam.far) / (cam.far + cam.near - _p.z * (cam.far - cam.near));
    el.style.zIndex = String(Math.round(near - (near - far) * Math.min(1, depth / 80)));
  });

  return <group ref={anchor} position={position} />;
}
