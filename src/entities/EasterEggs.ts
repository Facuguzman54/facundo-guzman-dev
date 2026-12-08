import * as THREE from 'three';
import { COPY } from '../config/copy';
import { WORLD_CONFIG } from '../config/world.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { Terrain } from '../world/Terrain';
import type { ParticleSystem } from './ParticleSystem';

interface StoneBall {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
}

export class EasterEggs {
  // Google Chrome T-Rex 3D state
  private trexAnchor = new THREE.Vector3();
  private trexGroup = new THREE.Group();
  private trexLegL = new THREE.Group();
  private trexLegR = new THREE.Group();
  private trexBanner!: THREE.Sprite;
  private trexRunT = 0;
  private trexJumpY = 0;
  private trexJumpVy = 0;
  private trexExcitedTimer = 0;
  private trexCactusPositions: number[] = [-10, -2, 6, 13];

  // Physics stone spheres ("bochas")
  private stoneBalls: StoneBall[] = [];
  private visitedMiradores = new Set<string>();

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
    private terrain: Terrain,
    private particles: ParticleSystem,
    private audio: AudioManager,
    private events: EventBus
  ) {
    this.buildChromeTRexZone();
    this.buildBochasField();
  }

  /**
   * Builds a classic voxel/pixel-art 3D Google Chrome offline T-Rex running & hopping pixel cacti!
   */
  private buildChromeTRexZone(): void {
    const tz = WORLD_CONFIG.landmarks.trexZone;
    const baseH = this.terrain.getHeight(tz.x, tz.z);
    this.trexAnchor.set(tz.x, baseH, tz.z);

    const trackGroup = new THREE.Group();
    trackGroup.position.set(tz.x, baseH + 0.06, tz.z);

    // Monochrome retro dashed horizon strip on the desert floor
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x535353 });
    const line = new THREE.Mesh(new THREE.BoxGeometry(36, 0.05, 0.25), stripMat);
    trackGroup.add(line);
    for (let i = -16; i <= 16; i += 4) {
      const pebble = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.18), stripMat);
      pebble.position.set(i, 0, i % 8 === 0 ? 0.8 : -0.7);
      trackGroup.add(pebble);
    }

    // Pixel-art monochrome cacti along the T-Rex track
    const pixelCactusMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.7 });
    for (const cx of this.trexCactusPositions) {
      const cg = new THREE.Group();
      cg.position.set(cx, 0, 0);
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.8, 0.45), pixelCactusMat);
      stem.position.y = 0.9;
      stem.castShadow = true;
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 0.35), pixelCactusMat);
      armL.position.set(-0.42, 1.05, 0);
      const armR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 0.35), pixelCactusMat);
      armR.position.set(0.42, 1.2, 0);
      cg.add(stem, armL, armR);
      trackGroup.add(cg);
    }
    this.scene.add(trackGroup);

    // Build iconic voxel T-Rex (facing +X along track)
    const dinoMat = new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.65 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const px = 0.28; // voxel size

    const addVoxel = (parent: THREE.Object3D, gx: number, gy: number, w: number, h: number, d = 1.6, mat = dinoMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w * px, h * px, d * px), mat);
      m.position.set(gx * px, gy * px, 0);
      m.castShadow = true;
      parent.add(m);
    };

    const body = new THREE.Group();
    // Tail
    addVoxel(body, -6, 4.5, 2, 2.2);
    addVoxel(body, -4.5, 4.2, 2.5, 2.6);
    // Torso
    addVoxel(body, -1.5, 5.2, 4.5, 4.8);
    addVoxel(body, 0.8, 6.2, 3.0, 4.5);
    // Tiny arms
    addVoxel(body, 2.8, 5.6, 2.0, 0.8, 1.8);
    addVoxel(body, 3.4, 5.0, 0.8, 1.2, 1.8);
    // Neck & blocky head
    addVoxel(body, 2.8, 9.6, 4.8, 4.0);
    // Jaw
    addVoxel(body, 4.2, 7.6, 3.4, 1.2);
    // Iconic white eye pixels (both sides)
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(px * 0.9, px * 0.9, px * 1.75), eyeMat);
    eyeL.position.set(2.3 * px, 10.6 * px, 0);
    body.add(eyeL);

    // Animated legs
    this.trexLegL.position.set(-1.1 * px, 3.2 * px, 0.35 * px);
    addVoxel(this.trexLegL, 0, -1.4, 1.3, 2.8, 0.7);
    addVoxel(this.trexLegL, 0.5, -2.8, 1.9, 0.8, 0.7);

    this.trexLegR.position.set(0.6 * px, 3.2 * px, -0.35 * px);
    addVoxel(this.trexLegR, 0, -1.4, 1.3, 2.8, 0.7);
    addVoxel(this.trexLegR, 0.5, -2.8, 1.9, 0.8, 0.7);

    this.trexGroup.add(body, this.trexLegL, this.trexLegR);
    this.trexGroup.position.set(tz.x - 14, baseH, tz.z);
    this.scene.add(this.trexGroup);

    // Floating retro "NO INTERNET" label (starts invisible until player is close)
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 110;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.beginPath();
    ctx.roundRect(16, 12, 480, 86, 18);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO INTERNET', 256, 56);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.trexBanner = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0 })
    );
    this.trexBanner.scale.set(6.4, 1.4, 1);
    this.trexBanner.position.set(tz.x, baseH + 5.6, tz.z);
    this.scene.add(this.trexBanner);
  }

  /**
   * Giant sandstone spheres ("bochas") you can bump and roll around the desert!
   */
  private buildBochasField(): void {
    const bf = WORLD_CONFIG.landmarks.bochasField;
    const mat = new THREE.MeshStandardMaterial({ color: 0xa87143, roughness: 0.88, flatShading: true });
    const geo = new THREE.IcosahedronGeometry(1, 2);

    const offsets: ReadonlyArray<[number, number, number]> = [
      [-6, -4, 1.45],
      [2, -6, 1.65],
      [6, 1, 1.35],
      [-2, 5, 1.55],
      [8, 6, 1.25]
    ];

    for (const [ox, oz, radius] of offsets) {
      const bx = bf.x + ox;
      const bz = bf.z + oz;
      const by = this.terrain.getHeight(bx, bz) + radius;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.setScalar(radius);
      mesh.position.set(bx, by, bz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      this.stoneBalls.push({
        mesh,
        pos: new THREE.Vector3(bx, by, bz),
        vel: new THREE.Vector3(),
        radius
      });
    }
  }

  private unlockSecret(id: string, points: number, message: string): void {
    if (this.state.foundSecrets.has(id)) return;
    this.state.foundSecrets.add(id);
    this.audio.playRetroSecret();
    this.events.emit('secret:found', {
      id,
      count: this.state.foundSecrets.size,
      total: this.state.totalSecrets,
      message,
      points
    });
    this.events.emit('score:add', { points, message });
  }

  update(dt: number, now: number): void {
    this.updateChromeTRex(dt, now);
    this.updateStoneBalls(dt);
    this.checkPierSecret();
    this.checkMiradores();
  }

  private updateChromeTRex(dt: number, now: number): void {
    // Runs continuously along its 32m desert track, looping smoothly
    const trackHalf = 17;
    const runSpeed = this.trexExcitedTimer > 0 ? 11.5 : 8.5;
    this.trexRunT += dt * runSpeed;
    const localX = ((this.trexRunT % (trackHalf * 2)) - trackHalf);
    const worldX = this.trexAnchor.x + localX;
    const worldZ = this.trexAnchor.z;
    const groundY = this.terrain.getHeight(worldX, worldZ);

    // Auto-jump right before each pixel cactus!
    if (this.trexJumpY <= 0.01) {
      const nearCactus = this.trexCactusPositions.some((cx) => {
        const diff = cx - localX;
        return diff > 0.8 && diff < 2.9;
      });
      if (nearCactus) {
        this.trexJumpVy = 14.5;
      }
    }

    if (this.trexJumpY > 0 || this.trexJumpVy > 0) {
      this.trexJumpVy -= 36 * dt;
      this.trexJumpY += this.trexJumpVy * dt;
      if (this.trexJumpY <= 0) {
        this.trexJumpY = 0;
        this.trexJumpVy = 0;
      }
    }

    if (this.trexExcitedTimer > 0) {
      this.trexExcitedTimer = Math.max(0, this.trexExcitedTimer - dt);
    }

    // Crisp retro leg alternation
    const stride = this.trexJumpY > 0.1 ? 0 : Math.sin(now * 0.025) > 0 ? 0.55 : -0.55;
    this.trexLegL.rotation.z = stride;
    this.trexLegR.rotation.z = -stride;

    this.trexGroup.position.set(worldX, groundY + this.trexJumpY, worldZ);

    // Proximity discovery
    const bp = this.state.bike.pos;
    const dist = Math.hypot(bp.x - worldX, bp.z - worldZ);
    const bannerMat = this.trexBanner.material as THREE.SpriteMaterial;
    const targetOpacity = dist < 26 ? 0.95 : 0;
    bannerMat.opacity += (targetOpacity - bannerMat.opacity) * Math.min(1, dt * 5);

    if (dist < 13) {
      if (!this.state.foundSecrets.has('trex')) {
        this.trexExcitedTimer = 4.0;
        this.trexJumpVy = 15.5;
        for (let i = 0; i < 10; i++) {
          this.particles.spawnDust(this.trexGroup.position, 0xf8fafc);
        }
        this.unlockSecret('trex', 300, COPY.toasts.secretTrex);
      }
    }
  }

  private updateStoneBalls(dt: number): void {
    const b = this.state.bike;
    const bounds = WORLD_CONFIG.playableBounds;

    for (let i = 0; i < this.stoneBalls.length; i++) {
      const ball = this.stoneBalls[i];

      // Bike-ball impact
      const dx = ball.pos.x - b.pos.x;
      const dz = ball.pos.z - b.pos.z;
      const dist = Math.hypot(dx, dz);
      const minDist = ball.radius + 1.2;

      if (dist < minDist && dist > 0.001 && b.pos.y < ball.pos.y + ball.radius) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;
        ball.pos.x += nx * overlap;
        ball.pos.z += nz * overlap;

        const bikeSpeed = Math.hypot(b.vel.x, b.vel.z);
        const impulse = Math.max(8, bikeSpeed * 1.15);
        ball.vel.x = nx * impulse + b.vel.x * 0.45;
        ball.vel.z = nz * impulse + b.vel.z * 0.45;

        b.vel.x *= 0.72;
        b.vel.z *= 0.72;
        this.audio.playTone(125, 'triangle', 0.14, 0.12);
        this.particles.spawnDust(ball.pos, 0xd97706);

        if (!this.state.foundSecrets.has('bochas')) {
          this.unlockSecret('bochas', 200, COPY.toasts.secretBochas);
        }
      }

      // Ball-ball billiard collisions
      for (let j = i + 1; j < this.stoneBalls.length; j++) {
        const other = this.stoneBalls[j];
        const bdx = other.pos.x - ball.pos.x;
        const bdz = other.pos.z - ball.pos.z;
        const bdist = Math.hypot(bdx, bdz);
        const sumR = ball.radius + other.radius;
        if (bdist < sumR && bdist > 0.001) {
          const nx = bdx / bdist;
          const nz = bdz / bdist;
          const ov = (sumR - bdist) * 0.5;
          ball.pos.x -= nx * ov;
          ball.pos.z -= nz * ov;
          other.pos.x += nx * ov;
          other.pos.z += nz * ov;

          const relVx = other.vel.x - ball.vel.x;
          const relVz = other.vel.z - ball.vel.z;
          const sepVel = relVx * nx + relVz * nz;
          if (sepVel < 0) {
            const jImp = -sepVel * 0.85;
            ball.vel.x -= nx * jImp;
            ball.vel.z -= nz * jImp;
            other.vel.x += nx * jImp;
            other.vel.z += nz * jImp;
          }
        }
      }

      // Integrate ball rolling + damping
      ball.pos.x += ball.vel.x * dt;
      ball.pos.z += ball.vel.z * dt;
      ball.vel.multiplyScalar(Math.max(0, 1 - 1.35 * dt));

      ball.pos.x = Math.max(bounds.minX + 3, Math.min(bounds.maxX - 3, ball.pos.x));
      ball.pos.z = Math.max(bounds.minZ + 3, Math.min(bounds.maxZ - 3, ball.pos.z));
      ball.pos.y = this.terrain.getHeight(ball.pos.x, ball.pos.z) + ball.radius;

      ball.mesh.position.copy(ball.pos);
      ball.mesh.rotation.z -= (ball.vel.x * dt) / ball.radius;
      ball.mesh.rotation.x += (ball.vel.z * dt) / ball.radius;
    }
  }

  private checkPierSecret(): void {
    if (this.state.foundSecrets.has('pier')) return;
    const p = WORLD_CONFIG.water.pier;
    const tipX = p.x + p.length - 4;
    const bp = this.state.bike.pos;
    if (bp.x >= tipX && Math.abs(bp.z - p.z) <= p.width * 0.6) {
      for (let i = 0; i < 10; i++) {
        this.particles.spawnDust(bp, 0x38bdf8);
      }
      this.unlockSecret('pier', 200, COPY.toasts.secretPier);
    }
  }

  private checkMiradores(): void {
    const bp = this.state.bike.pos;
    for (const m of WORLD_CONFIG.climbableMountains) {
      if (this.visitedMiradores.has(m.id)) continue;
      const dist = Math.hypot(bp.x - m.x, bp.z - m.z);
      if (dist <= m.summitRadius + 1.5 && bp.y >= m.height - 2.0) {
        this.visitedMiradores.add(m.id);
        for (let i = 0; i < 10; i++) {
          this.particles.spawnDust(bp, 0xfbbf24);
        }
        if (!this.state.foundSecrets.has('mirador')) {
          this.unlockSecret('mirador', 250, COPY.toasts.secretMirador);
        } else {
          this.audio.playCatch();
          this.events.emit('score:add', {
            points: 150,
            message: COPY.toasts.miradorBonus(Math.round(m.height))
          });
        }
      }
    }
  }
}
