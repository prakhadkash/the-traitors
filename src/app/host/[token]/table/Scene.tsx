"use client";

import { useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Phase } from "@/lib/types";
import type { TableSeat } from "@/lib/queries";
import {
  GALLERY, HUE, MOOD, ROOM_ORIGIN, VAULT,
  flameTarget, ringRadius, seatPosition,
} from "./stage";
import type { RoomName } from "./stage";
import { GalleryRoom } from "./Gallery";
import { VaultRoom } from "./Vault";

export type LabelMap = Record<string, HTMLDivElement | null>;

/** A soft radial falloff, drawn once into a canvas. No asset to ship or miss. */
function useGlowTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

/**
 * A sitter, painted rather than photographed. We have no likenesses and never
 * will, so the canvas is a warm shape emerging from a dark ground — which is
 * what an unlit oil portrait looks like from across a room anyway.
 */
function usePortraitTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 168;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 128, 168);
    const body = ctx.createRadialGradient(64, 132, 6, 64, 132, 74);
    body.addColorStop(0, "rgba(255,255,255,0.38)");
    body.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, 128, 168);
    const head = ctx.createRadialGradient(64, 70, 4, 64, 70, 34);
    head.addColorStop(0, "rgba(255,255,255,0.72)");
    head.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = head;
    ctx.fillRect(0, 0, 128, 168);
    // The vignette every old frame has, which is what sells it as paint.
    const vig = ctx.createRadialGradient(64, 84, 30, 64, 84, 92);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.85)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 128, 168);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

/**
 * Cloth. Vertical folds with a lit crest and a dark trough, so a shroud reads
 * as fabric hanging over a frame rather than a rectangle laid on top of one.
 */
function useClothTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, 96, 128);
    for (let x = 0; x < 96; x++) {
      const fold = Math.sin((x / 96) * Math.PI * 7) * 0.5 + Math.sin((x / 96) * Math.PI * 2.3) * 0.5;
      const v = Math.round(128 + fold * 62);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1, 128);
    }
    // The cloth catches the lamp along its top edge and falls away below.
    const drop = ctx.createLinearGradient(0, 0, 0, 128);
    drop.addColorStop(0, "rgba(255,255,255,0.32)");
    drop.addColorStop(0.35, "rgba(0,0,0,0)");
    drop.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.fillStyle = drop;
    ctx.fillRect(0, 0, 96, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

const damp = (current: number, target: number, lambda: number, dt: number) =>
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

/**
 * One player. A candle on the table, a chair behind it, and a pool of light
 * that says whether they are still in the game — that is the entire vocabulary.
 * It is handed a seat that has already been stripped of role server-side.
 */
function Seat({
  seat, index, count, phase, glow, reduced, labels,
}: {
  seat: TableSeat;
  index: number;
  count: number;
  phase: Phase;
  glow: THREE.Texture;
  reduced: boolean;
  labels: React.RefObject<LabelMap>;
}) {
  const group = useRef<THREE.Group>(null);
  const flame = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Sprite>(null);
  const pool = useRef<THREE.Mesh>(null);
  const lit = useRef(flameTarget(seat, phase));
  const placed = useRef(false);
  const ndc = useMemo(() => new THREE.Vector3(), []);
  // Every candle flickers on its own clock, or they pulse as one and read as
  // a strobe rather than as fire.
  const offset = useMemo(() => index * 12.9898, [index]);

  const { camera, size } = useThree();

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(delta, 0.1);

    const [x, , z] = seatPosition(index, count);
    if (!placed.current) {
      g.position.set(x, 0, z);
      placed.current = true;
    } else {
      // Seats slide round the ring as people join, so the table visibly makes
      // room rather than jumping to a new arrangement.
      g.position.x = damp(g.position.x, x, 3, dt);
      g.position.z = damp(g.position.z, z, 3, dt);
    }
    g.rotation.y = Math.atan2(g.position.x, g.position.z);

    lit.current = damp(lit.current, flameTarget(seat, phase), 2.2, dt);
    const level = lit.current;

    const t = state.clock.elapsedTime;
    // An uncast vote gutters hard; a cast one burns almost steady.
    const unrest = phase === "ROUND_TABLE" && !seat.has_voted ? 0.42 : 0.14;
    const flicker = reduced
      ? 1
      : 1 + Math.sin(t * 9 + offset) * unrest * 0.5 + Math.sin(t * 23.3 + offset * 2) * unrest * 0.22;

    if (flame.current) {
      const s = Math.max(level, 0) * flicker;
      flame.current.scale.set(0.85 + s * 0.35, Math.max(0.001, s), 0.85 + s * 0.35);
      (flame.current.material as THREE.MeshBasicMaterial).opacity = Math.min(1, level * 1.4);
      flame.current.visible = level > 0.01;
    }
    if (halo.current) {
      const s = 2.3 + level * 2.4 * flicker;
      halo.current.scale.set(s, s, s);
      (halo.current.material as THREE.SpriteMaterial).opacity = level * 0.55;
      halo.current.visible = level > 0.01;
    }
    if (pool.current) {
      const mat = pool.current.material as THREE.MeshBasicMaterial;
      // A murdered seat leaves a red stain where the light used to be; a
      // banished one just leaves ash.
      const dead = seat.status === "MURDERED" ? 0.3 : seat.status === "ALIVE" ? 0 : 0.14;
      mat.opacity = Math.max(level * 0.9 * flicker, dead);
      mat.color.set(
        seat.status === "MURDERED" && level < 0.05 ? HUE.crimson
          : seat.status !== "ALIVE" && level < 0.05 ? HUE.ash
          : HUE.gold,
      );
    }

    // Names are DOM, not geometry: crisp at any distance, in the same
    // typeface as the rest of the app, and readable by a screen reader.
    const node = labels.current?.[seat.id];
    if (node) {
      const r = ringRadius(count) * 1.26;
      const a = Math.atan2(g.position.x, g.position.z);
      ndc.set(Math.sin(a) * r, ringRadius(count) * 0.22, Math.cos(a) * r).project(camera);
      const behind = ndc.z > 1;
      node.style.transform =
        `translate(-50%,-50%) translate(${(ndc.x * 0.5 + 0.5) * size.width}px,${(-ndc.y * 0.5 + 0.5) * size.height}px)`;
      node.style.opacity = behind ? "0" : "1";
    }
  });

  const dead = seat.status !== "ALIVE";
  // Everything about the seat is authored against a nine-player table and then
  // scaled, so the composition on the wall is the same whoever is playing.
  const scale = ringRadius(count) / 5.22;

  return (
    <group ref={group} scale={scale}>
      {/* chair, just outside the table edge */}
      <mesh position={[0, 0.45, 0.34]} rotation={[0.12, 0, 0]} castShadow={false}>
        <boxGeometry args={[0.68, 0.9, 0.09]} />
        <meshStandardMaterial
          color={dead ? HUE.woodDark : HUE.wood}
          roughness={0.85}
          metalness={0.05}
        />
      </mesh>
      {/* the pool of candlelight on the table */}
      <mesh ref={pool} position={[0, 0.012, -0.55]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.5, 2.5]} />
        <meshBasicMaterial
          map={glow}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* candle */}
      <mesh position={[0, 0.33, -0.55]}>
        <cylinderGeometry args={[0.095, 0.105, 0.66, 16]} />
        <meshStandardMaterial
          color={dead ? HUE.ash : HUE.parchment}
          roughness={0.6}
          emissive={HUE.gold}
          emissiveIntensity={dead ? 0 : 0.06}
        />
      </mesh>
      <mesh ref={flame} position={[0, 0.8, -0.55]}>
        <sphereGeometry args={[0.115, 14, 14]} />
        <meshBasicMaterial
          color={HUE.goldHot}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <sprite ref={halo} position={[0, 0.82, -0.55]}>
        <spriteMaterial
          map={glow}
          color={HUE.gold}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
    </group>
  );
}

