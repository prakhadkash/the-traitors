"use client";

import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { TableSeat } from "@/lib/queries";
import { GALLERY, HUE, ROOM_ORIGIN, frameAngle, frameWidth } from "./stage";
import type { LabelMap } from "./Scene";

const damp = (current: number, target: number, lambda: number, dt: number) =>
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

/**
 * One portrait. Alive, it is lit. Dead, a cloth comes down over it and stays
 * down — crimson for a murder, ash for a banishment. The wall is the only
 * surface in the app that holds the whole game at once: who is left, who is
 * gone, and which way they went, in one glance from the back of the room.
 *
 * It is handed a seat the server has already stripped of role. A shrouded
 * frame says someone died; it never says what they were.
 */
function Portrait({
  seat, index, count, glow, canvasTex, clothTex, reduced, labels,
}: {
  seat: TableSeat;
  index: number;
  count: number;
  glow: THREE.Texture;
  canvasTex: THREE.Texture;
  clothTex: THREE.Texture;
  reduced: boolean;
  labels: React.RefObject<LabelMap>;
}) {
  const shroud = useRef<THREE.Mesh>(null);
  const lamp = useRef<THREE.Sprite>(null);
  const art = useRef<THREE.Mesh>(null);
  const veiled = useRef(seat.status === "ALIVE" ? 0 : 1);
  const ndc = useMemo(() => new THREE.Vector3(), []);
  const world = useMemo(() => new THREE.Vector3(), []);
  const { camera, size } = useThree();

  const w = frameWidth(count);
  const h = w * 1.32;
  const a = frameAngle(index, count);
  const [ox, , oz] = ROOM_ORIGIN.gallery;
  const x = ox + Math.cos(a) * GALLERY.radius;
  const z = oz + Math.sin(a) * GALLERY.radius;
  const offset = useMemo(() => index * 7.31, [index]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    veiled.current = damp(veiled.current, seat.status === "ALIVE" ? 0 : 1, 1.8, dt);
    const v = veiled.current;

    if (shroud.current) {
      const mat = shroud.current.material as THREE.MeshStandardMaterial;
      mat.opacity = v;
      shroud.current.visible = v > 0.01;
      // The cloth falls into place rather than appearing: it drops the last
      // sliver of its own height as it fades in.
      shroud.current.position.y = (1 - v) * h * 0.5;
    }
    if (art.current) {
      (art.current.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - v);
    }
    if (lamp.current) {
      const flick = reduced ? 1 : 1 + Math.sin(state.clock.elapsedTime * 6 + offset) * 0.07;
      // A shrouded frame keeps a little light. Take it to nothing and the wall
      // reads as a missing picture rather than a covered one, which loses the
      // very fact the gallery exists to show.
      const lit = (1 - v * 0.7) * flick;
      (lamp.current.material as THREE.SpriteMaterial).opacity = lit * 0.42;
      const s = w * (1.5 + lit * 0.35);
      lamp.current.scale.set(s, s, s);
    }

    const node = labels.current?.[seat.id];
    if (node) {
      world.set(x, GALLERY.frameY - h * 0.5 - w * 0.42, z);
      ndc.copy(world).project(camera);
      node.style.transform =
        `translate(-50%,-50%) translate(${(ndc.x * 0.5 + 0.5) * size.width}px,${(-ndc.y * 0.5 + 0.5) * size.height}px)`;
      node.style.opacity = ndc.z > 1 ? "0" : "1";
    }
  });

  return (
    <group position={[x, GALLERY.frameY, z]} rotation={[0, Math.atan2(-x + ox, -z + oz), 0]}>
      {/* the lamp above the picture, which is the only light this wall has */}
      <sprite ref={lamp} position={[0, h * 0.34, 0.42]}>
        <spriteMaterial
          map={glow}
          color={HUE.gold}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* gilt frame */}
      <mesh>
        <boxGeometry args={[w, h, 0.1]} />
        <meshStandardMaterial color={HUE.rim} roughness={0.45} metalness={0.55} />
      </mesh>
      {/* the sitter — a warm shape in the dark, not a face we do not have */}
      <mesh position={[0, 0, 0.056]}>
        <planeGeometry args={[w * 0.84, h * 0.86]} />
        <meshStandardMaterial color={HUE.woodDark} roughness={0.9} />
      </mesh>
      <mesh ref={art} position={[0, -h * 0.02, 0.062]}>
        <planeGeometry args={[w * 0.8, h * 0.82]} />
        <meshBasicMaterial
          map={canvasTex}
          color={HUE.parchment}
          transparent
          opacity={0.85}
          depthWrite={false}
        />
      </mesh>

      {/* The shroud. Crimson for a murder, ash for a banishment — the same two
          colours the whole app uses for those two facts. */}
      <mesh ref={shroud} position={[0, 0, 0.11]}>
        <planeGeometry args={[w * 1.2, h * 1.14]} />
        <meshStandardMaterial
          map={clothTex}
          color={seat.status === "MURDERED" ? HUE.shroudRed : HUE.shroudAsh}
          roughness={1}
          metalness={0}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * The room itself: a curved wall of portraits with the floor falling away
 * into fog. Deliberately underlit — the frames are the only thing worth
 * seeing, so they are the only thing lit.
 */
export function GalleryRoom({
  seats, glow, canvasTex, clothTex, reduced, labels,
}: {
  seats: TableSeat[];
  glow: THREE.Texture;
  canvasTex: THREE.Texture;
  clothTex: THREE.Texture;
  reduced: boolean;
  labels: React.RefObject<LabelMap>;
}) {
  const [ox, oy, oz] = ROOM_ORIGIN.gallery;

  return (
    <group>
      {/* the wall behind the frames, seen from the inside */}
      <mesh position={[ox, oy + 3, oz]}>
        <cylinderGeometry args={[GALLERY.radius + 0.7, GALLERY.radius + 0.7, 10, 64, 1, true]} />
        <meshStandardMaterial color={HUE.woodDark} roughness={0.95} side={THREE.BackSide} />
      </mesh>
      <mesh position={[ox, oy, oz]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[GALLERY.radius + 0.7, 64]} />
        <meshStandardMaterial color={HUE.bg} roughness={1} />
      </mesh>

      {seats.map((seat, i) => (
        <Portrait
          key={seat.id}
          seat={seat}
          index={i}
          count={seats.length}
          glow={glow}
          canvasTex={canvasTex}
          clothTex={clothTex}
          reduced={reduced}
          labels={labels}
        />
      ))}
    </group>
  );
}
