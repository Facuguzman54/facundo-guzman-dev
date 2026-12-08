import * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG } from '../config/physics.config';
import { WORLD_CONFIG } from '../config/world.config';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { CollisionWorld } from '../physics/CollisionTypes';
import type { Terrain } from '../world/Terrain';

export class BikeEntity {
  readonly group = new THREE.Group();
  readonly bodyGroup = new THREE.Group();
  readonly riderGroup = new THREE.Group();

  private frontWheel!: THREE.Group;
  private rearWheel!: THREE.Group;
  private handlebarGroup!: THREE.Group;
  private shieldRingMesh!: THREE.Mesh;
  private blobShadowMesh!: THREE.Mesh;
  private riderTorso!: THREE.Group;
  private headlightSpot!: THREE.SpotLight;
  private headlightBeam!: THREE.Mesh;
  private turboFlame!: THREE.Mesh;
  private firstPerson = false;
  private headlightOn = false;
  private allowSpotLight = true;
  private dashCanvas: HTMLCanvasElement | null = null;
  private dashCtx: CanvasRenderingContext2D | null = null;
  private dashTexture: THREE.CanvasTexture | null = null;
  private lastDashUpdate = -1000;
  private dashRpm = 1.4;
  private tripKm = 0;
  private lastSteerInput = 0;
  private lastThrottle = 0;

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
    private terrain: Terrain,
    private collisions: CollisionWorld,
    private audio: AudioManager,
    private events: EventBus
  ) {
    this.group.add(this.bodyGroup);
    this.scene.add(this.group);
    this.buildModel();
  }

  private buildModel(): void {
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.22 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.72 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    const goldFork = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.28, metalness: 0.82 });

    const makeWheel = (): THREE.Group => {
      const wGroup = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.14, 10, 20), tireMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 12), darkMetal);
      rim.rotation.z = Math.PI / 2;
      wGroup.add(tire, rim);
      return wGroup;
    };

    this.frontWheel = makeWheel();
    this.frontWheel.position.set(0, 0.46, -1.05);
    this.group.add(this.frontWheel);

    this.rearWheel = makeWheel();
    this.rearWheel.position.set(0, 0.46, 1.0);
    this.group.add(this.rearWheel);

    this.shieldRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.45, 1.75, 28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    this.shieldRingMesh.rotation.x = -Math.PI / 2;
    this.shieldRingMesh.position.y = 0.08;
    this.shieldRingMesh.visible = false;
    this.group.add(this.shieldRingMesh);

    // Lightweight contact blob shadow used when real shadowMap is disabled on low-end mobile
    this.blobShadowMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 16),
      new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.36, depthWrite: false })
    );
    this.blobShadowMesh.rotation.x = -Math.PI / 2;
    this.blobShadowMesh.scale.set(0.65, 1.35, 1);
    this.blobShadowMesh.position.y = 0.05;
    this.blobShadowMesh.visible = false;
    this.group.add(this.blobShadowMesh);

    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.85), darkMetal);
    engine.position.set(0, 0.72, 0.05);
    engine.castShadow = true;

    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 8), darkMetal);
    exhaust.rotation.x = Math.PI / 2 + 0.18;
    exhaust.position.set(0.24, 0.76, 0.72);

    this.turboFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.65, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 })
    );
    this.turboFlame.rotation.x = Math.PI / 2;
    this.turboFlame.position.set(0.24, 0.84, 1.4);
    this.turboFlame.visible = false;

    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.75), redMat);
    tank.position.set(0, 1.15, -0.25);
    tank.rotation.x = -0.2;
    tank.castShadow = true;

    const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.65), whiteMat);
    frontFender.position.set(0, 1.16, -0.95);
    frontFender.rotation.x = 0.25;

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.95), darkMetal);
    seat.position.set(0, 1.06, 0.48);
    seat.castShadow = true;

    const tailPlastic = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.55), redMat);
    tailPlastic.position.set(0, 1.12, 1.02);
    tailPlastic.rotation.x = 0.18;

    const forkL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 8), goldFork);
    forkL.position.set(-0.16, 0.92, -0.82);
    forkL.rotation.x = -0.35;
    const forkR = forkL.clone();
    forkR.position.x = 0.16;

    this.bodyGroup.add(engine, exhaust, this.turboFlame, tank, frontFender, seat, tailPlastic, forkL, forkR);

    this.handlebarGroup = new THREE.Group();
    this.handlebarGroup.position.set(0, 1.32, -0.62);
    this.buildHandlebarCockpit(redMat, whiteMat, darkMetal, goldFork);
    this.bodyGroup.add(this.handlebarGroup);

    // Articulated Rider (Ragdoll)
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.1, metalness: 0.8 });

    this.riderGroup.position.set(0, 1.15, 0.25);
    this.bodyGroup.add(this.riderGroup);

    this.riderTorso = new THREE.Group();
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.28), jacketMat);
    chest.position.y = 0.29;
    chest.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.3), accentMat);
    stripe.position.y = 0.36;
    this.riderTorso.add(chest, stripe);
    this.riderGroup.add(this.riderTorso);

    const head = new THREE.Group();
    head.position.set(0, 0.68, -0.02);
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.38), helmetMat);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.06), visorMat);
    visor.position.set(0, 0.02, -0.19);
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.22), accentMat);
    peak.position.set(0, 0.16, -0.22);
    peak.rotation.x = 0.2;
    head.add(helmet, visor, peak);
    this.riderTorso.add(head);

    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.52), jacketMat);
    leftArm.position.set(-0.28, 0.46, -0.25);
    leftArm.rotation.x = -0.35;
    const rightArm = leftArm.clone();
    rightArm.position.x = 0.28;
    this.riderTorso.add(leftArm, rightArm);

    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.52, 0.18), pantsMat);
    leftLeg.position.set(-0.24, -0.16, -0.1);
    leftLeg.rotation.x = -0.45;
    const rightLeg = leftLeg.clone();
    rightLeg.position.x = 0.24;
    this.riderGroup.add(leftLeg, rightLeg);
  }

  private addTubeBetween(
    parent: THREE.Object3D,
    start: THREE.Vector3,
    end: THREE.Vector3,
    radiusStart: number,
    radiusEnd: number,
    material: THREE.Material,
    radialSegments = 8
  ): THREE.Mesh {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusEnd, radiusStart, len, radialSegments),
      material
    );
    mesh.position.addVectors(start, end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent.add(mesh);
    return mesh;
  }

  private createCrossbarPadTexture(): THREE.CanvasTexture | null {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 64);

    // Honda XR red center band with crisp white pin-stripes
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 13, 128, 38);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 11, 128, 2);
    ctx.fillRect(0, 51, 128, 2);

    // Subtle fabric texture seams
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 128; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 64);
      ctx.stroke();
    }

    // Crisp "XR" branding facing the rider (+Z/+Y side of the rotated cylinder)
    const drawBadge = (cx: number) => {
      ctx.save();
      ctx.translate(cx, 32);
      ctx.rotate(Math.PI / 2);
      ctx.font = 'italic 900 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('XR', 1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('XR', 0, 0);
      ctx.restore();
    };
    drawBadge(18);
    drawBadge(82);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildHandlebarCockpit(
    redMat: THREE.MeshStandardMaterial,
    whiteMat: THREE.MeshStandardMaterial,
    darkMetal: THREE.MeshStandardMaterial,
    goldFork: THREE.MeshStandardMaterial
  ): void {
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0f141e, roughness: 0.92, metalness: 0.05 });
    const matteBezelMat = new THREE.MeshStandardMaterial({ color: 0x131a26, roughness: 0.72, metalness: 0.16 });
    const leverMetalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.85 });
    const mirrorGlassMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.08, metalness: 0.92 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.22, metalness: 0.9 });

    // 1. Top triple clamp, fork caps, risers & ignition key cylinder
    const tripleClamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.026, 0.082), darkMetal);
    tripleClamp.position.set(0, -0.044, -0.024);
    this.handlebarGroup.add(tripleClamp);

    for (const side of [-1, 1] as const) {
      const forkCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.032, 10), darkMetal);
      forkCollar.position.set(side * 0.155, -0.044, -0.024);
      const forkCap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), goldFork);
      forkCap.position.set(side * 0.155, -0.025, -0.024);

      const riser = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.034), darkMetal);
      riser.position.set(side * 0.068, -0.012, 0.0);
      const clampCap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.03, 8), leverMetalMat);
      clampCap.rotation.z = Math.PI / 2;
      clampCap.position.set(side * 0.068, 0.012, 0.0);

      this.handlebarGroup.add(forkCollar, forkCap, riser, clampCap);
    }

    const stemNut = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.023, 0.016, 6), chromeMat);
    stemNut.position.set(0, -0.025, -0.024);
    this.handlebarGroup.add(stemNut);

    // Ignition key cylinder cleanly nestled below the dash
    const ignitionGroup = new THREE.Group();
    ignitionGroup.position.set(0, -0.008, -0.056);
    ignitionGroup.rotation.x = -0.46;
    const ignBody = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.025, 0.034, 12), matteBezelMat);
    ignBody.rotation.x = Math.PI / 2;
    const ignRing = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.003, 6, 12), chromeMat);
    ignRing.position.z = 0.017;
    const ignFace = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 10), darkMetal);
    ignFace.rotation.x = Math.PI / 2;
    ignFace.position.z = 0.017;
    const keyBlade = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.016), chromeMat);
    keyBlade.position.set(0, 0, 0.024);
    const keyHead = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.008), rubberMat);
    keyHead.position.set(0, 0.004, 0.032);
    const keyAccent = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.006, 0.009), redMat);
    keyAccent.position.set(0, 0.01, 0.032);
    ignitionGroup.add(ignBody, ignRing, ignFace, keyBlade, keyHead, keyAccent);
    this.handlebarGroup.add(ignitionGroup);

    // 2. Tapered dark-metal enduro handlebar with sweep/rise, rubber grips, levers & switchgear
    const centerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.175, 10), darkMetal);
    centerBar.rotation.z = Math.PI / 2;
    centerBar.position.set(0, 0.012, 0.0);
    this.handlebarGroup.add(centerBar);

    for (const side of [-1, 1] as const) {
      const pClamp = new THREE.Vector3(side * 0.084, 0.012, 0.0);
      const pElbow = new THREE.Vector3(side * 0.172, 0.044, 0.018);
      const pEnd = new THREE.Vector3(side * 0.435, 0.048, 0.068);

      // Tapered rise & swept outer tube
      this.addTubeBetween(this.handlebarGroup, pClamp, pElbow, 0.017, 0.015, darkMetal, 10);
      this.addTubeBetween(this.handlebarGroup, pElbow, pEnd, 0.015, 0.0125, darkMetal, 10);

      // Joint cap at bend for seamless silhouette
      const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 8, 6), darkMetal);
      elbowCap.position.copy(pElbow);
      this.handlebarGroup.add(elbowCap);

      // Textured black rubber handgrip along outer end
      const gripStart = new THREE.Vector3().lerpVectors(pElbow, pEnd, 0.48);
      const gripEnd = new THREE.Vector3().lerpVectors(pElbow, pEnd, 0.99);
      const gripDir = new THREE.Vector3().subVectors(gripEnd, gripStart).normalize();
      this.addTubeBetween(this.handlebarGroup, gripStart, gripEnd, 0.0185, 0.018, rubberMat, 10);

      // Inner grip flange & ribbed rubber rings
      const gripQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), gripDir);
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.008, 12), rubberMat);
      flange.position.copy(gripStart);
      flange.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gripDir);
      this.handlebarGroup.add(flange);

      for (let r = 1; r <= 5; r++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0184, 0.0022, 6, 12), rubberMat);
        rib.position.lerpVectors(gripStart, gripEnd, r / 6);
        rib.quaternion.copy(gripQuat);
        this.handlebarGroup.add(rib);
      }

      const barEndCap = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), darkMetal);
      barEndCap.position.copy(pEnd);
      this.handlebarGroup.add(barEndCap);

      // Switchgear pod inboard of grip
      const switchPos = new THREE.Vector3().lerpVectors(pElbow, pEnd, 0.36);
      const switchPod = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.042, 0.046), matteBezelMat);
      switchPod.position.copy(switchPos);
      switchPod.rotation.y = -side * 0.18;
      this.handlebarGroup.add(switchPod);

      if (side === -1) {
        // Left pod: turn signal & pass-beam accent switches
        const turnSwitch = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.01, 0.012), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 }));
        turnSwitch.position.set(switchPos.x + 0.006, switchPos.y - 0.004, switchPos.z + 0.024);
        this.handlebarGroup.add(turnSwitch);
      } else {
        // Right pod: red kill-switch rocker + front brake master cylinder reservoir
        const killSwitch = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.012), redMat);
        killSwitch.position.set(switchPos.x - 0.006, switchPos.y + 0.006, switchPos.z + 0.024);
        const masterCyl = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.032), matteBezelMat);
        masterCyl.position.set(switchPos.x - 0.026, switchPos.y + 0.018, switchPos.z - 0.014);
        masterCyl.rotation.y = -0.22;
        this.handlebarGroup.add(killSwitch, masterCyl);
      }

      // Front brake (right) & clutch (left) levers curving forward from perch
      const perchPos = new THREE.Vector3().lerpVectors(pElbow, pEnd, 0.29);
      const leverMid = new THREE.Vector3(perchPos.x + side * 0.055, perchPos.y - 0.006, perchPos.z - 0.034);
      const leverTip = new THREE.Vector3(perchPos.x + side * 0.132, perchPos.y - 0.01, perchPos.z - 0.004);
      this.addTubeBetween(this.handlebarGroup, perchPos, leverMid, 0.006, 0.0055, leverMetalMat, 6);
      this.addTubeBetween(this.handlebarGroup, leverMid, leverTip, 0.0055, 0.0045, leverMetalMat, 6);
      const leverBall = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 6), leverMetalMat);
      leverBall.position.copy(leverTip);
      this.handlebarGroup.add(leverBall);
    }

    // Crossbar & red/black Honda XR foam pad
    const crossL = new THREE.Vector3(-0.172, 0.046, 0.016);
    const crossR = new THREE.Vector3(0.172, 0.046, 0.016);
    this.addTubeBetween(this.handlebarGroup, crossL, crossR, 0.0065, 0.0065, chromeMat, 8);

    const padTex = this.createCrossbarPadTexture();
    const padMat = padTex
      ? new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.85, metalness: 0.04 })
      : new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.85 });
    const foamPad = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.21, 14), padMat);
    foamPad.rotation.z = Math.PI / 2;
    foamPad.position.set(0, 0.046, 0.016);
    this.handlebarGroup.add(foamPad);

    // 3. Sleek left & right rear-view mirrors (stalks + angular housings)
    const makeMirrorShape = (side: -1 | 1): THREE.Shape => {
      const s = new THREE.Shape();
      // Keep counter-clockwise winding for both sides so FrontSide culling & normals stay outward
      if (side === 1) {
        s.moveTo(-0.056, -0.022);
        s.lineTo(0.046, -0.028);
        s.lineTo(0.062, 0.004);
        s.lineTo(0.044, 0.032);
        s.lineTo(-0.046, 0.026);
        s.lineTo(-0.062, -0.002);
      } else {
        s.moveTo(0.056, -0.022);
        s.lineTo(0.062, -0.002);
        s.lineTo(0.046, 0.026);
        s.lineTo(-0.044, 0.032);
        s.lineTo(-0.062, 0.004);
        s.lineTo(-0.046, -0.028);
      }
      s.closePath();
      return s;
    };

    for (const side of [-1, 1] as const) {
      const mBase = new THREE.Vector3(side * 0.242, 0.052, 0.024);
      const mKnee = new THREE.Vector3(side * 0.305, 0.132, 0.004);
      const mHead = new THREE.Vector3(side * 0.382, 0.154, -0.014);
      this.addTubeBetween(this.handlebarGroup, mBase, mKnee, 0.0055, 0.005, rubberMat, 6);
      this.addTubeBetween(this.handlebarGroup, mKnee, mHead, 0.005, 0.0045, rubberMat, 6);

      const mirrorShape = makeMirrorShape(side);
      const mirrorGeo = new THREE.ExtrudeGeometry(mirrorShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2
      });
      mirrorGeo.center();

      const mirrorGlassGeo = new THREE.ShapeGeometry(mirrorShape);
      mirrorGlassGeo.scale(0.84, 0.82, 1);

      const mirrorHousing = new THREE.Group();
      mirrorHousing.position.set(side * 0.402, 0.156, -0.015);
      mirrorHousing.rotation.set(-0.08, -side * 0.24, side * 0.06);

      const shell = new THREE.Mesh(mirrorGeo, matteBezelMat);
      const glass = new THREE.Mesh(mirrorGlassGeo, mirrorGlassMat);
      glass.position.z = 0.0125;

      mirrorHousing.add(shell, glass);
      this.handlebarGroup.add(mirrorHousing);
    }

    // 4. Sculpted angled XR headlight cowl / visor wrapping above and in front of the dash
    const visorShape = new THREE.Shape();
    visorShape.moveTo(-0.165, 0.015);
    visorShape.quadraticCurveTo(-0.15, 0.118, -0.078, 0.142);
    visorShape.quadraticCurveTo(0, 0.162, 0.078, 0.142);
    visorShape.quadraticCurveTo(0.15, 0.118, 0.165, 0.015);
    visorShape.lineTo(0.138, 0.015);
    visorShape.quadraticCurveTo(0.122, 0.104, 0.064, 0.122);
    visorShape.quadraticCurveTo(0, 0.136, -0.064, 0.122);
    visorShape.quadraticCurveTo(-0.122, 0.104, -0.138, 0.015);
    visorShape.closePath();

    const visorGeo = new THREE.ExtrudeGeometry(visorShape, {
      depth: 0.086,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.006,
      bevelSegments: 2
    });
    const visorArch = new THREE.Mesh(visorGeo, whiteMat);
    visorArch.position.set(0, 0.012, -0.248);
    visorArch.rotation.x = -0.22;
    this.handlebarGroup.add(visorArch);

    // Red Honda XR brow accent lip arching cleanly along the top visor rim
    const visorAccentShape = new THREE.Shape();
    visorAccentShape.moveTo(-0.105, 0.126);
    visorAccentShape.quadraticCurveTo(0, 0.162, 0.105, 0.126);
    visorAccentShape.lineTo(0.094, 0.116);
    visorAccentShape.quadraticCurveTo(0, 0.146, -0.094, 0.116);
    visorAccentShape.closePath();

    const visorAccentGeo = new THREE.ExtrudeGeometry(visorAccentShape, {
      depth: 0.092,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 1
    });
    const visorAccent = new THREE.Mesh(visorAccentGeo, redMat);
    visorAccent.position.set(0, 0.016, -0.25);
    visorAccent.rotation.x = -0.22;
    this.handlebarGroup.add(visorAccent);

    // Sculpted front mask fairing shell & angled enduro side cheeks
    const frontMaskShape = new THREE.Shape();
    frontMaskShape.moveTo(-0.152, 0.065);
    frontMaskShape.lineTo(-0.072, 0.138);
    frontMaskShape.lineTo(0.072, 0.138);
    frontMaskShape.lineTo(0.152, 0.065);
    frontMaskShape.lineTo(0.128, -0.118);
    frontMaskShape.lineTo(0.056, -0.165);
    frontMaskShape.lineTo(-0.056, -0.165);
    frontMaskShape.lineTo(-0.128, -0.118);
    frontMaskShape.closePath();

    const frontMaskGeo = new THREE.ExtrudeGeometry(frontMaskShape, {
      depth: 0.064,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.01,
      bevelSegments: 2
    });
    const frontMask = new THREE.Mesh(frontMaskGeo, whiteMat);
    frontMask.position.set(0, -0.018, -0.244);
    frontMask.rotation.x = -0.16;
    frontMask.castShadow = true;
    this.handlebarGroup.add(frontMask);

    // Red sculpted side cheek accents for iconic XR livery
    for (const side of [-1, 1] as const) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.165, 0.11), redMat);
      cheek.position.set(side * 0.146, -0.02, -0.198);
      cheek.rotation.set(-0.18, side * 0.24, -side * 0.14);
      this.handlebarGroup.add(cheek);
    }

    // Recessed front headlight bezel & warm lens
    const headlightBezel = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.125, 0.028), matteBezelMat);
    headlightBezel.position.set(0, -0.052, -0.252);
    headlightBezel.rotation.x = -0.16;
    const lens = new THREE.Mesh(
      new THREE.BoxGeometry(0.182, 0.104, 0.016),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lens.position.set(0, -0.052, -0.264);
    lens.rotation.x = -0.16;
    this.handlebarGroup.add(headlightBezel, lens);

    // 5. Chamfered octagonal dark matte instrument bezel + live blue backlit digital LCD
    const dashGroup = new THREE.Group();
    dashGroup.position.set(0, 0.084, -0.122);
    dashGroup.rotation.x = -0.52;

    const bezelShape = new THREE.Shape();
    bezelShape.moveTo(-0.088, 0.062);
    bezelShape.lineTo(0.088, 0.062);
    bezelShape.lineTo(0.116, 0.036);
    bezelShape.lineTo(0.11, -0.038);
    bezelShape.lineTo(0.082, -0.062);
    bezelShape.lineTo(-0.082, -0.062);
    bezelShape.lineTo(-0.11, -0.038);
    bezelShape.lineTo(-0.116, 0.036);
    bezelShape.closePath();

    const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 2
    });
    bezelGeo.translate(0, 0, -0.026);
    const bezelMesh = new THREE.Mesh(bezelGeo, matteBezelMat);
    dashGroup.add(bezelMesh);

    // Inner matte screen frame & rubber SEL/SET buttons
    const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.204, 0.106, 0.006), rubberMat);
    screenFrame.position.set(0, 0, 0.009);
    dashGroup.add(screenFrame);

    for (const side of [-1, 1] as const) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.006, 8), rubberMat);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(side * 0.072, -0.056, 0.011);
      dashGroup.add(btn);
    }

    // Live 256x128 XR blue digital LCD canvas & texture
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 256;
    this.dashCanvas.height = 128;
    this.dashCtx = this.dashCanvas.getContext('2d');
    this.dashTexture = new THREE.CanvasTexture(this.dashCanvas);
    this.dashTexture.colorSpace = THREE.SRGBColorSpace;
    this.dashTexture.anisotropy = 4;

    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x263547,
      map: this.dashTexture,
      emissive: 0xffffff,
      emissiveMap: this.dashTexture,
      emissiveIntensity: 0.92,
      roughness: 0.18,
      metalness: 0.08
    });
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.194, 0.097), screenMat);
    screenMesh.position.set(0, 0, 0.013);
    dashGroup.add(screenMesh);

    this.handlebarGroup.add(dashGroup);

    // Initial live dashboard draw so it displays cleanly even before start
    this.drawDashboard(0, 0, 0, false, 0);

    // 6. Real headlight + volumetric cone for sunset mode (preserved intact)
    this.headlightSpot = new THREE.SpotLight(0xfef08a, 0, 26, Math.PI / 4, 0.55, 1.2);
    this.headlightSpot.position.set(0, -0.05, -0.3);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, -0.8, -10);
    this.handlebarGroup.add(spotTarget);
    this.headlightSpot.target = spotTarget;

    this.headlightBeam = new THREE.Mesh(
      new THREE.ConeGeometry(2.1, 9.5, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.headlightBeam.rotation.x = Math.PI / 2;
    this.headlightBeam.position.set(0, -0.35, -5.0);
    this.headlightBeam.visible = false;

    this.handlebarGroup.add(this.headlightSpot, this.headlightBeam);
  }

  private computeGear(speedKmh: number): string {
    if (speedKmh <= 2) return 'N';
    if (speedKmh <= 26) return '1';
    if (speedKmh <= 50) return '2';
    if (speedKmh <= 76) return '3';
    if (speedKmh <= 104) return '4';
    return '5';
  }

  private computeTargetRpm(speedKmh: number, throttle: number, turboActive: boolean, now: number): number {
    const jitter = Math.sin(now * 0.028) * 0.14;
    if (speedKmh <= 2) {
      return Math.max(1.2, 1.45 + Math.max(0, throttle) * 5.2 + jitter);
    }

    let gearMin = 0;
    let gearMax = 26;
    if (speedKmh <= 26) {
      gearMin = 0;
      gearMax = 26;
    } else if (speedKmh <= 50) {
      gearMin = 20;
      gearMax = 52;
    } else if (speedKmh <= 76) {
      gearMin = 44;
      gearMax = 78;
    } else if (speedKmh <= 104) {
      gearMin = 68;
      gearMax = 108;
    } else {
      gearMin = 92;
      gearMax = 148;
    }

    const ratio = THREE.MathUtils.clamp((speedKmh - gearMin) / Math.max(1, gearMax - gearMin), 0, 1);
    const loadBoost = Math.max(0, throttle) * 1.15 + (turboActive ? 1.5 : 0);
    return THREE.MathUtils.clamp(2.8 + ratio * 6.4 + loadBoost + jitter, 1.4, 11.2);
  }

  private drawDashboard(
    speedKmh: number,
    steerInput: number,
    throttle: number,
    turboActive: boolean,
    now: number
  ): void {
    const ctx = this.dashCtx;
    const tex = this.dashTexture;
    if (!ctx || !tex) return;

    const w = 256;
    const h = 128;

    // Matte outer frame background
    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, w, h);

    // --- Dark Top Indicator Strip (y = 0..27) ---
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, 27);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(4, 26, w - 8, 1);

    const pulse = 0.84 + 0.16 * Math.sin(now * 0.018);
    const leftTurnOn = steerInput > 0.15;
    const rightTurnOn = steerInput < -0.15;
    const neutralOn = speedKmh <= 2;
    const braking = throttle < -0.15;

    // Left green arrow indicator ◀
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(15, 13.5);
    ctx.lineTo(29, 6);
    ctx.lineTo(29, 21);
    ctx.closePath();
    if (leftTurnOn) {
      ctx.globalAlpha = pulse;
      ctx.shadowColor = '#22c55e';
      ctx.shadowBlur = 7;
      ctx.fillStyle = '#22c55e';
    } else {
      ctx.fillStyle = '#143022';
    }
    ctx.fill();
    ctx.restore();

    // Right green arrow indicator ▶
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(241, 13.5);
    ctx.lineTo(227, 6);
    ctx.lineTo(227, 21);
    ctx.closePath();
    if (rightTurnOn) {
      ctx.globalAlpha = pulse;
      ctx.shadowColor = '#22c55e';
      ctx.shadowBlur = 7;
      ctx.fillStyle = '#22c55e';
    } else {
      ctx.fillStyle = '#143022';
    }
    ctx.fill();
    ctx.restore();

    // Green N Neutral indicator
    ctx.save();
    ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (neutralOn) {
      ctx.shadowColor = '#22c55e';
      ctx.shadowBlur = 7;
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#22c55e';
    } else {
      ctx.fillStyle = '#143022';
      ctx.strokeStyle = '#143022';
    }
    ctx.lineWidth = 1.4;
    ctx.strokeRect(72, 5, 22, 17);
    ctx.fillText('N', 83, 14);
    ctx.restore();

    // High-beam blue micro-indicator (lights up in sunset mode)
    ctx.save();
    ctx.fillStyle = this.headlightOn ? '#38bdf8' : '#132438';
    if (this.headlightOn) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 6;
    }
    ctx.beginPath();
    ctx.arc(128, 13.5, 4.5, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.fill();
    ctx.strokeStyle = this.headlightOn ? '#38bdf8' : '#132438';
    ctx.lineWidth = 1.4;
    for (const dy of [-3, 0, 3]) {
      ctx.beginPath();
      ctx.moveTo(120, 13.5 + dy);
      ctx.lineTo(125, 13.5 + dy);
      ctx.stroke();
    }
    ctx.restore();

    // Amber ABS badge
    ctx.save();
    const absBright = braking || speedKmh <= 5;
    ctx.fillStyle = absBright ? '#f59e0b' : '#b45309';
    ctx.strokeStyle = absBright ? '#fbbf24' : '#d97706';
    if (absBright) {
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 6;
    }
    ctx.lineWidth = 1.3;
    ctx.strokeRect(156, 5.5, 36, 16);
    ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = absBright ? '#fbbf24' : '#f59e0b';
    ctx.fillText('ABS', 174, 14);
    ctx.restore();

    // --- Blue Glowing Backlit LCD Panel (y = 30..123) ---
    const lcdX = 5;
    const lcdY = 30;
    const lcdW = w - 10;
    const lcdH = h - 35;

    const grad = ctx.createRadialGradient(132, 74, 14, 128, 76, 140);
    grad.addColorStop(0, '#2a8bff');
    grad.addColorStop(0.55, '#2078ee');
    grad.addColorStop(1, '#1658be');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(lcdX, lcdY, lcdW, lcdH, 6);
    ctx.fill();

    // Subtle LCD glass sheen & inset border
    const sheen = ctx.createLinearGradient(lcdX, lcdY, lcdX, lcdY + 26);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.roundRect(lcdX + 1, lcdY + 1, lcdW - 2, 24, 5);
    ctx.fill();

    ctx.strokeStyle = '#071428';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(lcdX, lcdY, lcdW, lcdH, 6);
    ctx.stroke();

    const ink = '#071428';
    const ghost = 'rgba(7, 20, 40, 0.17)';

    // --- Curved / Stepped RPM Bar along Left & Top Edge (0..11) ---
    const totalSegs = 22;
    const litSegs = Math.round(THREE.MathUtils.clamp((this.dashRpm / 11) * totalSegs, 1, totalSegs));

    // Redline accent band over segments 16..21 (9, 10, 11)
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(178, 32.5, 67, 3);

    for (let i = 0; i < totalSegs; i++) {
      const isLit = i < litSegs;
      const isRedline = i >= 16;

      ctx.save();
      if (i < 5) {
        // Rising curved left leg of tachometer
        const sy = 104 - i * 12;
        const sx = 10 + i * 2.2;
        ctx.fillStyle = isLit ? ink : ghost;
        ctx.fillRect(sx, sy, 8.5, 8.5);
      } else if (i === 5) {
        // Corner transition block
        ctx.fillStyle = isLit ? ink : ghost;
        ctx.fillRect(22, 41, 10, 8.5);
      } else {
        // Horizontal stepped top tachometer bar across top
        const idx = i - 6; // 0..15
        const sx = 35 + idx * 13.2;
        const barH = isRedline ? 11 : 9.5;
        const sy = isRedline ? 36.5 : 38;
        ctx.fillStyle = isLit ? (isRedline ? '#991b1b' : ink) : isRedline ? 'rgba(185, 28, 28, 0.28)' : ghost;
        ctx.fillRect(sx, sy, 10.5, barH);
      }
      ctx.restore();
    }

    // RPM scale labels under the top bar (2 4 6 8 in ink, 9 10 11 in redline)
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = ink;
    ctx.fillText('2', 24, 51);
    ctx.fillText('4', 65, 50);
    ctx.fillText('6', 105, 50);
    ctx.fillText('8', 146, 50);

    ctx.fillStyle = '#b91c1c';
    ctx.fillText('9', 184, 50);
    ctx.fillText('10', 210, 50);
    ctx.fillText('11', 236, 50);

    // --- Fuel Level Bars on the Left ---
    ctx.fillStyle = ink;
    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('F', 32, 62);
    ctx.fillText('E', 32, 112);

    const fuelBars = this.tripKm > 3.5 ? 4 : 5;
    for (let b = 0; b < 5; b++) {
      const barY = 72 + b * 7.5;
      const barLit = 5 - b <= fuelBars;
      ctx.fillStyle = barLit ? ink : ghost;
      ctx.fillRect(25, barY, 15, 5.2);
    }
    // Tiny fuel pump glyph beside E
    ctx.fillStyle = ink;
    ctx.fillRect(43, 101, 6, 8);
    ctx.fillRect(49, 103, 2, 5);

    // --- Live GEAR Box ---
    ctx.fillStyle = ink;
    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GEAR', 72, 62);

    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(57, 72, 30, 39);

    const gear = this.computeGear(speedKmh);
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.fillText(gear, 72, 93);

    // --- Large Crisp Digital Speedometer ---
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.font = 'bold 44px monospace';
    ctx.fillStyle = 'rgba(7, 20, 40, 0.09)';
    ctx.fillText('888', 184, 106);

    ctx.fillStyle = ink;
    ctx.fillText(String(Math.min(999, Math.max(0, Math.round(speedKmh)))), 184, 106);

    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('km/h', 184, 118);

    // --- Right TRIP Odometer & Turbo Status ---
    ctx.fillStyle = 'rgba(7, 20, 40, 0.25)';
    ctx.fillRect(191, 63, 1.2, 54);

    if (turboActive) {
      ctx.fillStyle = ink;
      ctx.fillRect(196, 63, 48, 13);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TURBO', 220, 70);
    } else {
      ctx.fillStyle = ink;
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('XR 300', 244, 72);
    }

    ctx.fillStyle = ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.fillText('TRIP', 244, 88);

    ctx.font = 'bold 13px monospace';
    ctx.fillText(this.tripKm.toFixed(1).padStart(5, '0'), 244, 104);

    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.fillText('km', 244, 116);

    tex.needsUpdate = true;
  }

  setBlobShadowVisible(visible: boolean): void {
    this.blobShadowMesh.visible = visible;
  }

  setAllowSpotLight(allow: boolean): void {
    this.allowSpotLight = allow;
    this.headlightSpot.intensity = this.headlightOn && this.allowSpotLight ? 28 : 0;
  }

  setHeadlightEnabled(enabled: boolean): void {
    this.headlightOn = enabled;
    this.headlightSpot.intensity = enabled && this.allowSpotLight ? 28 : 0;
    this.headlightBeam.visible = enabled;
    this.drawDashboard(
      this.state.bike.speedKmh,
      this.lastSteerInput,
      this.lastThrottle,
      this.state.bike.turboActive,
      performance.now()
    );
  }

  setFirstPersonMode(enabled: boolean): void {
    this.firstPerson = enabled;
    this.syncRiderVisibility();
  }

  private syncRiderVisibility(): void {
    this.riderGroup.visible = !this.firstPerson || this.state.ragdoll.ejected;
  }

  ejectRagdoll(impactVel: THREE.Vector3): void {
    if (this.state.ragdoll.ejected) return;
    this.state.ragdoll.ejected = true;
    this.state.ragdoll.timer = PHYSICS_CONFIG.ragdollDuration;
    this.syncRiderVisibility();

    const worldPos = new THREE.Vector3();
    this.riderGroup.getWorldPosition(worldPos);
    this.scene.attach(this.riderGroup);
    this.riderGroup.position.copy(worldPos);

    this.state.ragdoll.pos.copy(worldPos);
    this.state.ragdoll.vel.set(
      impactVel.x * 0.75 + (Math.random() - 0.5) * 6,
      9.5 + Math.random() * 4,
      impactVel.z * 0.75 + (Math.random() - 0.5) * 6
    );
    this.state.ragdoll.rotVel.set(
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14
    );

    this.audio.playTone(130, 'sawtooth', 0.28, 0.16);
    this.events.emit('toast:show', { message: COPY.toasts.crash, accent: 'rose' });
  }

  reattachRagdoll(grantShield = true): void {
    this.state.ragdoll.ejected = false;
    this.state.ragdoll.timer = 0;
    this.bodyGroup.add(this.riderGroup);
    this.riderGroup.position.set(0, 1.15, 0.25);
    this.riderGroup.rotation.set(0, 0, 0);
    this.riderTorso.rotation.set(0, 0, 0);
    this.syncRiderVisibility();

    if (grantShield) {
      const safe = this.findNearestSafeSpot(this.state.bike.pos.x, this.state.bike.pos.z);
      if (safe.moved) {
        this.state.bike.pos.set(safe.x, this.terrain.getHeight(safe.x, safe.z) + 0.2, safe.z);
        this.state.bike.vel.set(0, 0, 0);
        this.state.bike.vy = 0;
      }
      this.state.bike.shieldTimer = PHYSICS_CONFIG.respawnShieldDuration;
    }
  }

  private findNearestSafeSpot(originX: number, originZ: number): { x: number; z: number; moved: boolean } {
    const bounds = WORLD_CONFIG.playableBounds;
    if (this.collisions.isSpotClear(originX, originZ, 2.1, bounds)) {
      return { x: originX, z: originZ, moved: false };
    }
    for (let radius = 3.5; radius <= 26; radius += 2.5) {
      for (let step = 0; step < 16; step++) {
        const ang = (step / 16) * Math.PI * 2;
        const cx = originX + Math.cos(ang) * radius;
        const cz = originZ + Math.sin(ang) * radius;
        if (this.collisions.isSpotClear(cx, cz, 2.1, bounds)) {
          return { x: cx, z: cz, moved: true };
        }
      }
    }
    return { x: WORLD_CONFIG.spawn.x, z: WORLD_CONFIG.spawn.z, moved: true };
  }

  resetPosition(): void {
    const sx = WORLD_CONFIG.spawn.x;
    const sz = WORLD_CONFIG.spawn.z;
    this.state.bike.pos.set(sx, this.terrain.getHeight(sx, sz) + 0.3, sz);
    this.state.bike.vel.set(0, 0, 0);
    this.state.bike.vy = 0;
    this.state.bike.heading = WORLD_CONFIG.spawn.heading;
    this.reattachRagdoll(true);
    this.events.emit('toast:show', { message: COPY.toasts.resetBike, accent: 'cyan' });
  }

  updateVisuals(
    dt: number,
    now: number,
    steerInput: number,
    throttle: number,
    forwardSpeed: number,
    terrainSlope: { pitch: number; roll: number },
    rampSlope: number
  ): void {
    const b = this.state.bike;

    // Shield blink & ring
    if (b.shieldTimer > 0) {
      this.bodyGroup.visible = this.firstPerson ? true : Math.sin(now * 0.03) > -0.35;
      this.shieldRingMesh.visible = true;
      this.shieldRingMesh.scale.setScalar(1 + Math.sin(now * 0.015) * 0.08);
    } else {
      this.bodyGroup.visible = true;
      this.shieldRingMesh.visible = false;
    }

    this.syncRiderVisibility();

    // Ragdoll physics
    if (this.state.ragdoll.ejected) {
      const r = this.state.ragdoll;
      r.timer -= dt;
      r.vel.y -= PHYSICS_CONFIG.gravity * dt;
      r.pos.addScaledVector(r.vel, dt);
      this.riderGroup.rotation.x += r.rotVel.x * dt;
      this.riderGroup.rotation.y += r.rotVel.y * dt;
      this.riderGroup.rotation.z += r.rotVel.z * dt;

      const ragFloor = this.terrain.getHeight(r.pos.x, r.pos.z) + 0.35;
      if (r.pos.y <= ragFloor) {
        r.pos.y = ragFloor;
        r.vel.y *= -0.45;
        r.vel.x *= 0.72;
        r.vel.z *= 0.72;
        r.rotVel.multiplyScalar(0.6);
      }
      this.riderGroup.position.copy(r.pos);
      if (r.timer <= 0) {
        this.reattachRagdoll(true);
      }
    }

    this.group.position.copy(b.pos);
    this.group.rotation.y = b.heading;

    const groundRoll = b.grounded && !b.onRamp ? terrainSlope.roll : 0;
    const targetTilt = groundRoll + steerInput * Math.min(1, Math.abs(forwardSpeed) / 14) * 0.35;
    b.tilt += (targetTilt - b.tilt) * Math.min(1, 12 * dt);
    this.bodyGroup.rotation.z = b.tilt;
    this.handlebarGroup.rotation.y = steerInput * 0.38;

    let targetPitch = 0;
    if (!b.grounded) {
      targetPitch = b.vy * 0.026;
    } else if (b.onRamp) {
      targetPitch = rampSlope;
    } else {
      // Slight wheelie pitch when using turbo!
      const wheelie = b.turboActive && throttle > 0 && forwardSpeed > 8 ? 0.14 : 0;
      targetPitch = terrainSlope.pitch + throttle * 0.065 + wheelie;
    }
    b.pitch += (targetPitch - b.pitch) * Math.min(1, 14 * dt);
    this.bodyGroup.rotation.x = b.pitch;

    b.wheelRot -= forwardSpeed * dt * 1.9;
    this.frontWheel.rotation.x = b.wheelRot;
    this.rearWheel.rotation.x = b.wheelRot;

    // Turbo flame visual
    if (b.turboActive && throttle > 0.2 && !this.state.ragdoll.ejected) {
      this.turboFlame.visible = true;
      this.turboFlame.scale.setScalar(0.8 + Math.sin(now * 0.05) * 0.28);
    } else {
      this.turboFlame.visible = false;
    }

    if (!this.state.ragdoll.ejected) {
      const targetTorsoPitch = -throttle * 0.16 + (b.grounded ? 0 : -0.18);
      this.state.ragdoll.torsoPitch += (targetTorsoPitch - this.state.ragdoll.torsoPitch) * Math.min(1, 10 * dt);
      this.riderTorso.rotation.x = this.state.ragdoll.torsoPitch;
    }

    // Live XR digital LCD dashboard telemetry (~11-12 Hz update cadence for smooth mobile FPS)
    this.lastSteerInput = steerInput;
    this.lastThrottle = throttle;
    if (this.state.elapsedTime < 0.05 && this.tripKm > 0.1) {
      this.tripKm = 0;
    }
    this.tripKm = Math.min(999.9, this.tripKm + (b.speedKmh / 3600) * dt);

    const targetRpm = this.computeTargetRpm(b.speedKmh, throttle, b.turboActive, now);
    this.dashRpm += (targetRpm - this.dashRpm) * Math.min(1, 12 * dt);

    if (now - this.lastDashUpdate >= 85) {
      this.lastDashUpdate = now;
      this.drawDashboard(b.speedKmh, steerInput, throttle, b.turboActive, now);
    }
  }
}
