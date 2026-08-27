"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { HUE, ROOM_ORIGIN, VAULT, coinCount, coinSpot } from "./stage";

const damp = (current: number, target: number, lambda: number, dt: number) =>
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

/**
 * The pot, made of something.
 *
 * A number at the bottom of the screen is a fact; a pile that visibly grows
 * when a mission pays out is a reason to go and do the next one. Nothing in
 * this room is about a person, so nothing in it can give a person away — it
 * is the one room whose whole subject is already public.
 */
export function VaultRoom({ pot, reduced }: { pot: number; reduced: boolean }) {
  const [ox, oy, oz] = ROOM_ORIGIN.vault;
  const target = coinCount(pot);
  const pile = useRef<THREE.InstancedMesh>(null);
  const shown = useRef(target);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const glow = useRef<THREE.PointLight>(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    // Coins arrive rather than appear, so a payout is something you watch.
    shown.current = damp(shown.current, target, 2.4, dt);
    const n = Math.round(shown.current);

    if (pile.current) {
      for (let i = 0; i < VAULT.maxCoins; i += 1) {
        const [x, y, z] = coinSpot(i, Math.max(target, 1));
        const on = i < n;
        dummy.position.set(x, on ? y : y + 2.2, z);
        dummy.rotation.set(0, i * 1.7, 0);
        dummy.scale.setScalar(on ? 1 : 0.001);
        dummy.updateMatrix();
        pile.current.setMatrixAt(i, dummy.matrix);
      }
      pile.current.instanceMatrix.needsUpdate = true;
      pile.current.count = VAULT.maxCoins;
    }

    if (glow.current) {
      const breathe = reduced ? 1 : 1 + Math.sin(state.clock.elapsedTime * 1.1) * 0.08;
      glow.current.intensity = (7 + Math.min(target, VAULT.maxCoins) * 0.22) * breathe;
    }
  });

  return (
    <group position={[ox, oy, oz]}>
      {/* the plinth */}
      <mesh position={[0, 0.5, 0]}>
        <cylinderGeometry args={[VAULT.plinth, VAULT.plinth * 1.08, 1, 48]} />
        <meshStandardMaterial color={HUE.woodDark} roughness={0.92} metalness={0.05} />
      </mesh>
      <mesh position={[0, 1.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[VAULT.plinth - 0.14, VAULT.plinth - 0.02, 48]} />
        <meshBasicMaterial color={HUE.rim} transparent opacity={0.5} />
      </mesh>

      {/* the pot. One mesh, however much money is on it. */}
      <group position={[0, 1, 0]}>
        <instancedMesh ref={pile} args={[undefined, undefined, VAULT.maxCoins]}>
          <cylinderGeometry args={[VAULT.coin, VAULT.coin, 0.07, 18]} />
          <meshStandardMaterial color={HUE.gold} roughness={0.28} metalness={0.85} />
        </instancedMesh>
      </group>

      {/* the pile lights the room, so a bigger pot is a brighter room */}
      <pointLight ref={glow} position={[0, 2.1, 0]} color={HUE.goldHot} intensity={8} distance={16} decay={1.7} />

      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[26, 48]} />
        <meshStandardMaterial color={HUE.bg} roughness={1} />
      </mesh>
    </group>
  );
}
