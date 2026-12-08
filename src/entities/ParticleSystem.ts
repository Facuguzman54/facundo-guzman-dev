import * as THREE from 'three';
import { PHYSICS_CONFIG } from '../config/physics.config';
import type { Terrain } from '../world/Terrain';

interface DustSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  bounce: number;
  radius: number;
}

/**
 * Object-pooled InstancedMesh particle system:
 * - All dust/Zonda particles share ONE InstancedMesh (1 draw call, zero per-particle
 *   Material/Mesh allocations or GC pauses on low-end mobile phones).
 */
export class ParticleSystem {
  private readonly dustSlots: DustSlot[] = [];
  private readonly dustMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private activeDustCount = 0;

  private debris: DebrisParticle[] = [];
  private readonly maxDebris = 28;
  private readonly debrisShadows: boolean;

  private cactusChunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.52, 6);
  private barrelPlankGeo = new THREE.BoxGeometry(0.18, 0.62, 0.14);
  private tomatoGeo = new THREE.SphereGeometry(0.22, 7, 5);

  private cactusChunkMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });
  private barrelPlankMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.8 });
  private tomatoMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.25 });

  constructor(
    private scene: THREE.Scene,
    private terrain: Terrain,
    private maxDust = 70,
    debrisShadows = true
  ) {
    this.debrisShadows = debrisShadows;

    const dustGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, this.maxDust);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const white = new THREE.Color(0xffffff);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();

    for (let i = 0; i < this.maxDust; i++) {
      this.dustSlots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.48,
        color: new THREE.Color(0xffffff)
      });
      this.dustMesh.setMatrixAt(i, this.dummy.matrix);
      this.dustMesh.setColorAt(i, white);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
    this.dustMesh.count = 0;
    this.scene.add(this.dustMesh);
  }

  spawnDust(origin: THREE.Vector3, colorHex: number, extraVel?: THREE.Vector3, maxLife = 0.48): void {
    for (let i = 0; i < this.maxDust; i++) {
      const slot = this.dustSlots[i];
      if (!slot.active) {
        slot.active = true;
        slot.pos.set(
          origin.x + (Math.random() - 0.5) * 0.65,
          origin.y + 0.25,
          origin.z + (Math.random() - 0.5) * 0.65
        );
        slot.vel.set(
          (Math.random() - 0.5) * 3,
          1.4 + Math.random() * 2.4,
          (Math.random() - 0.5) * 3
        );
        if (extraVel) slot.vel.add(extraVel);
        slot.life = maxLife;
        slot.maxLife = maxLife;
        slot.color.setHex(colorHex);
        this.activeDustCount++;
        return;
      }
    }
  }

  private pushDebris(p: DebrisParticle): void {
    if (this.debris.length >= this.maxDebris) {
      const oldest = this.debris.shift();
      if (oldest) this.scene.remove(oldest.mesh);
    }
    this.scene.add(p.mesh);
    this.debris.push(p);
  }

  spawnCactusBurst(x: number, y: number, z: number, impactVel: THREE.Vector3): void {
    const count = this.debrisShadows ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.cactusChunkGeo, this.cactusChunkMat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.6 + Math.random() * 1.4, z + (Math.random() - 0.5) * 0.5);
      mesh.castShadow = this.debrisShadows;
      this.pushDebris({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.55 + (Math.random() - 0.5) * 11,
          6.5 + Math.random() * 6,
          impactVel.z * 0.55 + (Math.random() - 0.5) * 11
        ),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        life: 1.4,
        bounce: 0.35,
        radius: 0.2
      });
    }
    const origin = new THREE.Vector3(x, y + 0.8, z);
    for (let i = 0; i < 4; i++) this.spawnDust(origin, 0x4ade80);
  }

  spawnBarrelBurst(x: number, y: number, z: number, impactVel: THREE.Vector3): void {
    const count = this.debrisShadows ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.barrelPlankGeo, this.barrelPlankMat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.5 + Math.random() * 0.7, z + (Math.random() - 0.5) * 0.5);
      mesh.castShadow = this.debrisShadows;
      this.pushDebris({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.5 + (Math.random() - 0.5) * 10,
          5.5 + Math.random() * 5,
          impactVel.z * 0.5 + (Math.random() - 0.5) * 10
        ),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16),
        life: 1.4,
        bounce: 0.32,
        radius: 0.16
      });
    }
    const origin = new THREE.Vector3(x, y + 0.6, z);
    for (let i = 0; i < 4; i++) this.spawnDust(origin, 0x7e22ce);
  }

  spawnTomatoBurst(origin: THREE.Vector3, impactVel: THREE.Vector3): void {
    const count = this.debrisShadows ? 14 : 8;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.tomatoGeo, this.tomatoMat);
      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 1.4,
        origin.y + 1.8 + Math.random() * 1.0,
        origin.z + (Math.random() - 0.5) * 1.4
      );
      mesh.castShadow = this.debrisShadows;
      this.pushDebris({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.45 + (Math.random() - 0.5) * 16,
          8.5 + Math.random() * 7.5,
          impactVel.z * 0.45 + (Math.random() - 0.5) * 16
        ),
        rotVel: new THREE.Vector3(0, 0, 0),
        life: 1.9,
        bounce: 0.45,
        radius: 0.18
      });
    }
  }

  update(dt: number): void {
    // Update pooled dust InstancedMesh (1 draw call, zero allocations)
    if (this.activeDustCount > 0 || this.dustMesh.count > 0) {
      let renderIdx = 0;
      for (let i = 0; i < this.maxDust; i++) {
        const s = this.dustSlots[i];
        if (!s.active) continue;
        s.life -= dt;
        if (s.life <= 0) {
          s.active = false;
          this.activeDustCount = Math.max(0, this.activeDustCount - 1);
          continue;
        }
        s.pos.addScaledVector(s.vel, dt);
        const t = s.life / s.maxLife;
        // Smooth puff grow then shrink cleanly to 0 at end of life
        const scale = t > 0.3 ? 1 + (1 - t) * 1.6 : (t / 0.3) * 2.1;
        this.dummy.position.copy(s.pos);
        this.dummy.scale.setScalar(scale);
        this.dummy.updateMatrix();
        this.dustMesh.setMatrixAt(renderIdx, this.dummy.matrix);
        this.dustMesh.setColorAt(renderIdx, s.color);
        renderIdx++;
      }
      this.dustMesh.count = renderIdx;
      this.dustMesh.instanceMatrix.needsUpdate = true;
      if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= PHYSICS_CONFIG.gravity * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      const floorY = this.terrain.getHeight(d.mesh.position.x, d.mesh.position.z) + d.radius;
      if (d.mesh.position.y <= floorY) {
        d.mesh.position.y = floorY;
        d.vel.y *= -d.bounce;
        d.vel.x *= 0.74;
        d.vel.z *= 0.74;
      }
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }
  }
}
