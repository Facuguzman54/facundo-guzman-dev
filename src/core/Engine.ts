import * as THREE from 'three';
import type { CameraMode, TimeOfDay } from './GameState';

const BG_DAY = new THREE.Color(0x0ea5e9);
const FOG_DAY = new THREE.Color(0x38bdf8);
const BG_SUNSET = new THREE.Color(0x1e1b4b);
const FOG_SUNSET = new THREE.Color(0x7c2d12);
const BG_NIGHT = new THREE.Color(0x04091a);
const FOG_NIGHT = new THREE.Color(0x09132e);
const ZONDA_TINT = new THREE.Color(0xb45309);
const ZONDA_TINT_NIGHT = new THREE.Color(0x5c2d0c);

export interface QualityProfile {
  isMobile: boolean;
  pixelRatio: number;
  shadowMapSize: number;
  maxDustParticles: number;
  shadowsEnabled: boolean;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.OrthographicCamera;
  readonly fpCamera: THREE.PerspectiveCamera;
  readonly hemiLight: THREE.HemisphereLight;
  readonly sunLight: THREE.DirectionalLight;
  readonly isoOffset = new THREE.Vector3(38, 34, 38);
  readonly quality: QualityProfile;

  private readonly starfield: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly finalBgColor = new THREE.Color();
  private readonly finalFogColor = new THREE.Color();

  private cameraMode: CameraMode = 'first-person';
  private frustumSize = 38;
  private currentZoom = 1;
  private camTarget = new THREE.Vector3();
  private fpInitialized = false;
  private fpSmoothedPitch = 0;
  private fpSmoothedTilt = 0;
  private fpSmoothedY = 0;
  private fpDesiredPos = new THREE.Vector3();
  private fpLookDir = new THREE.Vector3(0, 0, -1);
  private fpDesiredLookDir = new THREE.Vector3(0, 0, -1);
  private fpLookTarget = new THREE.Vector3();
  private fpUp = new THREE.Vector3(0, 1, 0);
  private rafId = 0;
  private lastTime = 0;
  private onTick: ((dt: number, now: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.quality = this.detectQuality();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.quality.isMobile,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.quality.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0ea5e9);
    this.scene.fog = new THREE.FogExp2(0x38bdf8, 0.0026);

    this.frustumSize = this.computeFrustumSize();
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      0.1,
      460
    );
    this.fpCamera = new THREE.PerspectiveCamera(72, aspect, 0.12, 520);

    this.hemiLight = new THREE.HemisphereLight(0xfef08a, 0x78350f, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.3);
    this.sunLight.position.set(55, 92, 42);
    this.sunLight.castShadow = this.quality.shadowsEnabled;
    this.sunLight.shadow.mapSize.width = this.quality.shadowMapSize;
    this.sunLight.shadow.mapSize.height = this.quality.shadowMapSize;

    const d = this.quality.isMobile ? 64 : 86;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 250;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const stars = this.createStarfield();
    this.starfield = stars.points;
    this.starMaterial = stars.material;
    this.scene.add(this.starfield);