/** The table itself, plus the pot burning at the middle of it. */
function Board({ count, phase, glow }: { count: number; phase: Phase; glow: THREE.Texture }) {
  // The tabletop stops just inside the ring of candles, at every table size.
  const r = ringRadius(count) * 0.885;
  const heart = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!heart.current) return;
    const t = state.clock.elapsedTime;
    const base = phase === "NIGHT" ? 0.1 : phase === "REVEAL" ? 0.6 : 0.3;
    (heart.current.material as THREE.MeshBasicMaterial).opacity =
      base * (1 + Math.sin(t * 1.6) * 0.12);
    (heart.current.material as THREE.MeshBasicMaterial).color.set(
      phase === "REVEAL" ? HUE.crimson : phase === "NIGHT" ? HUE.slate : HUE.gold,
    );
  });

  return (
    <group>
      <mesh position={[0, -0.15, 0]} receiveShadow={false}>
        <cylinderGeometry args={[r, r * 0.97, 0.3, 96]} />
        <meshStandardMaterial color={HUE.wood} roughness={0.62} metalness={0.12} />
      </mesh>
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[r - 0.12, r - 0.02, 96]} />
        <meshBasicMaterial color={HUE.rim} transparent opacity={0.55} />
      </mesh>
      {/* the pot */}
      <mesh ref={heart} position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[r * 0.78, r * 0.78]} />
        <meshBasicMaterial
          map={glow}
          transparent
          opacity={0.4}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh position={[0, -2.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[r * 6, 64]} />
        <meshStandardMaterial color={HUE.bg} roughness={1} />
      </mesh>
    </group>
  );
}

/**
 * Where the camera stands in each room, and what it aims at. Returned in world
 * space so the rig can move between rooms without knowing anything about them.
 */
export function cameraPose(room: RoomName, count: number, phase: Phase, drift: number) {
  const mood = MOOD[phase];
  const [ox, , oz] = ROOM_ORIGIN[room];

  if (room === "vault") {
    return {
      pos: [ox + drift * 2.4, 5.6, oz + 11.6] as [number, number, number],
      look: [ox, 1.15, oz] as [number, number, number],
      keyPos: [ox, 6.6, oz + 3.4] as [number, number, number],
      keyDist: VAULT.plinth * 9,
    };
  }

  if (room === "gallery") {
    return {
      pos: [ox + drift * 1.6, GALLERY.eye, oz + 1.6] as [number, number, number],
      look: [ox, GALLERY.aim, oz - GALLERY.radius] as [number, number, number],
      keyPos: [ox, 5.4, oz - GALLERY.radius * 0.4] as [number, number, number],
      keyDist: GALLERY.radius * 2.6,
    };
  }

  // The table: framed so the whole ring — and the name plate riding outside
  // every seat — stays clear of the title above it and the pot below. Distances
  // are multiples of the ring, so any cast size composes the same way.
  const r = ringRadius(count);
  const dist = r * 3.95 * mood.lift;
  const high = r * 2.36 * mood.lift;
  return {
    pos: [ox + Math.sin(drift) * dist, high, oz + Math.cos(drift) * dist] as [number, number, number],
    look: [ox, mood.look * r, oz] as [number, number, number],
    keyPos: [ox, r * 0.9 + 3, oz] as [number, number, number],
    keyDist: r * 6,
  };
}

/**
 * Lighting and camera. Both ease between phases; neither ever cuts. A phase
 * that changes room sends the camera across the gap between them — far enough
 * that the fog swallows whatever is in between, so the move reads as a walk
 * down a dark corridor rather than a cut.
 */
