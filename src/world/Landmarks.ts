import * as THREE from 'three';
import { COPY } from '../config/copy';
import { WORLD_CONFIG } from '../config/world.config';
import type { CollisionWorld } from '../physics/CollisionTypes';
import type { Terrain } from './Terrain';
import type { TextureFactory } from './TextureFactory';

export class Landmarks {
  private summitFlags: THREE.Mesh[] = [];

  constructor(
    private scene: THREE.Scene,
    private terrain: Terrain,
    private collisions: CollisionWorld,
    private textures: TextureFactory
  ) {}

  build(): void {
    // Facu's signature roadside signs along main trails (zero spoilers!)
    this.createSignatureSign(COPY.worldSignText, -27, 94, Math.PI / 6, '#ef4444', 1.08);
    this.createSignatureSign(COPY.worldSignRutear, -80, -74, Math.PI / 4, '#f59e0b', 1.06);
    this.createSignatureSign(COPY.worldSignApp, 60, 63, -Math.PI * 0.75, '#06b6d4', 1.06);

    // Jump ramps
    for (const r of WORLD_CONFIG.ramps) {
      this.createRamp(r.x, r.z, r.angle, r.w, r.l, r.h);
    }

    // Mountain summit Miradores
    this.buildMiradores();

    // Service station + 2 parked friend bikes
    this.buildServiceStation(WORLD_CONFIG.ypfStation.x, WORLD_CONFIG.ypfStation.z);

    // West desert sculpted rock formations
    this.buildDesertFormations();

    // Oasis vineyard trellises
    this.buildVineyard();
  }

  update(now: number, zondaIntensity: number): void {
    const speed = 0.008 + zondaIntensity * 0.018;
    const amp = 0.16 + zondaIntensity * 0.3;
    for (let i = 0; i < this.summitFlags.length; i++) {
      this.summitFlags[i].rotation.y = Math.sin(now * speed + i * 2.1) * amp;
    }
  }

