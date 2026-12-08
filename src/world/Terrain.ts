import * as THREE from 'three';
import { WORLD_CONFIG, type ZoneRect } from '../config/world.config';
import type { QualityProfile } from '../core/Engine';
import type { CollisionWorld } from '../physics/CollisionTypes';
import type { RoadNetwork } from './RoadNetwork';
import type { TextureFactory } from './TextureFactory';

/** Fast deterministic 2D value noise for organic biome borders & topography */
function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number): number {
  return (
    valueNoise2D(x, z) * 0.55 +
    valueNoise2D(x * 2.13 + 11.7, z * 2.13 - 5.3) * 0.3 +
    valueNoise2D(x * 4.41 - 7.1, z * 4.41 + 19.4) * 0.15
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class Terrain {
  readonly pierBounds: ZoneRect;

  private waterMesh: THREE.Mesh | null = null;
  private waterTexMap: THREE.Texture | null = null;
  private waterTexNor: THREE.Texture | null = null;
  private boatGroup: THREE.Group | null = null;

  constructor(
    private scene: THREE.Scene,
    private textures: TextureFactory,
    private collisions: CollisionWorld,
    private quality: QualityProfile
  ) {
    const p = WORLD_CONFIG.water.pier;
    this.pierBounds = {
      minX: p.x - 1.5,
      maxX: p.x + p.length,
      minZ: p.z - p.width / 2,
      maxZ: p.z + p.width / 2
    };
  }

  /**
   * Computes smooth flatten mask (0 = flat building/water zone, 1 = full natural elevation)
   * so the shoreline, YPF station, vineyard, and T-Rex strip stay clean and level.
   */
  private getTopographyMask(x: number, z: number): number {
    // Keep eastern coastal strip level near water level
    let mask = 1 - smoothstep(82, 108, x);

    // Flat pads around YPF station, vineyard, and T-Rex track
    const flatPads: ReadonlyArray<[number, number, number, number]> = [
      [WORLD_CONFIG.ypfStation.x, WORLD_CONFIG.ypfStation.z, 15, 28],
      [WORLD_CONFIG.vineyard.x, WORLD_CONFIG.vineyard.z, 16, 28],
      [WORLD_CONFIG.landmarks.trexZone.x, WORLD_CONFIG.landmarks.trexZone.z, 20, 32]
    ];
    for (const [fx, fz, innerR, outerR] of flatPads) {
      const d = Math.hypot(x - fx, z - fz);
      if (d < outerR) {
        mask *= smoothstep(innerR, outerR, d);
      }
    }
    return mask;
  }

  getHeight(x: number, z: number): number {
    if (this.isOnPier(x, z)) {
      return WORLD_CONFIG.water.pier.y;
    }

    const topoMask = this.getTopographyMask(x, z);

    // 1. Subtle natural rolling terrain across the valley
    const undulation = (fbm2D(x * 0.011 + 4.2, z * 0.011 - 2.7) - 0.42) * 3.2;
    let h = undulation * topoMask;

    // 2. Mesetas, hills, depressions, and badenes
    const features = WORLD_CONFIG.terrainFeatures;
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      const dx = (x - f.x) / f.rx;
      const dz = (z - f.z) / f.rz;
      const r2 = dx * dx + dz * dz;
      if (r2 < 1.0) {
        const r = Math.sqrt(r2);
        const factor =
          f.type === 'plateau'
            ? 1 - smoothstep(0.45, 1.0, r)
            : 0.5 * (1 + Math.cos(Math.PI * r));
        const weight = f.type === 'road_dip' ? 1 : topoMask;
        h += f.delta * factor * weight;
      }
    }

    // 3. 3 Climbable flat-top mountains with Miradores!
    let mtnH = 0;
    for (let i = 0; i < WORLD_CONFIG.climbableMountains.length; i++) {
      const m = WORLD_CONFIG.climbableMountains[i];
      const dx = x - m.x;
      const dz = z - m.z;
      const dist = Math.hypot(dx, dz);

      // Natural slightly ridged mountain skirt, 100% flat inside summitRadius for the Mirador deck
      const ang = Math.atan2(dz, dx);
      const ridgeMod = 1 + Math.sin(ang * 3 + i * 1.7) * 0.1 + Math.cos(ang * 5 - i) * 0.05;
      const effBase = m.baseRadius * ridgeMod;

      if (dist < effBase) {
        if (dist <= m.summitRadius) {
          mtnH = Math.max(mtnH, m.height);
        } else {
          const t = (dist - m.summitRadius) / (effBase - m.summitRadius);
          const profile = 0.5 * (1 + Math.cos(Math.PI * t));
          // Slightly fuller shoulders make climbing feel natural & smooth
          const shaped = Math.pow(profile, 0.92) * m.height;
          if (shaped > mtnH) mtnH = shaped;
        }
      }
    }

    // Smoothly blend underlying valley into flat mountain summit so the Mirador sits 100% level
    if (mtnH > 0.01) {
      let summitFlatness = 0;
      for (const m of WORLD_CONFIG.climbableMountains) {
        const d = Math.hypot(x - m.x, z - m.z);
        if (d < m.summitRadius + 6) {
          summitFlatness = Math.max(summitFlatness, 1 - smoothstep(m.summitRadius, m.summitRadius + 6, d));
        }
      }
      h = h * (1 - summitFlatness) + mtnH;
    }

    return h;
  }

  getSlopeAngles(x: number, z: number, heading: number): { pitch: number; roll: number } {
    if (this.isOnPier(x, z)) {
      return { pitch: 0, roll: 0 };
    }
    const eps = 0.85;
    const fwdX = -Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);

    const hFront = this.getHeight(x + fwdX * eps, z + fwdZ * eps);
    const hBack = this.getHeight(x - fwdX * eps, z - fwdZ * eps);
    const hRight = this.getHeight(x + rightX * eps, z + rightZ * eps);
    const hLeft = this.getHeight(x - rightX * eps, z - rightZ * eps);

    return {
      pitch: Math.atan2(hFront - hBack, eps * 2),
      roll: Math.atan2(hLeft - hRight, eps * 2)
    };
  }

  getSlopeMagnitude(x: number, z: number): number {
    const eps = 1.2;
    const hx = (this.getHeight(x + eps, z) - this.getHeight(x - eps, z)) / (eps * 2);
    const hz = (this.getHeight(x, z + eps) - this.getHeight(x, z - eps)) / (eps * 2);
    return Math.hypot(hx, hz);
  }

  /**
   * Computes smooth organic biome weights shared by both the terrain shader and driving physics.
   */
  getBiomeWeights(x: number, z: number): { grass: number; redEarth: number; rock: number; dip: number } {
    const warpX = (fbm2D(x * 0.022 + 3.1, z * 0.022 - 1.7) - 0.5) * 26;
    const warpZ = (fbm2D(x * 0.022 - 8.4, z * 0.022 + 6.2) - 0.5) * 26;
    const wx = x + warpX;
    const wz = z + warpZ;
    const detail = (fbm2D(x * 0.06, z * 0.06) - 0.5) * 0.26;

    const h = this.getHeight(x, z);
    const slope = this.getSlopeMagnitude(x, z);

    // Rocky mountain material shows on elevated peaks & steeper slopes
    const rock = Math.max(
      smoothstep(7.5, 14.5, h),
      smoothstep(0.24, 0.48, slope) * smoothstep(2.0, 6.0, h)
    );

    let grass = 0;
    for (const b of WORLD_CONFIG.grassBiomes) {
      const dx = (wx - b.x) / b.rx;
      const dz = (wz - b.z) / b.rz;
      const dist = Math.hypot(dx, dz);
      const w = (1 - smoothstep(0.42, 1.05, dist)) * b.strength;
      if (w > grass) grass = w;
    }
    grass = Math.max(0, Math.min(1, (grass + (grass > 0.05 ? detail : 0)) * (1 - rock * 0.9)));

    let redEarth = 0;
    for (const b of WORLD_CONFIG.redEarthBiomes) {
      const dx = (wx - b.x) / b.rx;
      const dz = (wz - b.z) / b.rz;
      const dist = Math.hypot(dx, dz);
      const w = (1 - smoothstep(0.35, 1.1, dist)) * b.strength;
      if (w > redEarth) redEarth = w;
    }
    redEarth = Math.max(0, Math.min(1, redEarth + (redEarth > 0.05 ? detail : 0)));

    const dip = h < 0 ? Math.min(1, -h / 1.4) : 0;

    return { grass, redEarth, rock, dip };
  }

  isOnPier(x: number, z: number): boolean {
    const b = this.pierBounds;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  isInGrass(x: number, z: number): boolean {
    return this.getBiomeWeights(x, z).grass > 0.48;
  }

  isOnMountainRock(x: number, z: number): boolean {
    return this.getHeight(x, z) > 8.5;
  }

  build(road: RoadNetwork): void {
    this.buildOrganicBlendedGround(road);
    this.buildWaterAndPier();
    this.buildMountainRing();
    this.buildPerimeterWalls();
  }

  /**
   * Bakes organic biomes + packed dirt trails + dual tire ruts into a single RGBA DataTexture:
   *  R = grass weight
   *  G = red earth + rocky mountain weight
   *  B = tire-rut & dry-wash darkening
   *  A = packed dirt trail (huella) weight
   */
  private createBiomeSplatTexture(road: RoadNetwork): { splat: THREE.DataTexture; rockMask: THREE.DataTexture } {
    const res = this.quality.splatRes;
    const data = new Uint8Array(res * res * 4);
    const rockData = new Uint8Array(res * res * 4);
    const half = WORLD_CONFIG.terrainSize * 0.5;

    for (let py = 0; py < res; py++) {
      const v = py / (res - 1);
      const worldZ = (0.5 - v) * WORLD_CONFIG.terrainSize;

      for (let px = 0; px < res; px++) {
        const u = px / (res - 1);
        const worldX = -half + u * WORLD_CONFIG.terrainSize;

        const { grass, redEarth, rock, dip } = this.getBiomeWeights(worldX, worldZ);
        const trail = road.sampleTrailAt(worldX, worldZ);

        // Trails clear grass softly so dirt ruts carve naturally through oasis & hills
        const effectiveGrass = grass * (1 - trail.weight * 0.92);
        const dark = Math.min(1, dip * 0.55 + trail.rut * 0.72);

        const idx = (py * res + px) * 4;
        data[idx] = Math.round(effectiveGrass * 255);
        data[idx + 1] = Math.round(redEarth * 255);
        data[idx + 2] = Math.round(dark * 255);
        data[idx + 3] = Math.round(trail.weight * 255);

        rockData[idx] = Math.round(rock * (1 - trail.weight * 0.65) * 255);
        rockData[idx + 1] = Math.round(trail.rut * 255);
        rockData[idx + 2] = 0;
        rockData[idx + 3] = 255;
      }
    }

    const makeTex = (buf: Uint8Array) => {
      const tex = new THREE.DataTexture(buf, res, res, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    return { splat: makeTex(data), rockMask: makeTex(rockData) };
  }

  private buildOrganicBlendedGround(road: RoadNetwork): void {
    const dirtSet = this.textures.getSet('dirt');
    const grassSet = this.textures.getSet('grass');
    const redSet = this.textures.getSet('red_earth');
    const rockSet = this.textures.getSet('mountain');
    const { splat, rockMask } = this.createBiomeSplatTexture(road);

    const dirtRepeat = 44;
    dirtSet.map.repeat.set(dirtRepeat, dirtRepeat);
    if (dirtSet.normalMap) dirtSet.normalMap.repeat.set(dirtRepeat, dirtRepeat);

    const groundGeo = new THREE.PlaneGeometry(
      WORLD_CONFIG.terrainSize,
      WORLD_CONFIG.terrainSize,
      this.quality.terrainSegments,
      this.quality.terrainSegments
    );
    groundGeo.rotateX(-Math.PI / 2);

    const posAttr = groundGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      posAttr.setY(i, this.getHeight(vx, vz));
    }
    groundGeo.computeVertexNormals();

    const uniforms = {
      uSplatMap: { value: splat },
      uRockMask: { value: rockMask },
      uGrassMap: { value: grassSet.map },
      uRedEarthMap: { value: redSet.map },
      uRockMap: { value: rockSet.map },
      uGrassRepeat: { value: new THREE.Vector2(42, 42) },
      uRedEarthRepeat: { value: new THREE.Vector2(38, 38) },
      uRockRepeat: { value: new THREE.Vector2(28, 28) }
    };

    const groundMat = new THREE.MeshStandardMaterial({
      map: dirtSet.map,
      normalMap: this.quality.useNormalMaps ? dirtSet.normalMap : null,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughness: 0.92,
      metalness: 0.0
    });

    dirtSet.onUpgrade?.((newMap, newNor) => {
      newMap.repeat.set(dirtRepeat, dirtRepeat);
      groundMat.map = newMap;
      if (this.quality.useNormalMaps && newNor) {
        newNor.repeat.set(dirtRepeat, dirtRepeat);
        groundMat.normalMap = newNor;
      }
      groundMat.needsUpdate = true;
    });
    grassSet.onUpgrade?.((newMap) => {
      uniforms.uGrassMap.value = newMap;
    });
    redSet.onUpgrade?.((newMap) => {
      uniforms.uRedEarthMap.value = newMap;
    });
    rockSet.onUpgrade?.((newMap) => {
      uniforms.uRockMap.value = newMap;
    });

    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSplatMap = uniforms.uSplatMap;
      shader.uniforms.uRockMask = uniforms.uRockMask;
      shader.uniforms.uGrassMap = uniforms.uGrassMap;
      shader.uniforms.uRedEarthMap = uniforms.uRedEarthMap;
      shader.uniforms.uRockMap = uniforms.uRockMap;
      shader.uniforms.uGrassRepeat = uniforms.uGrassRepeat;
      shader.uniforms.uRedEarthRepeat = uniforms.uRedEarthRepeat;
      shader.uniforms.uRockRepeat = uniforms.uRockRepeat;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vTerrainUv;`
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
           vTerrainUv = uv;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vTerrainUv;
           uniform sampler2D uSplatMap;
           uniform sampler2D uRockMask;
           uniform sampler2D uGrassMap;
           uniform sampler2D uRedEarthMap;
           uniform sampler2D uRockMap;
           uniform vec2 uGrassRepeat;
           uniform vec2 uRedEarthRepeat;
           uniform vec2 uRockRepeat;`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 dirtTexel = texture2D( map, vMapUv );
            vec4 grassTexel = texture2D( uGrassMap, vTerrainUv * uGrassRepeat );
            vec4 redTexel = texture2D( uRedEarthMap, vTerrainUv * uRedEarthRepeat );
            vec4 rockTexel = texture2D( uRockMap, vTerrainUv * uRockRepeat );
            vec4 splat = texture2D( uSplatMap, vTerrainUv );
            vec4 rockInfo = texture2D( uRockMask, vTerrainUv );

            float micro = (dirtTexel.r - 0.5) * 0.2;
            float wTrail = smoothstep(0.08, 0.85, splat.a + micro * 0.35);
            float wRock = smoothstep(0.12, 0.85, rockInfo.r + micro * 0.45);
            float wGrass = smoothstep(0.14, 0.84, splat.r + micro) * (1.0 - wRock);
            float wRed = smoothstep(0.12, 0.86, splat.g - micro) * (1.0 - wGrass) * (1.0 - wRock);
            float wDirt = max(0.0, 1.0 - wGrass - wRed - wRock);

            vec3 dirtCol = dirtTexel.rgb * vec3(1.16, 0.96, 0.72);
            vec3 grassCol = grassTexel.rgb * vec3(0.95, 1.12, 0.82);
            vec3 redCol = redTexel.rgb * vec3(1.18, 0.86, 0.68);
            vec3 rockCol = rockTexel.rgb * vec3(1.14, 0.96, 0.82);

            vec3 baseBiome = dirtCol * wDirt + grassCol * wGrass + redCol * wRed + rockCol * wRock;

            // Compacted lighter dusty ochre trail with darkened twin tire ruts (huellas de tierra)
            vec3 trailCol = mix(dirtTexel.rgb, redTexel.rgb, 0.35) * vec3(1.28, 1.08, 0.82);
            trailCol *= mix(1.0, 0.68, rockInfo.g);
            vec3 blended = mix(baseBiome, trailCol, wTrail * 0.9);

            // Subtle dry-wash / dip shading
            blended *= mix(1.0, 0.8, splat.b * (1.0 - wTrail * 0.5));
            diffuseColor *= vec4( blended, 1.0 );
          #endif`
        );
    };
    groundMat.customProgramCacheKey = () => 'organic-topo-dirt-trails-v2';

    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildWaterAndPier(): void {
    const wCfg = WORLD_CONFIG.water;
    const waterSet = this.textures.getSet('water');
    waterSet.map.repeat.set(10, 26);
    if (waterSet.normalMap) waterSet.normalMap.repeat.set(10, 26);
    this.waterTexMap = waterSet.map;
    this.waterTexNor = this.quality.useNormalMaps ? waterSet.normalMap : null;

    const waterGeo = new THREE.PlaneGeometry(
      wCfg.waterWidth,
      wCfg.waterLength,
      this.quality.isMobile ? 6 : 16,
      this.quality.isMobile ? 12 : 36
    );
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterSet.map,
      normalMap: this.waterTexNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
      color: 0x06b6d4,
      emissive: 0x0e7490,
      emissiveIntensity: 0.22,
      roughness: 0.16,
      metalness: 0.35
    });

    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.set(wCfg.waterCenterX, 0.14, -5);
    this.scene.add(this.waterMesh);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.78 });
    const pierMinZ = wCfg.pier.z - wCfg.pier.width / 2 - 0.4;
    const pierMaxZ = wCfg.pier.z + wCfg.pier.width / 2 + 0.4;

    const northLen = pierMinZ - -165;
    this.addWallSegment(wCfg.wallX, 1.4, -165 + northLen / 2, 3.4, 2.8, northLen, wallMat);

    const southLen = 160 - pierMaxZ;
    this.addWallSegment(wCfg.wallX, 1.4, pierMaxZ + southLen / 2, 3.4, 2.8, southLen, wallMat);

    const woodMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    this.textures.applyToMaterial(woodMat, 'wood', 5, 2, 0.55);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });

    const pierGroup = new THREE.Group();
    const p = wCfg.pier;

    const approach = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.25, p.width), woodMat);
    approach.position.set(p.x - 1.4, p.y * 0.5, p.z);
    approach.rotation.z = Math.atan2(p.y, 4.2);
    approach.receiveShadow = true;
    pierGroup.add(approach);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(p.length, 0.34, p.width), woodMat);
    deck.position.set(p.x + p.length / 2, p.y - 0.17, p.z);
    deck.castShadow = true;
    deck.receiveShadow = true;
    pierGroup.add(deck);

    for (let px = p.x + 2; px <= p.x + p.length; px += 4.5) {
      for (const side of [-1, 1]) {
        const pz = p.z + side * (p.width / 2 - 0.25);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.3, 8), postMat);
        post.position.set(px, p.y - 0.25, pz);
        post.castShadow = true;
        pierGroup.add(post);
      }
    }

    for (const side of [-1, 1]) {
      const rz = p.z + side * (p.width / 2 - 0.18);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(p.length, 0.18, 0.22), postMat);
      rail.position.set(p.x + p.length / 2, p.y + 0.85, rz);
      pierGroup.add(rail);
      this.collisions.addStaticBox({
        minX: p.x - 0.5,
        maxX: p.x + p.length + 0.5,
        minZ: rz - 0.35,
        maxZ: rz + 0.35,
        topY: p.y + 2.5
      });
    }

    const endRail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, p.width), postMat);
    endRail.position.set(p.x + p.length, p.y + 0.45, p.z);
    pierGroup.add(endRail);
    this.collisions.addStaticBox({
      minX: p.x + p.length - 0.25,
      maxX: p.x + p.length + 0.8,
      minZ: p.z - p.width / 2 - 0.4,
      maxZ: p.z + p.width / 2 + 0.4,
      topY: p.y + 2.5
    });

    const lanternPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.4, 6), postMat);
    lanternPole.position.set(p.x + p.length - 0.6, p.y + 1.2, p.z - p.width / 2 + 0.5);
    const lanternBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lanternBulb.position.set(p.x + p.length - 0.6, p.y + 2.4, p.z - p.width / 2 + 0.5);
    pierGroup.add(lanternPole, lanternBulb);
    this.scene.add(pierGroup);

    this.boatGroup = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.7, 1.7),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
    );
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(4.25, 0.2, 1.74),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })
    );
    stripe.position.y = 0.18;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.65, 1.25),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.2, metalness: 0.5 })
    );
    cabin.position.set(-0.4, 0.62, 0);
    this.boatGroup.add(hull, stripe, cabin);
    this.boatGroup.position.set(p.x + p.length + 9, 0.35, p.z - 8);
    this.boatGroup.rotation.y = 0.45;
    this.scene.add(this.boatGroup);
  }

  private addWallSegment(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material
  ): void {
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
  }

  /**
   * Builds a broad, rounded-crest Andean precordillera massif with undulating ridgelines
   * and layered geological shoulders (no sharp cone/pyramid apex).
   */
  private createCordilleraRidgeGeometry(
    radius: number,
    height: number,
    stretchX: number,
    seed: number
  ): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(
      1,
      this.quality.mountainWidthSegs,
      this.quality.mountainHeightSegs,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5
    );
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const rho = Math.min(1, Math.hypot(vx, vz));

      // Organic lobed massif footprint
      const lobe = 1 + (fbm2D(vx * 1.6 + seed * 2.3, vz * 1.6 - seed * 1.7) - 0.5) * 0.34;
      const x = vx * radius * stretchX * lobe;
      const z = vz * radius * lobe;

      // Broad flat-to-rounded mesa/dome profile (horizontal tangent at crown, zero pointy peak)
      const dome = Math.pow(0.5 * (1 + Math.cos(Math.PI * rho)), 0.72);

      // Multi-hump undulating Andean ridgeline along the massif axis
      const ridgeCrest =
        0.86 +
        0.14 * Math.cos(vx * 2.5 + seed * 1.9) +
        0.08 * Math.sin(vx * 4.2 - vz * 1.8 + seed * 3.1);

      // Subtle geological strata terracing + FBM craggy rock undulation
      const strata = Math.sin(dome * Math.PI * 2.5) * 0.032;
      const rockNoise =
        (fbm2D(vx * 2.4 + seed * 4.1, vz * 2.4 - seed * 2.9) - 0.5) * 0.28 +
        (fbm2D(vx * 5.0 - seed * 1.3, vz * 5.0 + seed * 3.7) - 0.5) * 0.1;

      const yNorm = Math.max(0, dome * ridgeCrest + (strata + rockNoise) * Math.pow(dome, 0.6));
      const y = yNorm * height;

      pos.setXYZ(i, x, y, z);

      // Smooth planar-projected UVs so the Poly Haven rock texture wraps without pole pinching
      const u = (x / (radius * 1.15)) * 0.5 + 0.5;
      const v = (y / Math.max(height, 1)) * 0.65 + (z / (radius * 1.15)) * 0.35 + 0.5;
      uv.setXY(i, u, v);
    }

    pos.needsUpdate = true;
    uv.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  private buildMountainRing(): void {
    const tones = [0xcf9468, 0xc08256, 0xb27349, 0xa56742, 0xc7895c, 0x9b623f, 0xb77d56];
    const materials = tones.map((color) => {
      const m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.94,
        metalness: 0.0
      });
      this.textures.applyToMaterial(m, 'mountain', 3, 2, 0.85);
      return m;
    });

    // Broad, overlapping Andean precordillera ridges along North, West, and South perimeter
    // Tuple: [x, z, radius, height, stretchX, rotY]
    const ridges: ReadonlyArray<[number, number, number, number, number, number]> = [
      // North Cordillera (inner foothills + back range)
      [-186, -214, 48, 36, 1.42, 0.55],
      [-118, -220, 54, 42, 1.48, 0.08],
      [-48, -224, 58, 46, 1.52, -0.05],
      [22, -222, 54, 43, 1.46, 0.06],
      [90, -218, 50, 38, 1.42, -0.14],
      [148, -212, 44, 32, 1.32, -0.45],

      // West Cordillera (San Juan Precordillera wall)
      [-212, -142, 50, 38, 1.45, Math.PI * 0.5 + 0.12],
      [-216, -72, 56, 44, 1.5, Math.PI * 0.5 - 0.06],
      [-216, 2, 54, 42, 1.48, Math.PI * 0.5 + 0.05],
      [-212, 74, 50, 38, 1.44, Math.PI * 0.5 - 0.08],
      [-204, 144, 46, 34, 1.38, Math.PI * 0.5 - 0.35],

      // South Cordillera
      [-174, 202, 48, 34, 1.4, -0.58],
      [-104, 208, 52, 36, 1.48, -0.08],
      [-32, 210, 54, 34, 1.5, 0.04],
      [40, 208, 50, 34, 1.46, -0.06],
      [104, 204, 46, 30, 1.36, 0.22],

      // Layered higher back-range massifs for deeper Andean skyline depth
      [-156, -242, 62, 48, 1.55, 0.28],
      [-14, -248, 64, 50, 1.58, -0.04],
      [-240, -106, 60, 48, 1.54, Math.PI * 0.5 + 0.04],
      [-238, 42, 58, 45, 1.5, Math.PI * 0.5 - 0.06],
      [-68, 232, 58, 40, 1.52, -0.02]
    ];

    ridges.forEach(([mx, mz, r, h, stretchX, rotY], idx) => {
      const geo = this.createCordilleraRidgeGeometry(r, h, stretchX, idx * 3.7 + 1.1);
      const mesh = new THREE.Mesh(geo, materials[idx % materials.length]);
      mesh.position.set(mx, -2.4, mz);
      mesh.rotation.y = rotY;
      this.scene.add(mesh);
    });
  }

  private buildPerimeterWalls(): void {
    const borderMat = new THREE.MeshStandardMaterial({ color: 0x5c2d16, roughness: 0.92 });
    this.addWallSegment(-18, 1.2, 154, 276, 2.4, 3, borderMat);
    this.addWallSegment(-18, 1.2, -164, 276, 2.4, 3, borderMat);
    this.addWallSegment(-156, 1.2, -5, 3, 2.4, 320, borderMat);
  }

  update(dt: number, now: number): void {
    if (this.waterMesh) {
      this.waterMesh.position.y = 0.14 + Math.sin(now * 0.0024) * 0.05;
    }
    if (this.waterTexMap && this.waterTexNor) {
      this.waterTexMap.offset.y += dt * 0.04;
      this.waterTexMap.offset.x += dt * 0.015;
      this.waterTexNor.offset.y += dt * 0.04;
      this.waterTexNor.offset.x += dt * 0.015;
    }
    if (this.boatGroup) {
      this.boatGroup.position.y = 0.36 + Math.sin(now * 0.003) * 0.09;
      this.boatGroup.rotation.z = Math.sin(now * 0.0022) * 0.045;
    }
  }
}