function Rig({
  count, phase, room, reduced,
}: {
  count: number;
  phase: Phase;
  room: RoomName;
  reduced: boolean;
}) {
  const key = useRef<THREE.PointLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const { camera, scene } = useThree();
  const fog = useMemo(() => new THREE.Fog(HUE.bg, 16, 40), []);
  const aim = useRef(new THREE.Vector3(...cameraPose(room, count, phase, 0).look));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const mood = MOOD[phase];
    scene.fog = fog;
    fog.near = damp(fog.near, mood.fogNear, 1.5, dt);
    fog.far = damp(fog.far, mood.fogFar, 1.5, dt);

    if (amb.current) amb.current.intensity = damp(amb.current.intensity, mood.ambient, 1.6, dt);

    // A slow drift, so a static room still feels like one someone is standing in.
    const drift = reduced ? 0 : Math.sin(state.clock.elapsedTime * 0.055) * 0.16;
    const pose = cameraPose(room, count, phase, drift);

    camera.position.x = damp(camera.position.x, pose.pos[0], 1.1, dt);
    camera.position.y = damp(camera.position.y, pose.pos[1], 1.1, dt);
    camera.position.z = damp(camera.position.z, pose.pos[2], 1.1, dt);
    aim.current.x = damp(aim.current.x, pose.look[0], 1.1, dt);
    aim.current.y = damp(aim.current.y, pose.look[1], 1.1, dt);
    aim.current.z = damp(aim.current.z, pose.look[2], 1.1, dt);
    camera.lookAt(aim.current);

    if (key.current) {
      key.current.intensity = damp(key.current.intensity, mood.key * 26, 1.6, dt);
      key.current.color.lerp(new THREE.Color(mood.keyHue), 1 - Math.exp(-1.6 * dt));
      // The key light travels with the camera: one room is lit at a time.
      key.current.position.x = damp(key.current.position.x, pose.keyPos[0], 1.6, dt);
      key.current.position.y = damp(key.current.position.y, pose.keyPos[1], 1.6, dt);
      key.current.position.z = damp(key.current.position.z, pose.keyPos[2], 1.6, dt);
      key.current.distance = damp(key.current.distance, pose.keyDist, 1.6, dt);
    }
  });

  const start = cameraPose(room, count, phase, 0);

  return (
    <>
      <ambientLight ref={amb} intensity={0.3} color={HUE.parchment} />
      <hemisphereLight args={[HUE.slate, HUE.bg, 0.18]} />
      <pointLight
        ref={key}
        position={start.keyPos}
        intensity={20}
        color={HUE.gold}
        distance={start.keyDist}
        decay={1.6}
      />
    </>
  );
}

export function Scene({
  seats, phase, room, pot, labels, galleryLabels, reduced,
}: {
  seats: TableSeat[];
  phase: Phase;
  room: RoomName;
  pot: number;
  labels: React.RefObject<LabelMap>;
  galleryLabels: React.RefObject<LabelMap>;
  reduced: boolean;
}) {
  // Framed correctly on the very first paint rather than easing in from a
  // default. This is a screen on a wall: it should be right when it lights up,
  // and it must not depend on the render loop having run to look correct.
  const start = cameraPose(room, seats.length, phase, 0);

  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 38, near: 0.1, far: 400, position: start.pos }}
      onCreated={({ camera }) => camera.lookAt(...start.look)}
      style={{ position: "absolute", inset: 0 }}
    >
      <SceneBody
        seats={seats}
        phase={phase}
        room={room}
        pot={pot}
        labels={labels}
        galleryLabels={galleryLabels}
        reduced={reduced}
      />
    </Canvas>
  );
}

function SceneBody({
  seats, phase, room, pot, labels, galleryLabels, reduced,
}: {
  seats: TableSeat[];
  phase: Phase;
  room: RoomName;
  pot: number;
  labels: React.RefObject<LabelMap>;
  galleryLabels: React.RefObject<LabelMap>;
  reduced: boolean;
}) {
  const glow = useGlowTexture();
  const portrait = usePortraitTexture();
  const cloth = useClothTexture();
  const count = seats.length;

  // Both rooms stay in the world. They are far enough apart that only the one
  // the camera is in is ever visible, and keeping them mounted is what lets the
  // camera travel between them instead of cutting.
  return (
    <>
      <color attach="background" args={[HUE.bg]} />
      <Rig count={count} phase={phase} room={room} reduced={reduced} />

      <Board count={count} phase={phase} glow={glow} />
      {seats.map((seat, i) => (
        <Seat
          key={seat.id}
          seat={seat}
          index={i}
          count={count}
          phase={phase}
          glow={glow}
          reduced={reduced}
          labels={labels}
        />
      ))}

      <GalleryRoom
        seats={seats}
        glow={glow}
        canvasTex={portrait}
        clothTex={cloth}
        reduced={reduced}
        labels={galleryLabels}
      />

      <VaultRoom pot={pot} reduced={reduced} />
    </>
  );
}
