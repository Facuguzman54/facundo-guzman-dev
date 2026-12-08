import * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG } from '../config/physics.config';
import { WORLD_CONFIG } from '../config/world.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { normalizeAngle, type CollisionWorld, type DynamicOBB } from '../physics/CollisionTypes';
import type { Terrain } from '../world/Terrain';

export class TomatoTruck {
  readonly truckCollider: DynamicOBB;
  readonly trailerCollider: DynamicOBB;

  chasing = false;
  retreatTimer = 0;
  hitCooldown = 0;
  speed = 9.5;
  heading = -Math.PI / 2;
  readonly pos = new THREE.Vector3();

  private truckGroup = new THREE.Group();
  private trailerGroup = new THREE.Group();
  private beaconMesh!: THREE.Mesh;
  private beaconMat!: THREE.MeshBasicMaterial;
  private truckBlobShadow!: THREE.Mesh;
  private trailerBlobShadow!: THREE.Mesh;
  private truckWheels: THREE.Group[] = [];
  private trailerWheels: THREE.Group[] = [];
  private u = 0.28;
  private wheelSpinSpeed = 9.5;
  private trailerPos = new THREE.Vector3();
  private trailerHeading = -Math.PI / 2;

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
    private terrain: Terrain,
    private collisions: CollisionWorld,
    private audio: AudioManager,
    private events: EventBus,
    private curve: THREE.CatmullRomCurve3
  ) {
    const startPt = this.curve.getPointAt(this.u);
    this.pos.set(startPt.x, this.terrain.getHeight(startPt.x, startPt.z), startPt.z);

    this.truckCollider = {
      x: this.pos.x,
      z: this.pos.z,
      heading: this.heading,
      halfW: 1.48,
      halfD: 3.95,
      topY: 3.6,
      tag: 'truck'
    };
    this.trailerCollider = {
      x: this.pos.x,
      z: this.pos.z,
      heading: this.heading,
      halfW: 1.48,
      halfD: 3.35,
      topY: 3.2,
      tag: 'trailer'
    };
    this.collisions.addDynamicOBB(this.truckCollider);
    this.collisions.addDynamicOBB(this.trailerCollider);

    this.buildModel();
    this.reset();
  }

  private createTomatoCargo(boxW: number, boxH: number, boxD: number): THREE.Group {
    const group = new THREE.Group();
    const mound = new THREE.Mesh(
      new THREE.BoxGeometry(boxW - 0.16, boxH * 0.72, boxD - 0.16),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 })
    );
    mound.position.y = boxH * 0.36;
    group.add(mound);

    const cols = Math.max(4, Math.floor((boxW - 0.25) / 0.3));
    const rows = Math.max(7, Math.floor((boxD - 0.25) / 0.3));
    const total = cols * rows * 2;
    const tomatoGeo = new THREE.SphereGeometry(0.165, 7, 5);
    const tomatoMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.26 });
    const instanced = new THREE.InstancedMesh(tomatoGeo, tomatoMat, total);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;

    for (let l = 0; l < 2; l++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = (c / (cols - 1 || 1)) * 2 - 1;
          const nz = (r / (rows - 1 || 1)) * 2 - 1;
          const arch = (1 - nx * nx * 0.65) * (1 - nz * nz * 0.35);
          dummy.position.set(
            nx * (boxW * 0.43) + (Math.random() - 0.5) * 0.07,
            boxH * 0.66 + l * 0.18 + arch * 0.35,
            nz * (boxD * 0.45) + (Math.random() - 0.5) * 0.07
          );
          dummy.scale.set(0.92 + Math.random() * 0.2, 0.84 + Math.random() * 0.16, 0.92 + Math.random() * 0.2);
          dummy.updateMatrix();
          instanced.setMatrixAt(idx, dummy.matrix);
          const s = Math.random();
          color.setHex(s < 0.72 ? 0xdc2626 : s < 0.92 ? 0xef4444 : 0xf97316);
          instanced.setColorAt(idx, color);
          idx++;
        }
      }
    }
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    group.add(instanced);
    return group;
  }

  private buildOpenCargoBox(w: number, h: number, d: number, wallColor: number): THREE.Group {
    const box = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.55 });
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), ribMat);
    floor.position.y = 0.08;
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, d), wallMat);
    sideL.position.set(-w / 2 + 0.07, h / 2, 0);
    sideL.castShadow = true;
    const sideR = sideL.clone();
    sideR.position.x = w / 2 - 0.07;
    const frontW = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), wallMat);
    frontW.position.set(0, h / 2, -d / 2 + 0.07);
    const backW = frontW.clone();
    backW.position.z = d / 2 - 0.07;

    box.add(floor, sideL, sideR, frontW, backW, this.createTomatoCargo(w, h, d));
    return box;
  }

  private buildModel(): void {
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.8 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.85 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

    const makeWheel = (): THREE.Group => {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.38, 12), tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.41, 8), chromeMat);
      hub.rotation.z = Math.PI / 2;
      wg.add(tire, hub);
      return wg;
    };

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.38, 7.6), chassisMat);
    chassis.position.set(0, 0.75, 0);
    chassis.castShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.35, 2.3), cabMat);
    cab.position.set(0, 2.05, -2.55);
    cab.castShadow = true;
    const deflector = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.45, 1.7), cabMat);
    deflector.position.set(0, 3.38, -2.35);
    deflector.rotation.x = 0.22;

    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d });
    this.beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.28, 10), this.beaconMat);
    this.beaconMesh.position.set(0, 3.68, -2.85);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.95, 0.12), glassMat);
    windshield.position.set(0, 2.35, -3.71);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.85, 0.12), chromeMat);
    grille.position.set(0, 1.35, -3.72);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.36, 0.42), chromeMat);
    bumper.position.set(0, 0.78, -3.76);

    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.08), lightMat);
    hlL.position.set(-0.98, 1.15, -3.73);
    const hlR = hlL.clone();
    hlR.position.x = 0.98;

    const cargo = this.buildOpenCargoBox(2.6, 1.45, 4.9, 0x15803d);
    cargo.position.set(0, 0.95, 1.25);

    this.truckGroup.add(chassis, cab, deflector, this.beaconMesh, windshield, grille, bumper, hlL, hlR, cargo);

    const twCoords: ReadonlyArray<[number, number, number]> = [
      [-1.22, 0.55, -2.65],
      [1.22, 0.55, -2.65],
      [-1.22, 0.55, 1.65],
      [1.22, 0.55, 1.65],
      [-1.22, 0.55, 2.85],
      [1.22, 0.55, 2.85]
    ];
    for (const [wx, wy, wz] of twCoords) {
      const w = makeWheel();
      w.position.set(wx, wy, wz);
      this.truckGroup.add(w);
      this.truckWheels.push(w);
    }

    const tChassis = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.35, 6.4), chassisMat);
    tChassis.position.set(0, 0.75, 0);
    tChassis.castShadow = true;
    const drawbar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 2.1), chassisMat);
    drawbar.position.set(0, 0.75, -4.1);
    const tCargo = this.buildOpenCargoBox(2.62, 1.5, 6.2, 0x15803d);
    tCargo.position.set(0, 0.92, 0);
    this.trailerGroup.add(tChassis, drawbar, tCargo);

    const trwCoords: ReadonlyArray<[number, number, number]> = [
      [-1.22, 0.55, -2.05],
      [1.22, 0.55, -2.05],
      [-1.22, 0.55, 2.05],
      [1.22, 0.55, 2.05]
    ];
    for (const [wx, wy, wz] of trwCoords) {
      const w = makeWheel();
      w.position.set(wx, wy, wz);
      this.trailerGroup.add(w);
      this.trailerWheels.push(w);
    }

    const blobMat = new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    });
    this.truckBlobShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 8.2), blobMat);
    this.truckBlobShadow.rotation.x = -Math.PI / 2;
    this.truckBlobShadow.position.y = 0.06;
    this.truckBlobShadow.visible = false;
    this.truckGroup.add(this.truckBlobShadow);

    this.trailerBlobShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.8), blobMat);
    this.trailerBlobShadow.rotation.x = -Math.PI / 2;
    this.trailerBlobShadow.position.y = 0.06;
    this.trailerBlobShadow.visible = false;
    this.trailerGroup.add(this.trailerBlobShadow);

    this.scene.add(this.truckGroup, this.trailerGroup);
  }

  setBlobShadowVisible(visible: boolean): void {
    this.truckBlobShadow.visible = visible;
    this.trailerBlobShadow.visible = visible;
  }

  reset(): void {
    this.chasing = false;
    this.events.emit('truck:chaseChanged', { chasing: false });
    this.retreatTimer = 0;
    this.hitCooldown = 0;
    this.u = 0.28;
    this.speed = 9.5;
    this.beaconMat.color.setHex(0x7f1d1d);
    this.beaconMesh.scale.setScalar(1);
    const pt = this.curve.getPointAt(this.u);
    const tan = this.curve.getTangentAt(this.u);
    this.pos.set(pt.x, this.terrain.getHeight(pt.x, pt.z), pt.z);
    this.heading = Math.atan2(-tan.x, -tan.z);
    this.trailerHeading = this.heading;
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    this.trailerPos.set(this.pos.x - fwdX * 8.6, 0, this.pos.z - fwdZ * 8.6);
    this.syncTransforms(0);
  }

  private syncTransforms(dt: number): void {
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    if (this.retreatTimer > 0) {
      this.trailerHeading += normalizeAngle(this.heading - this.trailerHeading) * Math.min(1, 5 * dt);
    } else {
      const dx = this.pos.x - this.trailerPos.x;
      const dz = this.pos.z - this.trailerPos.z;
      if (dx * dx + dz * dz > 0.01) {
        this.trailerHeading = Math.atan2(-dx, -dz);
      }
    }

    const trFwdX = -Math.sin(this.trailerHeading);
    const trFwdZ = -Math.cos(this.trailerHeading);
    const rearHitchX = this.pos.x - fwdX * 4.1;
    const rearHitchZ = this.pos.z - fwdZ * 4.1;
    const tx = rearHitchX - trFwdX * 4.4;
    const tz = rearHitchZ - trFwdZ * 4.4;
    this.trailerPos.set(tx, this.terrain.getHeight(tx, tz), tz);

    this.pos.y = this.terrain.getHeight(this.pos.x, this.pos.z);

    this.truckGroup.position.copy(this.pos);
    this.truckGroup.rotation.y = this.heading;
    const tSlope = this.terrain.getSlopeAngles(this.pos.x, this.pos.z, this.heading);
    this.truckGroup.rotation.x = tSlope.pitch;
    this.truckGroup.rotation.z = tSlope.roll;

    this.trailerGroup.position.copy(this.trailerPos);
    this.trailerGroup.rotation.y = this.trailerHeading;
    const trSlope = this.terrain.getSlopeAngles(this.trailerPos.x, this.trailerPos.z, this.trailerHeading);
    this.trailerGroup.rotation.x = trSlope.pitch;
    this.trailerGroup.rotation.z = trSlope.roll;

    this.truckCollider.x = this.pos.x;
    this.truckCollider.z = this.pos.z;
    this.truckCollider.heading = this.heading;
    this.truckCollider.topY = this.pos.y + 3.6;

    this.trailerCollider.x = this.trailerPos.x;
    this.trailerCollider.z = this.trailerPos.z;
    this.trailerCollider.heading = this.trailerHeading;
    this.trailerCollider.topY = this.trailerPos.y + 3.2;

    if (dt > 0) {
      const rotStep = this.wheelSpinSpeed * dt * 1.6;
      for (const w of this.truckWheels) w.rotation.x -= rotStep;
      for (const w of this.trailerWheels) w.rotation.x -= rotStep;
    }
  }

  update(dt: number, now: number): void {
    if (this.hitCooldown > 0) {
      this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    }

    if (this.state.catches >= 2 && !this.chasing) {
      this.chasing = true;
      this.audio.playHorn();
      this.events.emit('toast:show', { message: COPY.toasts.truckChaseStart, accent: 'rose' });
      this.events.emit('truck:chaseChanged', { chasing: true });
    }

    if (this.chasing) {
      const blink = Math.sin(now * 0.022) > 0;
      this.beaconMat.color.setHex(blink ? 0xff2a2a : 0xfacc15);
      this.beaconMesh.scale.setScalar(blink ? 1.25 : 0.95);

      if (this.retreatTimer > 0) {
        this.retreatTimer = Math.max(0, this.retreatTimer - dt);
        const reverseSpeed = 9.0;
        const fwdX = -Math.sin(this.heading);
        const fwdZ = -Math.cos(this.heading);
        this.pos.x -= fwdX * reverseSpeed * dt;
        this.pos.z -= fwdZ * reverseSpeed * dt;
        this.wheelSpinSpeed = -reverseSpeed;
      } else {
        const dx = this.state.bike.pos.x - this.pos.x;
        const dz = this.state.bike.pos.z - this.pos.z;
        const desiredHeading = Math.atan2(-dx, -dz);
        const diff = normalizeAngle(desiredHeading - this.heading);
        const maxTurn = 1.45;
        this.heading = normalizeAngle(this.heading + Math.max(-maxTurn * dt, Math.min(maxTurn * dt, diff)));

        const chaseSpeed = 17.5;
        const fwdX = -Math.sin(this.heading);
        const fwdZ = -Math.cos(this.heading);
        this.pos.x += fwdX * chaseSpeed * dt;
        this.pos.z += fwdZ * chaseSpeed * dt;
        this.speed = chaseSpeed;
        this.wheelSpinSpeed = chaseSpeed;
      }

      const b = WORLD_CONFIG.playableBounds;
      this.pos.x = Math.max(b.minX + 6, Math.min(b.maxX - 6, this.pos.x));
      this.pos.z = Math.max(b.minZ + 6, Math.min(b.maxZ - 6, this.pos.z));
    } else {
      const totalLen = this.curve.getLength();
      this.u = (this.u + (this.speed * dt) / totalLen) % 1;
      const pt = this.curve.getPointAt(this.u);
      const tan = this.curve.getTangentAt(this.u);
      // Cruise smoothly in the outer lane of the Circunvalación
      const laneOffset = 3.2;
      const rightX = -tan.z;
      const rightZ = tan.x;
      this.pos.x = pt.x + rightX * laneOffset;
      this.pos.z = pt.z + rightZ * laneOffset;
      this.heading = Math.atan2(-tan.x, -tan.z);
      this.wheelSpinSpeed = this.speed;
    }

    this.syncTransforms(dt);
  }

  matchesCollider(obb: DynamicOBB): boolean {
    return obb === this.truckCollider || obb === this.trailerCollider;
  }

  triggerRetreat(): void {
    this.retreatTimer = PHYSICS_CONFIG.truckRetreatDuration;
  }
}
