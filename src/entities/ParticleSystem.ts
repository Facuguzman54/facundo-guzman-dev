import * as THREE from 'three';
import { PHYSICS_CONFIG } from '../config/physics.config';
import type { Terrain } from '../world/Terrain';

interface DustParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  bounce: number;
  radius: number;
}

export class ParticleSystem {
  private dust: DustParticle[] = [];
  private debris: DebrisParticle[] = [];

  private dustGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
  private cactusChunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.52, 6);
  private barrelPlankGeo = new THREE.BoxGeometry(0.18, 0.62, 0.14);
  private tomatoGeo = new THREE.SphereGeometry(0.22, 8, 6);

  private cactusChunkMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });
  private barrelPlankMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.8 });
  private tomatoMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.25 });

  constructor(
    private scene: THREE.Scene,
    private terrain: Terrain,
    private maxDust = 70
  ) {}

  spawnDust(origin: THREE.Vector3, colorHex: number, extraVel?: THREE.Vector3, maxLife = 0.48): void {
    if (this.dust.length >= this.maxDust) return;
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.8 });
    const mesh = new THREE.Mesh(this.dustGeo, mat);
    mesh.position.set(
      origin.x + (Math.random() - 0.5) * 0.65,
      origin.y + 0.25,
      origin.z + (Math.random() - 0.5) * 0.65
    );
    this.scene.add(mesh);

    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 3,
      1.4 + Math.random() * 2.4,
      (Math.random() - 0.5) * 3
    );
    if (extraVel) vel.add(extraVel);

    this.dust.push({ mesh, vel, life: maxLife, maxLife });
  }

  spawnCactusBurst(x: number, y: number, z: number, impactVel: THREE.Vector3): void {
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(this.cactusChunkGeo, this.cactusChunkMat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.6 + Math.random() * 1.4, z + (Math.random() - 0.5) * 0.5);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.55 + (Math.random() - 0.5) * 11,
          6.5 + Math.random() * 6,
          impactVel.z * 0.55 + (Math.random() - 0.5) * 11
        ),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        life: 1.5,
        bounce: 0.35,
        radius: 0.2
      });
    }
    const origin = new THREE.Vector3(x, y + 0.8, z);
    for (let i = 0; i < 5; i++) this.spawnDust(origin, 0x4ade80);
  }

  spawnBarrelBurst(x: number, y: number, z: number, impactVel: THREE.Vector3): void {
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(this.barrelPlankGeo, this.barrelPlankMat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.5 + Math.random() * 0.7, z + (Math.random() - 0.5) * 0.5);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.5 + (Math.random() - 0.5) * 10,
          5.5 + Math.random() * 5,
          impactVel.z * 0.5 + (Math.random() - 0.5) * 10
        ),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16),
        life: 1.5,
        bounce: 0.32,
        radius: 0.16
      });
    }
    const origin = new THREE.Vector3(x, y + 0.6, z);
    for (let i = 0; i < 5; i++) this.spawnDust(origin, 0x7e22ce);
  }

  spawnTomatoBurst(origin: THREE.Vector3, impactVel: THREE.Vector3): void {
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(this.tomatoGeo, this.tomatoMat);
      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 1.4,
        origin.y + 1.8 + Math.random() * 1.0,
        origin.z + (Math.random() - 0.5) * 1.4
      );
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(
          impactVel.x * 0.45 + (Math.random() - 0.5) * 16,
          8.5 + Math.random() * 7.5,
          impactVel.z * 0.45 + (Math.random() - 0.5) * 16
        ),
        rotVel: new THREE.Vector3(0, 0, 0),
        life: 2.1,
        bounce: 0.45,
        radius: 0.18
      });
    }
  }

  update(dt: number): void {
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const p = this.dust[i];
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = Math.max(0, p.life / p.maxLife);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = t * 0.8;
      p.mesh.scale.setScalar(1 + (1 - t) * 1.8);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.dust.splice(i, 1);
      }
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
