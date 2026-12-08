import * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG } from '../config/physics.config';
import { WORLD_CONFIG } from '../config/world.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { normalizeAngle, resolveCircleOBB, type CollisionWorld } from '../physics/CollisionTypes';
import type { Terrain } from '../world/Terrain';
import type { ParticleSystem } from './ParticleSystem';

interface MiradorDeckKeepout {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  minLocalX: number;
  maxLocalX: number;
  halfD: number;
}

interface CollisionResult {
  hit: boolean;
  nx: number;
  nz: number;
}

export class CodyAI {
  private static readonly BODY_RADIUS = 1.15;
  private static readonly COLLISION_PASSES = 3;
  private static readonly ROUNDABOUT_KEEPOUT_RADIUS = 9.0;
  private static readonly STUCK_CHECK_INTERVAL = 0.75;
  private static readonly STUCK_MIN_PROGRESS = 1.2;

  readonly pos = new THREE.Vector3();
  private targetPos = new THREE.Vector3();
  private heading = Math.PI;
  private speed: number = PHYSICS_CONFIG.baseCodySpeed;
  private waypoints: THREE.Vector3[];
  private miradorDecks: MiradorDeckKeepout[];

  // Obstacle-avoidance steering state
  private avoidTimer = 0;
  private avoidDirX = 0;
  private avoidDirZ = 0;
  private avoidSign: 1 | -1 = 1;
  private blockedStreak = 0;

  // Stuck-recovery detector state
  private stuckCheckTimer = 0;
  private stuckAnchorX = 0;
  private stuckAnchorZ = 0;