  private buildMiradores(): void {
    const woodMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
    this.textures.applyToMaterial(woodMat, 'wood', 3, 2, 0.55);
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.75 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8d6e63, roughness: 0.92, flatShading: true });
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.25,
      roughness: 0.5,
      side: THREE.DoubleSide
    });

    for (const m of WORLD_CONFIG.climbableMountains) {
      if (!m.hasMirador) continue;
      const baseH = this.terrain.getHeight(m.x, m.z);
      const group = new THREE.Group();
      // Offset the wooden deck slightly toward the overlook edge so the approach side stays wide open
      const dirX = Math.cos(m.viewAngle);
      const dirZ = Math.sin(m.viewAngle);
      const deckX = m.x + dirX * (m.summitRadius * 0.48);
      const deckZ = m.z + dirZ * (m.summitRadius * 0.48);

      group.position.set(deckX, baseH, deckZ);
      group.rotation.y = Math.atan2(dirX, dirZ);

      // Wooden panoramic deck
      const deckW = 7.4;
      const deckD = 4.6;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.28, deckD), woodMat);
      deck.position.y = 0.14;
      deck.castShadow = true;
      deck.receiveShadow = true;
      group.add(deck);

      // Front overlook safety railing (only along the cliff edge +Z, open on the climb side -Z)
      const railBar = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.14, 0.14), darkWood);
      railBar.position.set(0, 1.05, deckD / 2 - 0.15);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.1, 0.1), darkWood);
      midRail.position.set(0, 0.58, deckD / 2 - 0.15);
      group.add(railBar, midRail);

      for (const px of [-deckW / 2 + 0.2, -1.2, 1.2, deckW / 2 - 0.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.18), darkWood);
        post.position.set(px, 0.58, deckD / 2 - 0.15);
        post.castShadow = true;
        group.add(post);
      }

      // Panoramic binocular stand
      const bStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.3, 8), metalMat);
      bStand.position.set(0, 0.72, deckD / 2 - 0.75);
      const bHead = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.52), metalMat);
      bHead.position.set(0, 1.42, deckD / 2 - 0.72);
      group.add(bStand, bHead);

      // Wooden bench on the left side
      const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.65), darkWood);
      benchSeat.position.set(-2.2, 0.58, 0.4);
      benchSeat.castShadow = true;
      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 0.55), darkWood);
      leg1.position.set(-2.95, 0.32, 0.4);
      const leg2 = leg1.clone();
      leg2.position.x = -1.45;
      group.add(benchSeat, leg1, leg2);

      // Fluttering summit flag pole on the right corner
      const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.4, 8), metalMat);
      flagPole.position.set(deckW / 2 - 0.35, 2.2, deckD / 2 - 0.35);
      flagPole.castShadow = true;
      const flagShape = new THREE.PlaneGeometry(1.6, 0.75);
      flagShape.translate(0.8, 0, 0);
      const flag = new THREE.Mesh(flagShape, flagMat);
      flag.position.set(deckW / 2 - 0.35, 3.95, deckD / 2 - 0.35);
      group.add(flagPole, flag);
      this.summitFlags.push(flag);

      // Minimalist altitude badge (+18m / +20m / +16m)
      const altC = document.createElement('canvas');
      altC.width = 256;
      altC.height = 128;
      const ctx = altC.getContext('2d')!;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 240, 112);
      ctx.fillStyle = '#fef3c7';
      ctx.font = '900 54px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${Math.round(m.height)}m`, 128, 66);
      const altTex = new THREE.CanvasTexture(altC);
      altTex.colorSpace = THREE.SRGBColorSpace;

      const altPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.5, 6), darkWood);
      altPost.position.set(2.4, 0.75, 0.2);
      const altBoard = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.7, 0.1),
        new THREE.MeshStandardMaterial({ map: altTex, roughness: 0.4 })
      );
      altBoard.position.set(2.4, 1.55, 0.2);
      group.add(altPost, altBoard);

      // Stacked stone apacheta cairn beside the deck
      const cairnX = -deckW / 2 - 1.4;
      const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), stoneMat);
      r1.scale.set(1.2, 0.65, 1.1);
      r1.position.set(cairnX, 0.4, 0.8);
      r1.castShadow = true;
      const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), stoneMat);
      r2.scale.set(1.15, 0.65, 1.05);
      r2.position.set(cairnX, 0.95, 0.8);
      r2.castShadow = true;
      const r3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), stoneMat);
      r3.position.set(cairnX, 1.42, 0.8);
      group.add(r1, r2, r3);

      this.scene.add(group);
    }
  }

  private addStaticBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.collisions.addStaticBox({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      topY: y + h / 2
    });
    return mesh;
  }

  private createSignatureSign(
    text: string,
    x: number,
    z: number,
    rotY: number,
    accentHex: string,
    scale = 1.0
  ): void {
    const baseH = this.terrain.getHeight(x, z);
    const signW = Math.min(14.2, (4.8 + text.length * 0.46) * scale);
    const signH = Math.max(2.15 * scale, signW / 5.4);
    const signD = 0.55 * scale;
    const postH = 1.4 * scale;

    const group = new THREE.Group();
    group.position.set(x, baseH, z);
    group.rotation.y = rotY;

    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.5 });
    const postOffset = signW * 0.34;
    const postLen = postH + 0.9;
    const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, postLen, 8), postMat);
    postL.position.set(-postOffset, postH / 2 - 0.15, 0);
    postL.castShadow = true;
    const postR = postL.clone();
    postR.position.x = postOffset;
    group.add(postL, postR);

    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.lineWidth = 18;
    ctx.strokeStyle = accentHex;
    ctx.strokeRect(12, 12, 1000, 232);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Dynamically fit font size inside the neon frame with generous horizontal padding
    const maxTextWidth = 860;
    let fontSize = 84;
    ctx.font = `900 ${fontSize}px Orbitron, sans-serif`;
    const initialWidth = ctx.measureText(text).width;
    if (initialWidth > maxTextWidth) {
      fontSize = Math.max(36, Math.floor((fontSize * maxTextWidth) / initialWidth));
      ctx.font = `900 ${fontSize}px Orbitron, sans-serif`;
    }
    while (fontSize > 32 && ctx.measureText(text).width > maxTextWidth) {
      fontSize -= 2;
      ctx.font = `900 ${fontSize}px Orbitron, sans-serif`;
    }
    ctx.fillText(text, 512, 134, maxTextWidth);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const frameMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.4, metalness: 0.3 });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(signW, signH, signD),
      [frameMat, frameMat, frameMat, frameMat, faceMat, faceMat]
    );
    board.position.y = postH + signH / 2;
    board.castShadow = true;
    board.receiveShadow = true;
    group.add(board);

    this.scene.add(group);
    this.collisions.addDynamicOBB({
      x,
      z,
      heading: rotY,
      halfW: signW * 0.52,
      halfD: Math.max(0.55, signD * 0.8),
      topY: baseH + postH + signH + 0.2,
      tag: 'sign'
    });
  }

  private createRamp(
    x: number,
    z: number,
    dirAngle: number,
    width: number,
    length: number,
    height: number
  ): void {
    const baseH = this.terrain.getHeight(x, z);
    const shape = new THREE.Shape();
    shape.moveTo(-length / 2, 0);
    shape.lineTo(length / 2, 0);
    shape.lineTo(length / 2, height);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { steps: 1, depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    geo.rotateY(Math.PI / 2);

    const mat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.48, metalness: 0.25 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, baseH, z);
    mesh.rotation.y = dirAngle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    const slopeAngle = Math.atan2(height, length);
    const slopeLen = Math.hypot(length, height);

    const centerStripe = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.22, 0.06, slopeLen),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    centerStripe.position.set(0, height / 2 + 0.03, 0);
    centerStripe.rotation.x = slopeAngle;
    mesh.add(centerStripe);

    const cyanMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const edgeL = new THREE.Mesh(new THREE.BoxGeometry(width * 0.09, 0.065, slopeLen), cyanMat);
    edgeL.position.set(-width * 0.42, height / 2 + 0.03, 0);
    edgeL.rotation.x = slopeAngle;
    const edgeR = edgeL.clone();
    edgeR.position.x = width * 0.42;
    mesh.add(edgeL, edgeR);

    this.collisions.addRamp({
      x,
      z,
      baseH,
      dirAngle,
      width,
      length,
      height,
      slopeAngle,
      cos: Math.cos(-dirAngle),
      sin: Math.sin(-dirAngle)
    });
  }

  private buildDesertFormations(): void {
    const rustMat = new THREE.MeshStandardMaterial({ color: 0xdf9766, roughness: 0.9 });
    const ochreMat = new THREE.MeshStandardMaterial({ color: 0xc97b4c, roughness: 0.92 });
    this.textures.applyToMaterial(rustMat, 'mountain', 1, 1, 0.75);
    this.textures.applyToMaterial(ochreMat, 'mountain', 1, 1, 0.75);

    // Mushroom Rock
    const mr = WORLD_CONFIG.landmarks.mushroomRock;
    const mrH = this.terrain.getHeight(mr.x, mr.z);
    this.addStaticBox(mr.x, mrH + 1.8, mr.z, 2.5, 3.6, 2.5, ochreMat);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 2.4, 2.0, 12), rustMat);
    cap.position.set(mr.x, mrH + 4.4, mr.z);
    cap.castShadow = true;
    this.scene.add(cap);

    // Layered sandstone mesa
    const rm = WORLD_CONFIG.landmarks.redMesa;
    const rmH = this.terrain.getHeight(rm.x, rm.z);
    this.addStaticBox(rm.x, rmH + 2.1, rm.z, 5.2, 4.2, 16, ochreMat);
    this.addStaticBox(rm.x, rmH + 5.0, rm.z + 2.5, 2.8, 2.1, 4.5, rustMat);

    // Natural rock arch straddling the West Avenue!
    const arch = WORLD_CONFIG.landmarks.rockArch;
    const archH = this.terrain.getHeight(arch.x, arch.z);
    this.addStaticBox(arch.x, archH + 3.2, arch.z - 6.6, 3.4, 6.4, 2.6, ochreMat);
    this.addStaticBox(arch.x, archH + 3.2, arch.z + 6.6, 3.4, 6.4, 2.6, ochreMat);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.2, 15.8), rustMat);
    bridge.position.set(arch.x, archH + 7.1, arch.z);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    this.scene.add(bridge);
  }

  private buildVineyard(): void {
    const v = WORLD_CONFIG.vineyard;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.8, flatShading: true });
    const grapeMat = new THREE.MeshStandardMaterial({ color: 0x581c87, roughness: 0.45 });

    const group = new THREE.Group();
    const spacingX = 4.6;
    const spacingZ = 3.2;

    for (let r = 0; r < v.rows; r++) {
      const rx = v.x + (r - v.rows / 2) * spacingX;
      const startZ = v.z - (v.cols * spacingZ) / 2;
      const endZ = v.z + (v.cols * spacingZ) / 2;
      const lenZ = endZ - startZ;

      const foliage = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.3, lenZ), leafMat);
      foliage.position.set(rx, this.terrain.getHeight(rx, v.z) + 1.25, v.z);
      foliage.castShadow = true;
      foliage.receiveShadow = true;
      group.add(foliage);

      for (let c = 0; c <= v.cols; c++) {
        const pz = startZ + c * spacingZ;
        const py = this.terrain.getHeight(rx, pz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 6), postMat);
        post.position.set(rx, py + 1.0, pz);
        group.add(post);

        if (c < v.cols && (r + c) % 2 === 0) {
          const grape = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), grapeMat);
          grape.position.set(rx + 0.5, py + 1.15, pz + spacingZ * 0.5);
          group.add(grape);
        }
      }

      this.collisions.addStaticBox({
        minX: rx - 0.6,
        maxX: rx + 0.6,
        minZ: startZ - 0.2,
        maxZ: endZ + 0.2,
        topY: this.terrain.getHeight(rx, v.z) + 2.1
      });
    }

    this.scene.add(group);
  }

  private buildServiceStation(x: number, z: number): void {
    const baseH = this.terrain.getHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, baseH, z);

    const ypfBlue = new THREE.MeshStandardMaterial({ color: 0x0055a5, roughness: 0.42, metalness: 0.2 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.82 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });
    const shopGlass = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.15, metalness: 0.75 });

    const pad = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.16, 15.0), concreteMat);
    pad.position.y = 0.08;
    pad.receiveShadow = true;
    group.add(pad);

    const shopW = 9.0,
      shopH = 3.6,
      shopD = 4.2,
      shopZ = -4.2;
    const shopBody = new THREE.Mesh(new THREE.BoxGeometry(shopW, shopH, shopD), whiteMat);
    shopBody.position.set(0, shopH / 2 + 0.14, shopZ);
    shopBody.castShadow = true;
    shopBody.receiveShadow = true;
    group.add(shopBody);

    const shopBand = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.12, 0.65, shopD + 0.12), ypfBlue);
    shopBand.position.set(0, shopH - 0.25, shopZ);
    group.add(shopBand);

    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.1, 0.1), shopGlass);
    frontGlass.position.set(0, 1.35, shopZ + shopD / 2 + 0.04);
    group.add(frontGlass);

    const makeTextBanner = (label: string, fontSize: number): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 160;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0055a5';
      ctx.fillRect(0, 0, 512, 160);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${fontSize}px Orbitron, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 256, 86);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const fullSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.95, 0.35),
      new THREE.MeshStandardMaterial({ map: makeTextBanner('FULL', 96), roughness: 0.35 })
    );
    fullSign.position.set(0, shopH + 0.62, shopZ + 1.2);
    group.add(fullSign);

    this.collisions.addStaticBox({
      minX: x - shopW / 2,
      maxX: x + shopW / 2,
      minZ: z + shopZ - shopD / 2,
      maxZ: z + shopZ + shopD / 2,
      topY: baseH + shopH + 0.2
    });

    const canopyW = 13.0,
      canopyD = 6.2,
      canopyY = 4.6;
    const canopyMain = new THREE.Mesh(new THREE.BoxGeometry(canopyW, 0.85, canopyD), ypfBlue);
    canopyMain.position.set(0, canopyY, 1.8);
    canopyMain.castShadow = true;
    group.add(canopyMain);

    const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(canopyW + 0.18, 0.25, canopyD + 0.18), whiteMat);
    canopyTrim.position.set(0, canopyY - 0.35, 1.8);
    group.add(canopyTrim);

    const ypfBanner = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.78, 0.12),
      new THREE.MeshStandardMaterial({ map: makeTextBanner('YPF', 108), roughness: 0.3 })
    );
    ypfBanner.position.set(0, canopyY + 0.05, 1.8 + canopyD / 2 + 0.04);
    group.add(ypfBanner);

    const pillars: ReadonlyArray<[number, number]> = [
      [-4.2, 0.4],
      [4.2, 0.4],
      [-4.2, 3.2],
      [4.2, 3.2]
    ];
    for (const [px, pz] of pillars) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, canopyY, 0.42), whiteMat);
      col.position.set(px, canopyY / 2, pz);
      col.castShadow = true;
      group.add(col);
    }

    for (const sx of [-2.4, 2.4]) {
      const island = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 2.2), concreteMat);
      island.position.set(sx, 0.22, 1.8);

      const pumpBase = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 0.65), ypfBlue);
      pumpBase.position.set(sx, 1.15, 1.8);
      pumpBase.castShadow = true;

      const pumpTop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.35, 0.72), whiteMat);
      pumpTop.position.set(sx, 2.15, 1.8);

      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.35, 0.68),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      screen.position.set(sx, 1.62, 1.8);

      const hoseL = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 6, 12, Math.PI), darkSteel);
      hoseL.position.set(sx - 0.45, 1.1, 1.8);
      hoseL.rotation.z = Math.PI / 2;
      const hoseR = hoseL.clone();
      hoseR.position.x = sx + 0.45;
      hoseR.rotation.z = -Math.PI / 2;

      group.add(island, pumpBase, pumpTop, screen, hoseL, hoseR);

      this.collisions.addStaticBox({
        minX: x + sx - 0.75,
        maxX: x + sx + 0.75,
        minZ: z + 1.8 - 1.15,
        maxZ: z + 1.8 + 1.15,
        topY: baseH + 2.4
      });
    }

    this.scene.add(group);
    this.createParkedFriendBike(x + 5.7, z + 2.2, 0.32, 'black_windshield');
    this.createParkedFriendBike(x + 7.4, z + 2.0, 0.26, 'red_enduro');
  }

  private createParkedFriendBike(
    x: number,
    z: number,
    heading: number,
    style: 'black_windshield' | 'red_enduro'
  ): void {
    const baseH = this.terrain.getHeight(x, z) + 0.15;
    const group = new THREE.Group();
    group.position.set(x, baseH, z);
    group.rotation.y = heading;

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = 0.11;
    group.add(tiltGroup);

    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.85 });

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.58, 6), darkMetal);
    stand.position.set(-0.24, 0.28, 0.15);
    stand.rotation.z = 0.42;
    tiltGroup.add(stand);

    const makeWheel = (radius = 0.45, tube = 0.14): THREE.Group => {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 20), tireMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, tube * 1.1, 12), darkMetal);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);
      return wg;
    };

    if (style === 'black_windshield') {
      const glossBlack = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.25, metalness: 0.45 });
      const matteBlack = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6 });
      const tintedScreen = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.1,
        metalness: 0.75,
        transparent: true,
        opacity: 0.55
      });

      const fWheel = makeWheel(0.43, 0.15);
      fWheel.position.set(0, 0.43, -1.02);
      const rWheel = makeWheel(0.43, 0.17);
      rWheel.position.set(0, 0.43, 0.98);
      tiltGroup.add(fWheel, rWheel);

      const engine = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.85), darkMetal);
      engine.position.set(0, 0.68, 0.04);
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.05, 8), chromeMat);
      exhaust.rotation.x = Math.PI / 2 + 0.12;
      exhaust.position.set(0.28, 0.56, 0.55);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.78), glossBlack);
      tank.position.set(0, 1.12, -0.24);
      tank.rotation.x = -0.15;
      const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.45), glossBlack);
      fairing.position.set(0, 1.18, -0.74);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.05), tintedScreen);
      windshield.position.set(0, 1.58, -0.78);
      windshield.rotation.x = -0.34;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.92), matteBlack);
      seat.position.set(0, 1.02, 0.46);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.86, 8), darkMetal);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.3, -0.62);
      tiltGroup.add(engine, exhaust, tank, fairing, windshield, seat, bar);
    } else {
      const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.2 });
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
      const goldFork = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.8 });

      const fWheel = makeWheel(0.46, 0.14);
      fWheel.position.set(0, 0.46, -1.05);
      const rWheel = makeWheel(0.46, 0.14);
      rWheel.position.set(0, 0.46, 1.0);
      tiltGroup.add(fWheel, rWheel);

      const engine = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.85), darkMetal);
      engine.position.set(0, 0.72, 0.05);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.75), redMat);
      tank.position.set(0, 1.15, -0.25);
      tank.rotation.x = -0.2;
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.65), whiteMat);
      fender.position.set(0, 1.16, -0.95);
      fender.rotation.x = 0.25;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.95), darkMetal);
      seat.position.set(0, 1.06, 0.48);
      const forkL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 8), goldFork);
      forkL.position.set(-0.16, 0.92, -0.82);
      forkL.rotation.x = -0.35;
      const forkR = forkL.clone();
      forkR.position.x = 0.16;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.88, 8), darkMetal);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.32, -0.62);
      tiltGroup.add(engine, tank, fender, seat, forkL, forkR, bar);
    }

    this.scene.add(group);
    this.collisions.addDynamicOBB({
      x,
      z,
      heading,
      halfW: 0.62,
      halfD: 1.35,
      topY: baseH + 1.65,
      tag: 'bike'
    });
  }
}