    window.addEventListener('resize', this.handleResize);
  }

  private createStarfield(): { points: THREE.Points; material: THREE.PointsMaterial } {
    const starCount = 220;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const palette = [0xf8fafc, 0xe0f2fe, 0xdbeafe, 0xfef9c3];
    const tmpColor = new THREE.Color();

    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < starCount; i++) {
      const u = rand();
      const v = rand();
      const sinElev = 0.09 + u * 0.91;
      const cosElev = Math.sqrt(Math.max(0, 1 - sinElev * sinElev));
      const theta = v * Math.PI * 2;
      const radius = 215 + rand() * 35;

      positions[i * 3] = Math.cos(theta) * cosElev * radius;
      positions[i * 3 + 1] = sinElev * radius;
      positions[i * 3 + 2] = Math.sin(theta) * cosElev * radius;

      tmpColor.setHex(palette[i % palette.length]).multiplyScalar(0.72 + rand() * 0.28);
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: this.quality.isMobile ? 2.4 : 2.1,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false
    });

    const points = new THREE.Points(geometry, material);
    points.visible = false;
    points.frustumCulled = false;
    points.renderOrder = -1;
    return { points, material };
  }

  private detectQuality(): QualityProfile {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const isSmall = window.innerWidth < 820;
    const isMobile = isCoarse || isSmall;
    const dpr = window.devicePixelRatio || 1;
    return {
      isMobile,
      pixelRatio: Math.min(dpr, isMobile ? 1.5 : 2),
      shadowMapSize: isMobile ? 1024 : 2048,
      maxDustParticles: isMobile ? 42 : 80,
      shadowsEnabled: true
    };
  }

  private computeFrustumSize(): number {
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    // In vertical mobile view, widen vertical frustum slightly so the player sees enough ahead
    return aspect < 0.85 ? 44 : 38;
  }

  private handleResize = (): void => {
    this.frustumSize = this.computeFrustumSize();
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera.left = (-this.frustumSize * aspect) / 2;
    this.camera.right = (this.frustumSize * aspect) / 2;
    this.camera.top = this.frustumSize / 2;
    this.camera.bottom = -this.frustumSize / 2;
    this.camera.updateProjectionMatrix();
    this.fpCamera.aspect = aspect;
    this.fpCamera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  setTimeOfDay(mode: TimeOfDay, zondaIntensity = 0): void {
    const z = THREE.MathUtils.clamp(zondaIntensity, 0, 1);

    const baseBg = mode === 'night' ? BG_NIGHT : mode === 'sunset' ? BG_SUNSET : BG_DAY;
    const baseFog = mode === 'night' ? FOG_NIGHT : mode === 'sunset' ? FOG_SUNSET : FOG_DAY;
    const zondaTint = mode === 'night' ? ZONDA_TINT_NIGHT : ZONDA_TINT;
    const zondaBgMix = mode === 'night' ? z * 0.42 : z * 0.52;
    const zondaFogMix = mode === 'night' ? z * 0.55 : z * 0.65;

    this.finalBgColor.copy(baseBg).lerp(zondaTint, zondaBgMix);
    this.finalFogColor.copy(baseFog).lerp(zondaTint, zondaFogMix);

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.finalBgColor);
    } else {
      this.scene.background = this.finalBgColor.clone();
    }

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.finalFogColor);
      const baseDensity = mode === 'night' ? 0.004 : mode === 'sunset' ? 0.0034 : 0.0025;
      this.scene.fog.density = baseDensity + z * 0.0032;
    }

    if (mode === 'night') {
      this.sunLight.color.setHex(0x93c5fd);
      this.sunLight.intensity = 0.42;
      this.hemiLight.color.setHex(0x1e3a8a);
      this.hemiLight.groundColor.setHex(0x020617);
      this.hemiLight.intensity = 0.34;
      this.starfield.visible = true;
      this.starMaterial.opacity = THREE.MathUtils.clamp(0.95 * (1 - z * 0.45), 0.25, 0.95);
    } else if (mode === 'sunset') {
      this.sunLight.color.setHex(0xfb923c);
      this.sunLight.intensity = 1.05;
      this.hemiLight.color.setHex(0xfdba74);
      this.hemiLight.groundColor.setHex(0x1e1b4b);
      this.hemiLight.intensity = 0.62;
      this.starfield.visible = true;
      this.starMaterial.opacity = THREE.MathUtils.clamp(0.26 * (1 - z * 0.6), 0.04, 0.26);
    } else {
      this.sunLight.color.setHex(0xfffbeb);
      this.sunLight.intensity = 1.3;
      this.hemiLight.color.setHex(0xfef08a);
      this.hemiLight.groundColor.setHex(0x78350f);
      this.hemiLight.intensity = 0.9;
      this.starfield.visible = false;
      this.starMaterial.opacity = 0;
    }
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'first-person') {
      this.fpInitialized = false;
    }
  }

  followTarget(target: THREE.Vector3, dt: number, instant = false): void {
    this.camTarget.copy(target).add(this.isoOffset);
    if (instant) {
      this.camera.position.copy(this.camTarget);
    } else {
      this.camera.position.lerp(this.camTarget, Math.min(1, 7.2 * dt));
    }
    this.camera.lookAt(target.x, target.y + 1, target.z);

    // Panoramic zoom-out as the player climbs up mountains / miradores
    const altT = Math.max(0, Math.min(1, (target.y - 3) / 18));
    const desiredZoom = 1 - altT * 0.24;
    const nextZoom = instant
      ? desiredZoom
      : this.currentZoom + (desiredZoom - this.currentZoom) * Math.min(1, 3.2 * dt);
    if (Math.abs(nextZoom - this.currentZoom) > 0.0005 || instant) {
      this.currentZoom = nextZoom;
      this.camera.zoom = nextZoom;
      this.camera.updateProjectionMatrix();
    }

    // Move directional shadow frustum along with the player so shadows stay crisp across the big map
    this.sunLight.position.set(target.x + 55, target.y + 92, target.z + 42);
    this.sunLight.target.position.set(target.x, target.y, target.z);
    this.sunLight.target.updateMatrixWorld();
    this.starfield.position.set(target.x, target.y, target.z);
  }

  followBike(
    pos: THREE.Vector3,
    heading: number,
    pitch: number,
    tilt: number,
    dt: number,
    instant = false
  ): void {
    if (this.cameraMode !== 'first-person') {
      this.followTarget(pos, dt, instant);
      return;
    }

    const snap = instant || !this.fpInitialized;
    this.fpInitialized = true;

    const clampedPitch = THREE.MathUtils.clamp(pitch, -0.5, 0.5);
    const clampedTilt = THREE.MathUtils.clamp(tilt, -0.6, 0.6);

    if (snap) {
      this.fpSmoothedPitch = clampedPitch;
      this.fpSmoothedTilt = clampedTilt;
    } else {
      const k = Math.min(1, 14 * dt);
      this.fpSmoothedPitch += (clampedPitch - this.fpSmoothedPitch) * k;
      this.fpSmoothedTilt += (clampedTilt - this.fpSmoothedTilt) * k;
    }

    // Rider helmet/eye local offset tuned to frame the XR cockpit & blue LCD dash in the lower ~22-28% of the viewport
    const baseY = 1.835;
    const baseZ = 0.04;
    const pitchInfluence = this.fpSmoothedPitch * 0.35;
    const tiltInfluence = this.fpSmoothedTilt * 0.45;

    const sinP = Math.sin(pitchInfluence);
    const cosP = Math.cos(pitchInfluence);
    const pitchedY = baseY * cosP - baseZ * sinP;
    const pitchedZ = baseY * sinP + baseZ * cosP;

    const sinT = Math.sin(tiltInfluence);
    const cosT = Math.cos(tiltInfluence);
    const localX = -pitchedY * sinT;
    const localY = pitchedY * cosT;
    const localZ = pitchedZ;

    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    const worldOffsetX = localX * cosH + localZ * sinH;
    const worldOffsetZ = -localX * sinH + localZ * cosH;

    const desiredY = Math.max(pos.y + 1.35, pos.y + localY);
    this.fpDesiredPos.set(pos.x + worldOffsetX, desiredY, pos.z + worldOffsetZ);

    if (snap) {
      this.fpSmoothedY = desiredY;
      this.fpCamera.position.copy(this.fpDesiredPos);
    } else {
      const yK = Math.min(1, 18 * dt);
      this.fpSmoothedY += (desiredY - this.fpSmoothedY) * yK;
      const finalY = Math.max(pos.y + 1.35, this.fpSmoothedY);
      this.fpCamera.position.set(this.fpDesiredPos.x, finalY, this.fpDesiredPos.z);
    }

    // Look forward down the trail (-sin(heading), -cos(heading)), pitched with terrain slope
    // Subtle -0.085 rad downward tilt keeps the XR dash/mirrors/grips cleanly framed without crowding the trail & mountains
    const fwdX = -sinH;
    const fwdZ = -cosH;
    const lookPitch = this.fpSmoothedPitch * 0.68 - 0.085;
    const cosLook = Math.cos(lookPitch);
    const sinLook = Math.sin(lookPitch);
    this.fpDesiredLookDir.set(fwdX * cosLook, sinLook, fwdZ * cosLook).normalize();

    if (snap) {
      this.fpLookDir.copy(this.fpDesiredLookDir);
    } else {
      const lookK = Math.min(1, 14 * dt);
      this.fpLookDir.lerp(this.fpDesiredLookDir, lookK);
      if (this.fpLookDir.lengthSq() < 1e-6) {
        this.fpLookDir.copy(this.fpDesiredLookDir);
      } else {
        this.fpLookDir.normalize();
      }
    }

    this.fpLookTarget.copy(this.fpCamera.position).addScaledVector(this.fpLookDir, 24);

    // Subtle bank roll via camera up-vector so it composes cleanly with lookAt
    const bankRoll = this.fpSmoothedTilt * 0.35;
    const sinRoll = Math.sin(bankRoll);
    const cosRoll = Math.cos(bankRoll);
    this.fpUp.set(-cosH * sinRoll, cosRoll, sinH * sinRoll).normalize();
    this.fpCamera.up.copy(this.fpUp);
    this.fpCamera.lookAt(this.fpLookTarget);

    // Keep directional shadow frustum following the bike
    this.sunLight.position.set(pos.x + 55, pos.y + 92, pos.z + 42);
    this.sunLight.target.position.set(pos.x, pos.y, pos.z);
    this.sunLight.target.updateMatrixWorld();
    this.starfield.position.set(pos.x, pos.y, pos.z);
  }

  start(tick: (dt: number, now: number) => void): void {
    this.onTick = tick;
    this.lastTime = performance.now();
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.onTick?.(dt, now);
      const activeCamera = this.cameraMode === 'first-person' ? this.fpCamera : this.camera;
      this.renderer.render(this.scene, activeCamera);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.starfield.geometry.dispose();
    this.starMaterial.dispose();
    this.renderer.dispose();
  }
}
