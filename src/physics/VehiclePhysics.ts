import * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG, type SurfaceType } from '../config/physics.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { BikeEntity } from '../entities/Bike';
import type { ParticleSystem } from '../entities/ParticleSystem';
import type { TomatoTruck } from '../entities/TomatoTruck';
import type { InputSnapshot } from '../input/InputManager';
import { normalizeAngle, resolveCircleOBB, type CollisionWorld } from './CollisionTypes';
import type { RoadNetwork } from '../world/RoadNetwork';
import type { Terrain } from '../world/Terrain';

export class VehiclePhysics {
  private dustTimer = 0;

  constructor(
    private state: GameState,
    private bike: BikeEntity,
    private truck: TomatoTruck,
    private terrain: Terrain,
    private road: RoadNetwork,
    private collisions: CollisionWorld,
    private particles: ParticleSystem,
    private audio: AudioManager,
    private events: EventBus
  ) {}

  triggerJump(): void {
    if (!this.state.started) return;
    if (this.state.bike.grounded && !this.state.ragdoll.ejected) {
      this.state.bike.vy = PHYSICS_CONFIG.jumpForce;
      this.state.bike.grounded = false;
      const fwdX = -Math.sin(this.state.bike.heading);
      const fwdZ = -Math.cos(this.state.bike.heading);
      this.state.bike.vel.x += fwdX * 4.6;
      this.state.bike.vel.z += fwdZ * 4.6;
      this.audio.playTone(240, 'triangle', 0.17, 0.12);
      this.events.emit('score:add', { points: 25, message: COPY.toasts.jump });
    }
  }

  private detectSurface(x: number, z: number): SurfaceType {
    if (this.terrain.isOnPier(x, z)) return 'wood';
    if (this.road.isPointOnTrail(x, z)) return 'trail';
    if (this.terrain.isOnMountainRock(x, z)) return 'rock';
    if (this.terrain.isInGrass(x, z)) return 'grass';
    return 'dirt';
  }

  private evaluateRamps(x: number, z: number): { height: number; slope: number; onRamp: boolean } {
    let maxRampY = -999;
    let slope = 0;
    let onAnyRamp = false;

    for (let i = 0; i < this.collisions.ramps.length; i++) {
      const r = this.collisions.ramps[i];
      const dx = x - r.x;
      const dz = z - r.z;
      const localX = dx * r.cos - dz * r.sin;
      const localZ = dx * r.sin + dz * r.cos;

      if (Math.abs(localX) <= r.width * 0.52 && Math.abs(localZ) <= r.length * 0.5) {
        const progress = (r.length * 0.5 - localZ) / r.length;
        const h = r.baseH + Math.max(0, Math.min(r.height, progress * r.height));
        if (h >= maxRampY) {
          maxRampY = h;
          slope = r.slopeAngle;
          onAnyRamp = true;
        }
      }
    }

    return {
      height: onAnyRamp ? maxRampY : this.terrain.getHeight(x, z),
      slope,
      onRamp: onAnyRamp
    };
  }

