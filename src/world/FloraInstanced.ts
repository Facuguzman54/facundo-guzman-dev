import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/world.config';
import type { CollisionWorld } from '../physics/CollisionTypes';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from './Terrain';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Renders trees, jarilla bushes, grass tufts, and desert boulders using InstancedMesh
 * so hundreds of props cost only ~6 GPU draw calls (huge win on mobile).
 */
export class FloraInstanced {
  constructor(
    private scene: THREE.Scene,
    private terrain: Terrain,
    private road: RoadNetwork,
    private collisions: CollisionWorld
  ) {}

  build(): void {
    const rand = seededRand(42069);

    const isClear = (x: number, z: number, roadPad = 1.0): boolean => {
      if (this.road.isPointOnTrail(x, z, roadPad)) return false;
      // Avoid YPF, vineyard, spawn, roundabout center, mirador summits, and landmark centers
      if (Math.hypot(x - WORLD_CONFIG.spawn.x, z - WORLD_CONFIG.spawn.z) < 16) return false;
      if (Math.hypot(x - WORLD_CONFIG.circunvalacion.centerX, z - WORLD_CONFIG.circunvalacion.centerZ) < 22) return false;
      if (Math.hypot(x - WORLD_CONFIG.ypfStation.x, z - WORLD_CONFIG.ypfStation.z) < 18) return false;
      if (Math.hypot(x - WORLD_CONFIG.vineyard.x, z - WORLD_CONFIG.vineyard.z) < 22) return false;
      if (Math.hypot(x - WORLD_CONFIG.landmarks.trexZone.x, z - WORLD_CONFIG.landmarks.trexZone.z) < 22) return false;
      if (Math.hypot(x - WORLD_CONFIG.landmarks.bochasField.x, z - WORLD_CONFIG.landmarks.bochasField.z) < 16) return false;
      for (const m of WORLD_CONFIG.climbableMountains) {
        if (Math.hypot(x - m.x, z - m.z) < m.summitRadius + 6) return false;
      }
      for (const r of WORLD_CONFIG.ramps) {
        if (Math.hypot(x - r.x, z - r.z) < 10) return false;
      }
      return true;
    };

    // 1. Algarrobo trees (instanced trunks + canopies)
    const treeSpots: Array<{ x: number; z: number; scale: number; rot: number }> = [];
    for (let attempt = 0; attempt < 260 && treeSpots.length < 34; attempt++) {
      const x = -132 + rand() * 232;
      const z = -140 + rand() * 265;
      if (!isClear(x, z, 3.2)) continue;
      if (treeSpots.some((t) => Math.hypot(t.x - x, t.z - z) < 13)) continue;
      treeSpots.push({ x, z, scale: 0.85 + rand() * 0.45, rot: rand() * Math.PI * 2 });
    }

    const barkMat = new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.92 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.84, flatShading: true });

    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.54, 2.6, 7);
    const canopyGeo = new THREE.DodecahedronGeometry(2.3, 1);

    const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, treeSpots.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length * 3);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let canopyIdx = 0;

    treeSpots.forEach((t, idx) => {
      const baseH = this.terrain.getHeight(t.x, t.z);
      dummy.position.set(t.x, baseH + 1.25 * t.scale, t.z);
      dummy.rotation.set(0, t.rot, 0.06);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      const offsets: ReadonlyArray<[number, number, number, number]> = [
        [0, 3.4, 0, 1.15],
        [-1.3, 3.0, 0.5, 0.82],
        [1.3, 3.1, -0.45, 0.85]
      ];
      for (const [ox, oy, oz, rScale] of offsets) {
        const rx = ox * Math.cos(t.rot) - oz * Math.sin(t.rot);
        const rz = ox * Math.sin(t.rot) + oz * Math.cos(t.rot);
        dummy.position.set(t.x + rx * t.scale, baseH + oy * t.scale, t.z + rz * t.scale);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(rScale * t.scale * 1.15, rScale * t.scale * 0.52, rScale * t.scale * 1.15);
        dummy.updateMatrix();
        canopies.setMatrixAt(canopyIdx, dummy.matrix);
        color.setHex(canopyIdx % 2 === 0 ? 0x4d7c0f : 0x365314);
        canopies.setColorAt(canopyIdx, color);
        canopyIdx++;
      }

      const r = 0.68 * t.scale;
      this.collisions.addStaticBox({
        minX: t.x - r,
        maxX: t.x + r,
        minZ: t.z - r,
        maxZ: t.z + r,
        topY: baseH + 3.4 * t.scale
      });
    });

    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    this.scene.add(trunks, canopies);

    // 2. Jarilla bushes (instanced, non-blocking visual flora)
    const bushSpots: Array<{ x: number; z: number; scale: number; rot: number }> = [];
    for (let attempt = 0; attempt < 360 && bushSpots.length < 95; attempt++) {
      const x = -138 + rand() * 244;
      const z = -144 + rand() * 276;
      if (!isClear(x, z, 1.6)) continue;
      bushSpots.push({ x, z, scale: 0.75 + rand() * 0.65, rot: rand() * Math.PI * 2 });
    }

    const bushGeo = new THREE.DodecahedronGeometry(0.75, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.82, flatShading: true });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length * 2);
    bushes.castShadow = true;

    let bIdx = 0;
    for (const b of bushSpots) {
      const baseH = this.terrain.getHeight(b.x, b.z);
      for (let part = 0; part < 2; part++) {
        dummy.position.set(
          b.x + (part === 0 ? 0 : 0.42 * b.scale),
          baseH + (part === 0 ? 0.52 : 0.42) * b.scale,
          b.z + (part === 0 ? 0 : -0.28 * b.scale)
        );
        dummy.rotation.set(0.15 * part, b.rot + part, 0);
        dummy.scale.set(b.scale * 0.95, b.scale * 1.15, b.scale * 0.95);
        dummy.updateMatrix();
        bushes.setMatrixAt(bIdx, dummy.matrix);
        color.setHex(part === 0 ? 0x65a30d : 0x84cc16);
        bushes.setColorAt(bIdx, color);
        bIdx++;
      }
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.scene.add(bushes);

    // 3. Desert boulders (instanced)
    const rockSpots: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];
    for (let attempt = 0; attempt < 220 && rockSpots.length < 48; attempt++) {
      const x = -140 + rand() * 240;
      const z = -145 + rand() * 270;
      if (!isClear(x, z, 2.4)) continue;
      rockSpots.push({
        x,
        z,
        sx: 0.7 + rand() * 1.3,
        sy: 0.5 + rand() * 0.9,
        sz: 0.7 + rand() * 1.3,
        rot: rand() * Math.PI * 2
      });
    }

    const rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x9a643b, roughness: 0.92, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
    rocks.castShadow = true;
    rocks.receiveShadow = true;

    rockSpots.forEach((rk, i) => {
      const baseH = this.terrain.getHeight(rk.x, rk.z);
      dummy.position.set(rk.x, baseH + rk.sy * 0.42, rk.z);
      dummy.rotation.set(0.1, rk.rot, 0.08);
      dummy.scale.set(rk.sx, rk.sy, rk.sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      color.setHex(i % 2 === 0 ? 0x9a643b : 0x7c5337);
      rocks.setColorAt(i, color);

      if (rk.sx > 1.35 || rk.sz > 1.35) {
        const rad = Math.max(rk.sx, rk.sz) * 0.62;
        this.collisions.addStaticBox({
          minX: rk.x - rad,
          maxX: rk.x + rad,
          minZ: rk.z - rad,
          maxZ: rk.z + rad,
          topY: baseH + rk.sy * 1.05
        });
      }
    });
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);
  }
}
