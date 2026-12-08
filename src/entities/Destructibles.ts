import * as THREE from 'three';
import { COPY } from '../config/copy';
import { WORLD_CONFIG } from '../config/world.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { RoadNetwork } from '../world/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { ParticleSystem } from './ParticleSystem';

interface DestructibleProp {
  kind: 'cactus' | 'barrel';
  group: THREE.Group;
  x: number;
  z: number;
  baseH: number;
  intact: boolean;
  respawnTimer: number;
}

export class Destructibles {
  private items: DestructibleProp[] = [];

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
    private terrain: Terrain,
    private road: RoadNetwork,
    private particles: ParticleSystem,
    private audio: AudioManager,
    private events: EventBus
  ) {
    this.build();
  }

  private build(): void {
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.72 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.6 });
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.38, 2.3, 8);
    const ribGeo = new THREE.CylinderGeometry(0.35, 0.4, 2.25, 4);
    const armGeo = new THREE.CylinderGeometry(0.2, 0.22, 1.0, 7);

    const cactusCoords: ReadonlyArray<[number, number]> = [
      [-26, 36], [-44, 54], [-74, 34], [-98, -6], [-110, -56],
      [-76, -104], [-34, -84], [-6, -64], [24, -78], [62, -62],
      [74, -22], [58, 16], [-32, 88], [46, 78], [-82, 92],
      [-126, 68], [-128, -56], [42, -106], [88, -34], [-52, -32],
      [-16, -24], [18, 28], [-64, 14], [80, 62]
    ];

    for (const [cx, cz] of cactusCoords) {
      if (this.road.isPointOnTrail(cx, cz, 2.2)) continue;
      const baseH = this.terrain.getHeight(cx, cz);
      const group = new THREE.Group();
      group.position.set(cx, baseH, cz);

      const trunk = new THREE.Mesh(trunkGeo, cactusMat);
      trunk.position.y = 1.15;
      trunk.castShadow = true;
      const rib = new THREE.Mesh(ribGeo, stripeMat);
      rib.position.y = 1.15;
      const armL = new THREE.Mesh(armGeo, cactusMat);
      armL.position.set(-0.45, 1.35, 0);
      armL.rotation.z = 0.55;
      const armR = new THREE.Mesh(armGeo, cactusMat);
      armR.position.set(0.45, 1.55, 0);
      armR.rotation.z = -0.55;

      group.add(trunk, rib, armL, armR);
      this.scene.add(group);
      this.items.push({ kind: 'cactus', group, x: cx, z: cz, baseH, intact: true, respawnTimer: 0 });
    }

    // Wooden wine barrels near the vineyard!
    const barrelWood = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.78 });
    const barrelRing = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.7 });
    const barrelGeo = new THREE.CylinderGeometry(0.46, 0.44, 1.15, 10);
    const hoopGeo = new THREE.TorusGeometry(0.46, 0.035, 6, 12);

    const v = WORLD_CONFIG.vineyard;
    const barrelOffsets: ReadonlyArray<[number, number]> = [
      [-16, -8], [-16, -6.5], [-14.8, -7.2],
      [15, 6], [16.2, 6.8], [15.5, 8.1],
      [-2, 13], [0, 13.4], [2, 13.1],
      [16, -10], [17.3, -9.4]
    ];

    for (const [ox, oz] of barrelOffsets) {
      const bx = v.x + ox;
      const bz = v.z + oz;
      const baseH = this.terrain.getHeight(bx, bz);
      const group = new THREE.Group();
      group.position.set(bx, baseH, bz);

      const body = new THREE.Mesh(barrelGeo, barrelWood);
      body.position.y = 0.58;
      body.castShadow = true;
      const hoop1 = new THREE.Mesh(hoopGeo, barrelRing);
      hoop1.rotation.x = Math.PI / 2;
      hoop1.position.y = 0.32;
      const hoop2 = hoop1.clone();
      hoop2.position.y = 0.85;

      group.add(body, hoop1, hoop2);
      this.scene.add(group);
      this.items.push({ kind: 'barrel', group, x: bx, z: bz, baseH, intact: true, respawnTimer: 0 });
    }
  }

  update(dt: number): void {
    const bp = this.state.bike.pos;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (!item.intact) {
        item.respawnTimer -= dt;
        if (item.respawnTimer <= 0) {
          item.intact = true;
          item.group.visible = true;
        }
        continue;
      }

      const dist = Math.hypot(bp.x - item.x, bp.z - item.z);
      if (dist < 1.6 && bp.y < item.baseH + 2.2) {
        item.intact = false;
        item.group.visible = false;
        item.respawnTimer = 18;

        if (item.kind === 'cactus') {
          this.particles.spawnCactusBurst(item.x, item.baseH, item.z, this.state.bike.vel);
          this.audio.playTone(190, 'square', 0.14, 0.11);
          this.events.emit('score:add', { points: 50, message: COPY.toasts.cactusSmash });
        } else {
          this.particles.spawnBarrelBurst(item.x, item.baseH, item.z, this.state.bike.vel);
          this.audio.playTone(150, 'triangle', 0.15, 0.12);
          this.events.emit('score:add', { points: 40, message: COPY.toasts.barrelSmash });
        }
      }
    }
  }
}