  private group = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private tailPivot = new THREE.Group();
  private legFL!: THREE.Group;
  private legFR!: THREE.Group;
  private legBL!: THREE.Group;
  private legBR!: THREE.Group;
  private ringMesh!: THREE.Mesh;
  private blobShadowMesh!: THREE.Mesh;

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
    private terrain: Terrain,
    private collisions: CollisionWorld,
    private particles: ParticleSystem,
    private audio: AudioManager,
    private events: EventBus
  ) {
    this.waypoints = WORLD_CONFIG.codyWaypoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.miradorDecks = WORLD_CONFIG.climbableMountains
      .filter((m) => m.hasMirador)
      .map((m) => {
        const dirX = Math.cos(m.viewAngle);
        const dirZ = Math.sin(m.viewAngle);
        return {
          x: m.x + dirX * (m.summitRadius * 0.48),
          z: m.z + dirZ * (m.summitRadius * 0.48),
          dirX,
          dirZ,
          minLocalX: -6.0,
          maxLocalX: 3.7 + CodyAI.BODY_RADIUS,
          halfD: 2.3 + CodyAI.BODY_RADIUS
        };
      });
    this.buildDog();
    this.reset();
  }

  private buildDog(): void {
    const blackFur = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.72 });
    const whiteFur = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.3 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 1.25), blackFur);
    torso.position.set(0, 0.68, 0);
    torso.castShadow = true;

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.48, 0.36), whiteFur);
    chest.position.set(0, 0.64, -0.52);
    chest.castShadow = true;

    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.24), collarMat);
    collar.position.set(0, 0.88, -0.52);

    this.bodyGroup.add(torso, chest, collar);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.05, -0.62);
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.52, 0.54), blackFur);
    skull.castShadow = true;
    const blaze = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.08), whiteFur);
    blaze.position.set(0, 0.06, -0.26);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.34), whiteFur);
    muzzle.position.set(0, -0.1, -0.34);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.08), noseMat);
    nose.position.set(0, -0.02, -0.51);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), eyeMat);
    eyeL.position.set(-0.16, 0.06, -0.27);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.16;
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.26), blackFur);
    earL.position.set(-0.33, -0.02, 0.02);
    earL.rotation.z = 0.22;
    const earR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.26), blackFur);
    earR.position.set(0.33, -0.02, 0.02);
    earR.rotation.z = -0.22;
    headGroup.add(skull, blaze, muzzle, nose, eyeL, eyeR, earL, earR);
    this.bodyGroup.add(headGroup);

    const makeLeg = (x: number, z: number): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.45, z);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 0.18), blackFur);
      upper.position.y = -0.14;
      upper.castShadow = true;
      const paw = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.24), whiteFur);
      paw.position.set(0, -0.36, -0.03);
      pivot.add(upper, paw);
      this.bodyGroup.add(pivot);
      return pivot;
    };

    this.legFL = makeLeg(-0.22, -0.44);
    this.legFR = makeLeg(0.22, -0.44);
    this.legBL = makeLeg(-0.22, 0.44);
    this.legBR = makeLeg(0.22, 0.44);

    this.tailPivot.position.set(0, 0.82, 0.6);
    const tailBase = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.52), blackFur);
    tailBase.position.set(0, 0.14, 0.24);
    tailBase.rotation.x = 0.55;
    const tailTip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.19, 0.24), whiteFur);
    tailTip.position.set(0, 0.32, 0.52);
    tailTip.rotation.x = 0.55;
    this.tailPivot.add(tailBase, tailTip);
    this.bodyGroup.add(this.tailPivot);

    this.group.add(this.bodyGroup);

    this.ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.55, 1.9, 28),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide })
    );
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.position.y = 0.06;
    this.group.add(this.ringMesh);

    this.blobShadowMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.9, 14),
      new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.blobShadowMesh.rotation.x = -Math.PI / 2;
    this.blobShadowMesh.scale.set(0.75, 1.15, 1);
    this.blobShadowMesh.position.y = 0.04;
    this.blobShadowMesh.visible = false;
    this.group.add(this.blobShadowMesh);

    this.group.add(this.createLabelSprite());
    this.scene.add(this.group);
  }

  setBlobShadowVisible(visible: boolean): void {
    this.blobShadowMesh.visible = visible;
  }

  private createLabelSprite(): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 80;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(24, 14, 208, 52, 26);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 28px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CODY 🐾', 128, 41);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sprite.scale.set(3.2, 1.0, 1);
    sprite.position.set(0, 2.35, 0);
    return sprite;
  }

  reset(): void {
    this.speed = PHYSICS_CONFIG.baseCodySpeed;
    this.pos.copy(this.waypoints[0]);
    this.resolveCollisions();
    this.targetPos.copy(this.waypoints[0]);
    this.avoidTimer = 0;
    this.avoidDirX = 0;
    this.avoidDirZ = 0;
    this.avoidSign = 1;
    this.blockedStreak = 0;
    this.stuckCheckTimer = 0;
    this.stuckAnchorX = this.pos.x;
    this.stuckAnchorZ = this.pos.z;
    this.group.position.copy(this.pos);
  }

  private resolveCollisions(): CollisionResult {
    const r = CodyAI.BODY_RADIUS;
    const startX = this.pos.x;
    const startZ = this.pos.z;
    let hit = false;
    let accumNx = 0;
    let accumNz = 0;

    const recordPush = (nx: number, nz: number): void => {
      hit = true;
      accumNx += nx;
      accumNz += nz;
    };

    const c = WORLD_CONFIG.circunvalacion;
    const b = WORLD_CONFIG.playableBounds;
    const minBoundX = b.minX + 4;
    const maxBoundX = b.maxX - 4;
    const minBoundZ = b.minZ + 4;
    const maxBoundZ = b.maxZ - 4;

    this.pos.y = this.terrain.getHeight(this.pos.x, this.pos.z);

    for (let pass = 0; pass < CodyAI.COLLISION_PASSES; pass++) {
      let passHit = false;

      // 1. Static AABBs (trees, boulders, buildings, YPF, vineyard, rock formations)
      const nearby = this.collisions.queryStaticNear(this.pos.x, this.pos.z, r + 2);
      for (let i = 0; i < nearby.length; i++) {
        const box = nearby[i];
        if (this.pos.y >= box.topY) continue;

        const cx = Math.max(box.minX, Math.min(this.pos.x, box.maxX));
        const cz = Math.max(box.minZ, Math.min(this.pos.z, box.maxZ));
        const dx = this.pos.x - cx;
        const dz = this.pos.z - cz;
        const d2 = dx * dx + dz * dz;

        if (d2 < r * r) {
          passHit = true;
          const d = Math.sqrt(d2);
          if (d > 0.0001) {
            const nx = dx / d;
            const nz = dz / d;
            const overlap = r - d;
            this.pos.x += nx * overlap;
            this.pos.z += nz * overlap;
            recordPush(nx, nz);
          } else {
            // Center is inside the AABB: push cleanly out of the nearest face
            const penLeft = this.pos.x - box.minX;
            const penRight = box.maxX - this.pos.x;
            const penTop = this.pos.z - box.minZ;
            const penBottom = box.maxZ - this.pos.z;
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);

            if (minPen === penLeft) {
              this.pos.x = box.minX - r;
              recordPush(-1, 0);
            } else if (minPen === penRight) {
              this.pos.x = box.maxX + r;
              recordPush(1, 0);
            } else if (minPen === penTop) {
              this.pos.z = box.minZ - r;
              recordPush(0, -1);
            } else {
              this.pos.z = box.maxZ + r;
              recordPush(0, 1);
            }
          }
        }
      }

      // 2. Dynamic OBBs (tomato truck, trailer, parked bikes, roadside signs)
      for (let i = 0; i < this.collisions.dynamicOBBs.length; i++) {
        const obb = this.collisions.dynamicOBBs[i];
        if (this.pos.y >= obb.topY) continue;

        const prevX = this.pos.x;
        const prevZ = this.pos.z;
        const res = resolveCircleOBB(this.pos, r, obb);
        if (res.hit) {
          passHit = true;
          const movedSq = (this.pos.x - prevX) ** 2 + (this.pos.z - prevZ) ** 2;
          if (movedSq > 1e-8) {
            recordPush(res.nx, res.nz);
          } else {
            // Center is strictly inside the OBB: eject along nearest local face
            const dx = this.pos.x - obb.x;
            const dz = this.pos.z - obb.z;
            const cos = Math.cos(-obb.heading);
            const sin = Math.sin(-obb.heading);
            const localX = dx * cos - dz * sin;
            const localZ = dx * sin + dz * cos;
            const penX = obb.halfW + r - Math.abs(localX);
            const penZ = obb.halfD + r - Math.abs(localZ);

            let pushLocalX = 0;
            let pushLocalZ = 0;
            if (penX < penZ) {
              pushLocalX = (localX >= 0 ? 1 : -1) * Math.max(penX, r);
            } else {
              pushLocalZ = (localZ >= 0 ? 1 : -1) * Math.max(penZ, r);
            }

            const invCos = Math.cos(obb.heading);
            const invSin = Math.sin(obb.heading);
            const worldPushX = pushLocalX * invCos - pushLocalZ * invSin;
            const worldPushZ = pushLocalX * invSin + pushLocalZ * invCos;
            this.pos.x += worldPushX;
            this.pos.z += worldPushZ;
            const nLen = Math.hypot(worldPushX, worldPushZ) || 1;
            recordPush(worldPushX / nLen, worldPushZ / nLen);
          }
        }
      }

      // 3. Ramps (rotate offset via ramp.cos/ramp.sin and push outside footprint)
      for (let i = 0; i < this.collisions.ramps.length; i++) {
        const ramp = this.collisions.ramps[i];
        const dx = this.pos.x - ramp.x;
        const dz = this.pos.z - ramp.z;
        const localX = dx * ramp.cos - dz * ramp.sin;
        const localZ = dx * ramp.sin + dz * ramp.cos;

        const halfW = ramp.width * 0.5 + 1.0;
        const halfL = ramp.length * 0.5 + 1.0;

        if (Math.abs(localX) < halfW && Math.abs(localZ) < halfL) {
          passHit = true;
          const penX = halfW - Math.abs(localX);
          const penZ = halfL - Math.abs(localZ);
          let pushLocalX = 0;
          let pushLocalZ = 0;
          if (penX < penZ) {
            pushLocalX = (localX >= 0 ? 1 : -1) * penX;
          } else {
            pushLocalZ = (localZ >= 0 ? 1 : -1) * penZ;
          }

          // Inverse of R(-dirAngle) is its transpose: [[cos, sin], [-sin, cos]]
          const worldPushX = pushLocalX * ramp.cos + pushLocalZ * ramp.sin;
          const worldPushZ = -pushLocalX * ramp.sin + pushLocalZ * ramp.cos;
          this.pos.x += worldPushX;
          this.pos.z += worldPushZ;
          const nLen = Math.hypot(worldPushX, worldPushZ) || 1;
          recordPush(worldPushX / nLen, worldPushZ / nLen);
        }
      }

      // 4. Summit Mirador decks + stone cairns (avoid clipping into railings/benches/posts)
      for (let i = 0; i < this.miradorDecks.length; i++) {
        const deck = this.miradorDecks[i];
        const dx = this.pos.x - deck.x;
        const dz = this.pos.z - deck.z;
        const localX = dx * deck.dirZ - dz * deck.dirX;
        const localZ = dx * deck.dirX + dz * deck.dirZ;

        if (localX > deck.minLocalX && localX < deck.maxLocalX && Math.abs(localZ) < deck.halfD) {
          passHit = true;
          const penLeft = localX - deck.minLocalX;
          const penRight = deck.maxLocalX - localX;
          const penBack = localZ + deck.halfD;
          const penFront = deck.halfD - localZ;
          const minPen = Math.min(penLeft, penRight, penBack, penFront);

          let pushLocalX = 0;
          let pushLocalZ = 0;
          if (minPen === penLeft) {
            pushLocalX = -penLeft;
          } else if (minPen === penRight) {
            pushLocalX = penRight;
          } else if (minPen === penBack) {
            pushLocalZ = -penBack;
          } else {
            pushLocalZ = penFront;
          }

          const worldPushX = pushLocalX * deck.dirZ + pushLocalZ * deck.dirX;
          const worldPushZ = -pushLocalX * deck.dirX + pushLocalZ * deck.dirZ;
          this.pos.x += worldPushX;
          this.pos.z += worldPushZ;
          const nLen = Math.hypot(worldPushX, worldPushZ) || 1;
          recordPush(worldPushX / nLen, worldPushZ / nLen);
        }
      }

      // 5. Central roundabout mound & iconic algarrobo tree keepout
      const rdx = this.pos.x - c.centerX;
      const rdz = this.pos.z - c.centerZ;
      const rDist = Math.hypot(rdx, rdz);
      if (rDist < CodyAI.ROUNDABOUT_KEEPOUT_RADIUS) {
        passHit = true;
        const nx = rDist > 0.0001 ? rdx / rDist : 1;
        const nz = rDist > 0.0001 ? rdz / rDist : 0;
        this.pos.x = c.centerX + nx * CodyAI.ROUNDABOUT_KEEPOUT_RADIUS;
        this.pos.z = c.centerZ + nz * CodyAI.ROUNDABOUT_KEEPOUT_RADIUS;
        recordPush(nx, nz);
      }

      // 6. Clamp cleanly inside playable bounds
      if (this.pos.x < minBoundX) {
        this.pos.x = minBoundX;
        passHit = true;
        recordPush(1, 0);
      } else if (this.pos.x > maxBoundX) {
        this.pos.x = maxBoundX;
        passHit = true;
        recordPush(-1, 0);
      }
      if (this.pos.z < minBoundZ) {
        this.pos.z = minBoundZ;
        passHit = true;
        recordPush(0, 1);
      } else if (this.pos.z > maxBoundZ) {
        this.pos.z = maxBoundZ;
        passHit = true;
        recordPush(0, -1);
      }

      this.pos.y = this.terrain.getHeight(this.pos.x, this.pos.z);

      if (!passHit) break;
    }

    if (!hit) {
      return { hit: false, nx: 0, nz: 0 };
    }

    const netDx = this.pos.x - startX;
    const netDz = this.pos.z - startZ;
    const netLen = Math.hypot(netDx, netDz);
    if (netLen > 0.0001) {
      return { hit: true, nx: netDx / netLen, nz: netDz / netLen };
    }

    const accLen = Math.hypot(accumNx, accumNz) || 1;
    return { hit: true, nx: accumNx / accLen, nz: accumNz / accLen };
  }

  private isWaypointClear(x: number, z: number): boolean {
    if (!this.collisions.isSpotClear(x, z, CodyAI.BODY_RADIUS + 0.65, WORLD_CONFIG.playableBounds)) {
      return false;
    }

    const c = WORLD_CONFIG.circunvalacion;
    if (Math.hypot(x - c.centerX, z - c.centerZ) < CodyAI.ROUNDABOUT_KEEPOUT_RADIUS + 0.5) {
      return false;
    }

    for (let i = 0; i < this.collisions.ramps.length; i++) {
      const ramp = this.collisions.ramps[i];
      const dx = x - ramp.x;
      const dz = z - ramp.z;
      const localX = dx * ramp.cos - dz * ramp.sin;
      const localZ = dx * ramp.sin + dz * ramp.cos;
      if (Math.abs(localX) < ramp.width * 0.5 + 1.4 && Math.abs(localZ) < ramp.length * 0.5 + 1.4) {
        return false;
      }
    }

    for (let i = 0; i < this.miradorDecks.length; i++) {
      const deck = this.miradorDecks[i];
      const dx = x - deck.x;
      const dz = z - deck.z;
      const localX = dx * deck.dirZ - dz * deck.dirX;
      const localZ = dx * deck.dirX + dz * deck.dirZ;
      if (localX > deck.minLocalX - 0.5 && localX < deck.maxLocalX + 0.5 && Math.abs(localZ) < deck.halfD + 0.5) {
        return false;
      }
    }

    return true;
  }

  private pickNextWaypoint(exclude?: THREE.Vector3): THREE.Vector3 {
    const clearWaypoints = this.waypoints.filter((wp) => {
      if (exclude && Math.hypot(wp.x - exclude.x, wp.z - exclude.z) < 2.0) {
        return false;
      }
      return this.isWaypointClear(wp.x, wp.z);
    });

    // Prefer a clear waypoint reasonably far from the bike so exploration spans the whole map
    const farCandidates = clearWaypoints.filter(
      (wp) => Math.hypot(wp.x - this.state.bike.pos.x, wp.z - this.state.bike.pos.z) > 45
    );
    if (farCandidates.length > 0) {
      return farCandidates[Math.floor(Math.random() * farCandidates.length)];
    }

    if (clearWaypoints.length > 0) {
      return clearWaypoints[Math.floor(Math.random() * clearWaypoints.length)];
    }

    const anyClear = this.waypoints.filter((wp) => this.isWaypointClear(wp.x, wp.z));
    const pool = anyClear.length > 0 ? anyClear : this.waypoints;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  update(dt: number, now: number): number {
    if (this.state.codyCooldown > 0) {
      this.state.codyCooldown = Math.max(0, this.state.codyCooldown - dt);
    }

    this.tailPivot.rotation.y = Math.sin(now * 0.018) * 0.65;

    let toTargetX = this.targetPos.x - this.pos.x;
    let toTargetZ = this.targetPos.z - this.pos.z;
    let distToTarget = Math.hypot(toTargetX, toTargetZ);
    const distToBike = Math.hypot(this.state.bike.pos.x - this.pos.x, this.state.bike.pos.z - this.pos.z);

    if (distToTarget <= 1.2 && distToBike < 20 && this.state.catches > 0) {
      this.targetPos.copy(this.pickNextWaypoint(this.targetPos));
      this.avoidTimer = 0;
      this.blockedStreak = 0;
      this.stuckCheckTimer = 0;
      this.stuckAnchorX = this.pos.x;
      this.stuckAnchorZ = this.pos.z;
      toTargetX = this.targetPos.x - this.pos.x;
      toTargetZ = this.targetPos.z - this.pos.z;
      distToTarget = Math.hypot(toTargetX, toTargetZ);
    }

    if (distToTarget > 0.8) {
      const goalX = toTargetX / distToTarget;
      const goalZ = toTargetZ / distToTarget;

      let moveX = goalX;
      let moveZ = goalZ;

      if (this.avoidTimer > 0) {
        this.avoidTimer = Math.max(0, this.avoidTimer - dt);
        const blend = Math.min(1, this.avoidTimer / 0.35);
        const bx = this.avoidDirX * blend + goalX * (1 - blend);
        const bz = this.avoidDirZ * blend + goalZ * (1 - blend);
        const bLen = Math.hypot(bx, bz);
        if (bLen > 0.0001) {
          moveX = bx / bLen;
          moveZ = bz / bLen;
        }
      } else {
        this.blockedStreak = Math.max(0, this.blockedStreak - dt * 2);
      }

      this.pos.x += moveX * this.speed * dt;
      this.pos.z += moveZ * this.speed * dt;
      const col = this.resolveCollisions();

      if (col.hit) {
        this.blockedStreak += dt;
        const dotMove = moveX * col.nx + moveZ * col.nz;

        if (this.avoidTimer <= 0.05) {
          // Pick tangent side closer to goal direction
          const dotA = col.nz * goalX + -col.nx * goalZ;
          this.avoidSign = dotA >= 0 ? 1 : -1;
        } else if (dotMove < -0.55 && this.blockedStreak > 0.35) {
          // Still blocked head-on while detouring: flip around to the opposite tangent
          this.avoidSign = this.avoidSign === 1 ? -1 : 1;
          this.blockedStreak = 0;
        }

        const tx = this.avoidSign === 1 ? col.nz : -col.nz;
        const tz = this.avoidSign === 1 ? -col.nx : col.nx;
        const detourX = tx + col.nx * 0.22;
        const detourZ = tz + col.nz * 0.22;
        const detourLen = Math.hypot(detourX, detourZ) || 1;
        this.avoidDirX = detourX / detourLen;
        this.avoidDirZ = detourZ / detourLen;
        this.avoidTimer = 0.55;
      }

      // Stuck detector: if Cody progressed less than 1.2m in 0.75s, re-route to a clear waypoint
      this.stuckCheckTimer += dt;
      if (this.stuckCheckTimer >= CodyAI.STUCK_CHECK_INTERVAL) {
        const progressed = Math.hypot(this.pos.x - this.stuckAnchorX, this.pos.z - this.stuckAnchorZ);
        this.stuckCheckTimer = 0;
        this.stuckAnchorX = this.pos.x;
        this.stuckAnchorZ = this.pos.z;

        if (progressed < CodyAI.STUCK_MIN_PROGRESS) {
          this.targetPos.copy(this.pickNextWaypoint(this.targetPos));
          this.avoidSign = this.avoidSign === 1 ? -1 : 1;
          const detourAngle = this.heading + this.avoidSign * (Math.PI * 0.6);
          this.avoidDirX = -Math.sin(detourAngle);
          this.avoidDirZ = -Math.cos(detourAngle);
          this.avoidTimer = 0.65;
          this.blockedStreak = 0;
        }
      }

      const desiredHeading = Math.atan2(-moveX, -moveZ);
      this.heading += normalizeAngle(desiredHeading - this.heading) * Math.min(1, 8 * dt);

      const stride = Math.sin(now * 0.024) * 0.68;
      this.legFL.rotation.x = stride;
      this.legBR.rotation.x = stride;
      this.legFR.rotation.x = -stride;
      this.legBL.rotation.x = -stride;
      this.bodyGroup.position.y = Math.abs(Math.sin(now * 0.024)) * 0.22;
    } else {
      this.resolveCollisions();
      this.avoidTimer = 0;
      this.blockedStreak = 0;
      this.stuckCheckTimer = 0;
      this.stuckAnchorX = this.pos.x;
      this.stuckAnchorZ = this.pos.z;

      this.legFL.rotation.x = 0;
      this.legFR.rotation.x = 0;
      this.legBL.rotation.x = 0;
      this.legBR.rotation.x = 0;
      this.bodyGroup.position.y = Math.abs(Math.sin(now * 0.008)) * 0.24;

      const lookBike = Math.atan2(
        -(this.state.bike.pos.x - this.pos.x),
        -(this.state.bike.pos.z - this.pos.z)
      );
      this.heading += normalizeAngle(lookBike - this.heading) * Math.min(1, 4 * dt);
    }

    this.group.position.copy(this.pos);
    this.bodyGroup.rotation.y = this.heading;
    this.ringMesh.scale.setScalar(1 + Math.sin(now * 0.007) * 0.12);

    if (distToBike < 2.75 && this.state.codyCooldown <= 0 && !this.state.missionCompleted) {
      this.onCatch();
    }

    return distToBike;
  }

  private onCatch(): void {
    this.state.codyCooldown = 1.25;
    this.state.catches = Math.min(this.state.totalCatches, this.state.catches + 1);
    this.speed = Math.min(
      PHYSICS_CONFIG.maxCodySpeed,
      PHYSICS_CONFIG.baseCodySpeed + this.state.catches * PHYSICS_CONFIG.codySpeedStep
    );

    this.audio.playCatch();
    for (let i = 0; i < 8; i++) {
      this.particles.spawnDust(this.pos, 0xfacc15);
    }

    this.events.emit('cody:caught', {
      catches: this.state.catches,
      total: this.state.totalCatches
    });
    this.events.emit('score:add', {
      points: 150,
      message: COPY.toasts.codyCatch(this.state.catches, this.state.totalCatches)
    });

    const nextWp = this.pickNextWaypoint(this.targetPos);
    this.targetPos.copy(nextWp);
    const awayDir = new THREE.Vector3().subVectors(this.targetPos, this.state.bike.pos).setY(0).normalize();
    if (awayDir.lengthSq() > 0.01) {
      this.pos.addScaledVector(awayDir, 4.5);
      this.resolveCollisions();
      this.group.position.copy(this.pos);
    }
    this.avoidTimer = 0;
    this.blockedStreak = 0;
    this.stuckCheckTimer = 0;
    this.stuckAnchorX = this.pos.x;
    this.stuckAnchorZ = this.pos.z;

    if (this.state.catches >= this.state.totalCatches) {
      this.state.missionCompleted = true;
      window.setTimeout(() => {
        this.events.emit('mission:completed', {
          score: this.state.score,
          elapsedTime: this.state.elapsedTime
        });
      }, 450);
    } else if (this.state.catches !== 2) {
      this.events.emit('toast:show', { message: COPY.toasts.codyFaster, accent: 'amber' });
    }
  }
}