  update(dt: number, now: number, input: InputSnapshot): void {
    const b = this.state.bike;

    if (b.shieldTimer > 0) {
      b.shieldTimer = Math.max(0, b.shieldTimer - dt);
    }
    if (b.comboTimer > 0) {
      b.comboTimer = Math.max(0, b.comboTimer - dt);
      if (b.comboTimer === 0) b.rampCombo = 0;
    }

    let throttle = 0;
    let steerInput = 0;
    b.turboActive = input.turbo && !this.state.ragdoll.ejected;

    if (!this.state.ragdoll.ejected) {
      throttle = input.throttle;
      steerInput = input.steer;

      if (input.joyActive && input.joyMag > 0.16) {
        if (this.state.cameraMode === 'first-person') {
          steerInput = Math.max(-1, Math.min(1, -input.joyX * 1.15));

          if (!input.braking && throttle === 0) {
            const joyThrottle = -input.joyY;
            if (Math.abs(joyThrottle) > 0.15) {
              throttle = Math.max(-0.85, Math.min(1, joyThrottle * 1.15));
            }
          }
        } else {
          const invSqrt2 = Math.SQRT1_2;
          const worldDirX = invSqrt2 * input.joyX + -invSqrt2 * -input.joyY;
          const worldDirZ = -invSqrt2 * input.joyX + -invSqrt2 * -input.joyY;
          const targetHeading = Math.atan2(-worldDirX, -worldDirZ);
          const angleDiff = normalizeAngle(targetHeading - b.heading);
          steerInput = Math.max(-1, Math.min(1, angleDiff * 2.65));

          if (!input.braking && throttle === 0) {
            throttle = Math.min(1, input.joyMag * 1.15);
          }
        }
      }
    }

    throttle = Math.max(-1, Math.min(1, throttle));
    steerInput = Math.max(-1, Math.min(1, steerInput));

    const surfKey = this.detectSurface(b.pos.x, b.pos.z);
    this.state.currentSurface = surfKey;
    const surfCfg = PHYSICS_CONFIG.surfaces[surfKey];

    const fwdX = -Math.sin(b.heading);
    const fwdZ = -Math.cos(b.heading);
    const rightX = Math.cos(b.heading);
    const rightZ = -Math.sin(b.heading);

    let forwardSpeed = b.vel.x * fwdX + b.vel.z * fwdZ;
    let lateralSpeed = b.vel.x * rightX + b.vel.z * rightZ;

    if (Math.abs(forwardSpeed) > 0.35 || Math.abs(throttle) > 0.08) {
      const revSign = forwardSpeed < -0.5 ? -1 : 1;
      b.heading = normalizeAngle(b.heading + steerInput * PHYSICS_CONFIG.turnSpeed * revSign * dt);
    }

    const nFwdX = -Math.sin(b.heading);
    const nFwdZ = -Math.cos(b.heading);
    const nRightX = Math.cos(b.heading);
    const nRightZ = -Math.sin(b.heading);

    const maxSpd = surfCfg.maxSpeed * (b.turboActive ? PHYSICS_CONFIG.turboMultiplier : 1);
    const accel = surfCfg.accel + (b.turboActive ? PHYSICS_CONFIG.turboAccelBonus : 0);
    const currentSlope = this.terrain.getSlopeAngles(b.pos.x, b.pos.z, b.heading);

    if (b.grounded) {
      if (throttle > 0) {
        forwardSpeed += throttle * accel * dt;
      } else if (throttle < 0) {
        const brakeMult = forwardSpeed > 1.0 ? 1.85 : 0.85;
        forwardSpeed += throttle * surfCfg.accel * brakeMult * dt;
      } else {
        forwardSpeed -= forwardSpeed * surfCfg.drag * dt;
      }

      // Realistic mountain feel: downhill boosts momentum, uphill keeps smooth enduro climb power
      const slopeForce = -Math.sin(currentSlope.pitch) * 11.5 * dt;
      if (throttle > 0 && slopeForce < 0) {
        forwardSpeed += slopeForce * 0.45;
      } else {
        forwardSpeed += slopeForce;
      }

      const effectiveMax = currentSlope.pitch < -0.08 ? maxSpd * 1.18 : maxSpd;
      forwardSpeed = Math.max(-surfCfg.maxSpeed * 0.45, Math.min(effectiveMax, forwardSpeed));
      lateralSpeed -= lateralSpeed * Math.min(1, surfCfg.grip * dt);
    } else {
      forwardSpeed -= forwardSpeed * 0.25 * dt;
    }

    b.vel.x = nFwdX * forwardSpeed + nRightX * lateralSpeed;
    b.vel.z = nFwdZ * forwardSpeed + nRightZ * lateralSpeed;

    // Apply Zonda wind force (real push + tailwind speed boost!)
    if (this.state.zonda.intensity > 0.05) {
      const push = PHYSICS_CONFIG.zonda.pushForce * this.state.zonda.intensity * dt;
      b.vel.x += this.state.zonda.dirX * push;
      b.vel.z += this.state.zonda.dirZ * push;
    }

    const wasOnRamp = b.onRamp;
    const prevY = b.pos.y;
    const prevGroundY = this.terrain.getHeight(b.pos.x, b.pos.z);

    b.pos.x += b.vel.x * dt;
    b.pos.z += b.vel.z * dt;

    const rampInfo = this.evaluateRamps(b.pos.x, b.pos.z);
    const terrainY = this.terrain.getHeight(b.pos.x, b.pos.z);
    const terrainSlope = this.terrain.getSlopeAngles(b.pos.x, b.pos.z, b.heading);

    if (b.grounded) {
      if (rampInfo.onRamp) {
        b.pos.y = rampInfo.height;
        b.onRamp = true;
        b.vy = Math.max(0, forwardSpeed) * Math.sin(rampInfo.slope);
      } else if (wasOnRamp && prevY - prevGroundY > 0.55 && forwardSpeed > 8) {
        b.grounded = false;
        b.onRamp = false;
        b.vy = Math.max(8.0, forwardSpeed * 0.46);
        b.rampCombo = Math.min(5, b.rampCombo + 1);
        b.comboTimer = 9.0;
        this.audio.playTone(280 + b.rampCombo * 35, 'triangle', 0.2, 0.13);
        this.events.emit('score:add', {
          points: 40 * b.rampCombo,
          message: COPY.toasts.rampJump(b.rampCombo)
        });
      } else {
        const slopeRiseRate = (terrainY - prevGroundY) / Math.max(dt, 0.001);
        if (slopeRiseRate > 8.8 && forwardSpeed > 26) {
          b.grounded = false;
          b.onRamp = false;
          b.vy = Math.min(10.0, slopeRiseRate * 0.82);
          this.audio.playTone(260, 'triangle', 0.14, 0.1);
        } else {
          b.pos.y = terrainY;
          b.onRamp = false;
          b.vy = 0;
        }
      }
    } else {
      b.vy -= PHYSICS_CONFIG.gravity * dt;
      b.pos.y += b.vy * dt;
      const floorY = rampInfo.onRamp ? rampInfo.height : terrainY;
      if (b.pos.y <= floorY) {
        b.pos.y = floorY;
        b.grounded = true;
        b.onRamp = rampInfo.onRamp;
        b.vy = 0;
      }
    }

    this.resolveStaticCollisions();
    this.resolveDynamicCollisions();

    b.speedKmh = Math.round(Math.hypot(b.vel.x, b.vel.z) * 3.1);
    this.audio.updateEngine(Math.abs(forwardSpeed) / 36, throttle, this.state.started && !this.state.ragdoll.ejected);

    this.bike.updateVisuals(dt, now, steerInput, throttle, forwardSpeed, terrainSlope, rampInfo.slope);

    // Dust / turf particles
    this.dustTimer += dt;
    if (b.grounded && Math.abs(forwardSpeed) > 6 && surfCfg.dustColor && this.dustTimer > 0.065) {
      this.dustTimer = 0;
      const rearWorld = new THREE.Vector3(b.pos.x - nFwdX * 1.1, b.pos.y, b.pos.z - nFwdZ * 1.1);
      this.particles.spawnDust(rearWorld, surfCfg.dustColor);
    }
  }

