import * as THREE from 'three';
import { PHYSICS_CONFIG, type SurfaceType } from '../config/physics.config';
import { WORLD_CONFIG } from '../config/world.config';

export type CameraMode = 'isometric' | 'first-person';
export type TimeOfDay = 'day' | 'sunset' | 'night';

export interface BikeState {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  vy: number;
  grounded: boolean;
  onRamp: boolean;
  tilt: number;
  pitch: number;
  wheelRot: number;
  shieldTimer: number;
  speedKmh: number;
  rampCombo: number;
  comboTimer: number;
  turboActive: boolean;
}

export interface RagdollState {
  ejected: boolean;
  timer: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  torsoPitch: number;
}

export class GameState {
  started = false;
  score = 0;
  catches = 0;
  readonly totalCatches = PHYSICS_CONFIG.totalCatches;
  readonly totalSecrets = PHYSICS_CONFIG.totalSecrets;
  missionCompleted = false;
  elapsedTime = 0;
  currentSurface: SurfaceType = 'trail';
  codyCooldown = 0;
  scoreSavedForRun = false;
  timeOfDay: TimeOfDay = 'day';
  nightTriggered = false;
  cameraMode: CameraMode = 'first-person';
  foundSecrets = new Set<string>();

  zonda = {
    active: false,
    dirX: 1,
    dirZ: 0.35,
    intensity: 0
  };

  bike: BikeState = {
    pos: new THREE.Vector3(WORLD_CONFIG.spawn.x, 0, WORLD_CONFIG.spawn.z),
    vel: new THREE.Vector3(),
    heading: WORLD_CONFIG.spawn.heading,
    vy: 0,
    grounded: true,
    onRamp: false,
    tilt: 0,
    pitch: 0,
    wheelRot: 0,
    shieldTimer: 0,
    speedKmh: 0,
    rampCombo: 0,
    comboTimer: 0,
    turboActive: false
  };

  ragdoll: RagdollState = {
    ejected: false,
    timer: 0,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rotVel: new THREE.Vector3(),
    torsoPitch: 0
  };

  resetRun(spawnY: number): void {
    this.score = 0;
    this.catches = 0;
    this.missionCompleted = false;
    this.elapsedTime = 0;
    this.codyCooldown = 0;
    this.scoreSavedForRun = false;
    this.timeOfDay = 'day';
    this.nightTriggered = false;
    this.foundSecrets.clear();

    this.bike.pos.set(WORLD_CONFIG.spawn.x, spawnY + 0.3, WORLD_CONFIG.spawn.z);
    this.bike.vel.set(0, 0, 0);
    this.bike.heading = WORLD_CONFIG.spawn.heading;
    this.bike.vy = 0;
    this.bike.grounded = true;
    this.bike.onRamp = false;
    this.bike.shieldTimer = 0;
    this.bike.rampCombo = 0;
    this.bike.comboTimer = 0;
    this.bike.speedKmh = 0;
    this.bike.turboActive = false;

    this.ragdoll.ejected = false;
    this.ragdoll.timer = 0;
  }
}
