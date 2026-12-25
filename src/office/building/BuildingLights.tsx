/**
 * Night light for the building: a cool sky outside, warm rooms inside. The rooms are lit by
 * soft lamps (no shadows) plus a low key light through the open facades that casts them.
 */
import { useEffect, useRef } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { FLOORS } from '../../../shared/building.ts';
import type { QualityConfig } from '../runtime.ts';
import { BUILDING_H, storeyY } from './plan.ts';

export function BuildingLights({ config }: { config: QualityConfig }) {
  const key = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = key.current;
    if (!l) return;
    l.target.position.set(0, BUILDING_H / 2, 0);
    l.target.updateMatrixWorld();
    const c = l.shadow.camera as THREE.OrthographicCamera;
    c.left = -12;
    c.right = 12;
    c.top = 13;
    c.bottom = -13;
    c.near = 1;
    c.far = 70;
    c.updateProjectionMatrix();
    l.shadow.bias = -0.0005;
    l.shadow.normalBias = 0.03;
    l.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
    l.shadow.map?.dispose();
    l.shadow.map = null;
    l.shadow.needsUpdate = true;
  }, [config]);
  return (
    <>
      <ambientLight intensity={config.pointLights ? 0.5 : 1.25} color="#ffe6cc" />
      <hemisphereLight args={['#ffdcb5', '#8a6a4e', config.pointLights ? 0.9 : 1.5]} />
      <directionalLight ref={key} position={[14, BUILDING_H / 2 + 11, 26]} intensity={1.7} color="#ffd6a8" castShadow={config.shadows} />
      <directionalLight position={[-18, 20, 10]} intensity={0.9} color="#8fb4ff" />
      {config.pointLights &&
        FLOORS.map((f) => (
          <group key={f} position={[0, storeyY(f), 0]}>
            <pointLight position={[-2.6, 2.3, 0.2]} intensity={11} distance={8} decay={1.8} color="#ffd0a0" />
            <pointLight position={[3.4, 2.3, -0.8]} intensity={11} distance={8} decay={1.8} color="#ffd4a8" />
          </group>
        ))}
      <Environment resolution={64} frames={1} environmentIntensity={0.45}>
        <color attach="background" args={['#0c1322']} />
        <Lightformer form="rect" intensity={1.8} color="#ffdcb0" position={[0, 8, 0]} rotation-x={Math.PI / 2} scale={[20, 14, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#8fb4ff" position={[-10, 3, 0]} rotation-y={Math.PI / 2} scale={[14, 4, 1]} />
        <Lightformer form="rect" intensity={1.0} color="#ffd9b0" position={[8, 4, 10]} rotation-y={-2.4} scale={[12, 5, 1]} />
      </Environment>
    </>
  );
}