  private resolveStaticCollisions(): void {
    const b = this.state.bike;
    const r = PHYSICS_CONFIG.bikeRadius;
    const nearby = this.collisions.queryStaticNear(b.pos.x, b.pos.z, r + 1.5);

    for (let i = 0; i < nearby.length; i++) {
      const box = nearby[i];
      if (b.pos.y > box.topY - 0.3) continue;

      const cx = Math.max(box.minX, Math.min(b.pos.x, box.maxX));
      const cz = Math.max(box.minZ, Math.min(b.pos.z, box.maxZ));
      const dx = b.pos.x - cx;
      const dz = b.pos.z - cz;
      const d2 = dx * dx + dz * dz;

      if (d2 < r * r) {
        const dist = Math.sqrt(d2) || 0.01;
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = r - dist;
        b.pos.x += nx * overlap;
        b.pos.z += nz * overlap;

        const impactSpeed = Math.abs(b.vel.x * nx + b.vel.z * nz);
        if (impactSpeed > 19 && !this.state.ragdoll.ejected && b.shieldTimer <= 0) {
          this.bike.ejectRagdoll(b.vel);
        }

        const dot = b.vel.x * nx + b.vel.z * nz;
        b.vel.x = (b.vel.x - 1.5 * dot * nx) * 0.45;
        b.vel.z = (b.vel.z - 1.5 * dot * nz) * 0.45;
      }
    }
  }

  private resolveDynamicCollisions(): void {
    const b = this.state.bike;
    const r = PHYSICS_CONFIG.bikeRadius;

    for (let i = 0; i < this.collisions.dynamicOBBs.length; i++) {
      const obb = this.collisions.dynamicOBBs[i];
      if (b.pos.y > obb.topY - 0.25) continue;

      const res = resolveCircleOBB(b.pos, r, obb);
      if (!res.hit) continue;

      if (this.truck.matchesCollider(obb) && this.truck.chasing) {
        if (b.shieldTimer > 0 || this.state.ragdoll.ejected) {
          b.vel.x = res.nx * 14;
          b.vel.z = res.nz * 14;
          this.truck.retreatTimer = Math.max(this.truck.retreatTimer, 1.4);
        } else {
          const truckFwdX = -Math.sin(this.truck.heading) * this.truck.speed;
          const truckFwdZ = -Math.cos(this.truck.heading) * this.truck.speed;
          const launchVel = new THREE.Vector3(res.nx * 18 + truckFwdX * 0.7, 11.5, res.nz * 18 + truckFwdZ * 0.7);

          b.vel.x = res.nx * 21 + truckFwdX * 0.55;
          b.vel.z = res.nz * 21 + truckFwdZ * 0.55;
          b.vy = 7.2;
          b.grounded = false;

          this.truck.triggerRetreat();
          this.bike.ejectRagdoll(launchVel);

          if (this.truck.hitCooldown <= 0) {
            this.truck.hitCooldown = 2.0;
            this.particles.spawnTomatoBurst(b.pos, launchVel);
            this.events.emit('toast:show', { message: COPY.toasts.truckHit, accent: 'rose' });
          }
        }
      } else {
        const impactSpeed = Math.abs(b.vel.x * res.nx + b.vel.z * res.nz);
        if (impactSpeed > 17 && !this.state.ragdoll.ejected && b.shieldTimer <= 0) {
          this.bike.ejectRagdoll(b.vel);
        }
        const dot = b.vel.x * res.nx + b.vel.z * res.nz;
        if (dot < 0) {
          b.vel.x = (b.vel.x - 1.6 * dot * res.nx) * 0.45;
          b.vel.z = (b.vel.z - 1.6 * dot * res.nz) * 0.45;
        }
      }
    }
  }
}
