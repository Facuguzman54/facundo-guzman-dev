import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/world.config';
import { distToSegmentSq, type CollisionWorld, type RoadSegment } from '../physics/CollisionTypes';
import type { Terrain } from './Terrain';

export type RoadKind = 'ring' | 'roundabout' | 'avenue' | 'access' | 'mountain_trail';

interface IndexedTrailSegment extends RoadSegment {
  halfWidth: number;
  kind: RoadKind;
}

export interface MinimapRoadPath {
  kind: RoadKind;
  closed: boolean;
  points: THREE.Vector3[];
}

export interface TrailSample {
  /** 0 = off-trail, 1 = solid packed trail center */
  weight: number;
  /** 0..1 darkening along the twin tire ruts */
  rut: number;
}

/**
 * Pure dirt-track network (no asphalt!):
 * - San Juan Circunvalación ring in packed dirt
 * - 8 curved access slip-trails
 * - Central roundabout + interior cross trails
 * - 3 mountain climb trails winding up to each Mirador summit
 *
 * The actual surface visuals are baked seamlessly into Terrain's splat-map shader so
 * dirt tracks and dual tire ruts follow every slope with zero hard seams or Z-fighting.
 */
export class RoadNetwork {
  readonly minimapPaths: MinimapRoadPath[] = [];
  readonly roadWidth = WORLD_CONFIG.roadWidth;
  ringCurve!: THREE.CatmullRomCurve3;

  private segments: IndexedTrailSegment[] = [];
  private readonly cellSize = 24;
  private grid = new Map<string, IndexedTrailSegment[]>();

  constructor(
    private scene: THREE.Scene,
    private terrain: Terrain,
    private collisions: CollisionWorld
  ) {}

  build(): void {
    const c = WORLD_CONFIG.circunvalacion;

    // 1. ANILLO TIPO CIRCUNVALACIÓN (huella ancha de tierra pisada)
    const ringPts: THREE.Vector3[] = [];
    const ringCount = 24;
    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const rx = c.radiusX * Math.sign(cosA) * Math.pow(Math.abs(cosA), 0.88);
      const rz = c.radiusZ * Math.sign(sinA) * Math.pow(Math.abs(sinA), 0.88);
      ringPts.push(new THREE.Vector3(c.centerX + rx, 0, c.centerZ + rz));
    }
    this.ringCurve = new THREE.CatmullRomCurve3(ringPts, true, 'catmullrom', 0.5);
    this.registerCurve(this.ringCurve, {
      kind: 'ring',
      width: WORLD_CONFIG.ringRoadWidth,
      divisions: 240,
      closed: true
    });

    // 2. ROTONDA CENTRAL
    const rotPts: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      rotPts.push(
        new THREE.Vector3(
          c.centerX + Math.cos(ang) * c.roundaboutRadius,
          0,
          c.centerZ + Math.sin(ang) * c.roundaboutRadius
        )
      );
    }
    const rotCurve = new THREE.CatmullRomCurve3(rotPts, true, 'catmullrom', 0.5);
    this.registerCurve(rotCurve, {
      kind: 'roundabout',
      width: 9.4,
      divisions: 72,
      closed: true
    });
    this.buildRoundaboutCenterIsland(c.centerX, c.centerZ, c.roundaboutRadius - 5.2);

    // 3. CALLES INTERMEDIAS (huellas principales Norte-Sur, Este-Oeste y colectoras internas)
    const avenues: Array<Array<[number, number]>> = [
      // Norte-Sur (tramo Sur)
      [
        [c.centerX, 130],
        [c.centerX, 102],
        [c.centerX, 72],
        [c.centerX, 40],
        [c.centerX, c.centerZ + c.roundaboutRadius]
      ],
      // Norte-Sur (tramo Norte)
      [
        [c.centerX, c.centerZ - c.roundaboutRadius],
        [c.centerX, -50],
        [c.centerX, -84],
        [c.centerX, -110],
        [c.centerX, -134]
      ],
      // Este-Oeste (tramo Oeste -> hacia arco de piedra y desierto)
      [
        [c.centerX - c.roundaboutRadius, c.centerZ],
        [-50, c.centerZ],
        [-86, c.centerZ],
        [-106, c.centerZ],
        [-126, c.centerZ]
      ],
      // Este-Oeste (tramo Este -> hacia el agua y muelle)
      [
        [c.centerX + c.roundaboutRadius, c.centerZ],
        [36, c.centerZ],
        [66, c.centerZ],
        [90, 4],
        [104, 16],
        [115, 18]
      ],
      // Calle intermedia SE
      [
        [36, c.centerZ],
        [36, 18],
        [24, 38],
        [8, 44],
        [c.centerX, 44]
      ],
      // Calle intermedia NW
      [
        [-50, c.centerZ],
        [-50, -30],
        [-40, -48],
        [-24, -52],
        [c.centerX, -52]
      ],
      // Huella de acceso a la estación YPF
      [
        [c.centerX, 114],
        [6, 112],
        [22, 110]
      ]
    ];

    for (const pts of avenues) {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        false,
        'catmullrom',
        0.45
      );
      const len = curve.getLength();
      this.registerCurve(curve, {
        kind: 'avenue',
        width: WORLD_CONFIG.roadWidth,
        divisions: Math.max(20, Math.round(len * 0.6)),
        closed: false
      });
    }

    // 4. ACCESOS / DERIVADORES CURVOS DE LA CIRCUNVALACIÓN
    const accesses: Array<Array<[number, number]>> = [
      // Acceso Sur-Oeste
      [
        [c.centerX, 98],
        [-24, 90],
        [-42, 78],
        [-54, 62]
      ],
      // Acceso Sur-Este
      [
        [c.centerX, 98],
        [6, 90],
        [24, 78],
        [35, 62]
      ],
      // Acceso Norte-Oeste
      [
        [c.centerX, -106],
        [-24, -100],
        [-42, -90],
        [-54, -74]
      ],
      // Acceso Norte-Este
      [
        [c.centerX, -106],
        [8, -100],
        [24, -90],
        [35, -74]
      ],
      // Acceso Este-Norte
      [
        [58, -42],
        [74, -26],
        [84, -14],
        [88, 0]
      ],
      // Acceso Este-Sur
      [
        [58, 30],
        [76, 22],
        [92, 18],
        [104, 18]
      ],
      // Acceso Oeste-Norte
      [
        [-78, -42],
        [-94, -28],
        [-104, -16],
        [-106, -6]
      ],
      // Acceso Oeste-Sur
      [
        [-78, 30],
        [-94, 18],
        [-104, 4],
        [-106, -6]
      ]
    ];

    for (const pts of accesses) {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        false,
        'catmullrom',
        0.5
      );
      const len = curve.getLength();
      this.registerCurve(curve, {
        kind: 'access',
        width: WORLD_CONFIG.accessRoadWidth,
        divisions: Math.max(18, Math.round(len * 0.6)),
        closed: false
      });
    }

    // 5. HUELLAS DE SUBIDA A LAS 3 MONTAÑAS ESCALABLES (senderos sinuosos hasta los miradores)
    const mountainTrails: Array<Array<[number, number]>> = [
      // Subida al Mirador Este (72, -108) desde la Circunvalación NE
      [
        [38, -72],
        [46, -86],
        [50, -108],
        [62, -124],
        [76, -120],
        [72, -108]
      ],
      // Subida al Mirador Suroeste (-112, 88) desde el acceso SO
      [
        [-58, 60],
        [-78, 66],
        [-92, 56],
        [-114, 54],
        [-128, 72],
        [-122, 90],
        [-112, 88]
      ],
      // Subida al Mirador Norte (-36, -124) desde la Av. Norte
      [
        [-10, -106],
        [-12, -124],
        [-22, -138],
        [-40, -138],
        [-36, -124]
      ]
    ];

    for (const pts of mountainTrails) {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        false,
        'catmullrom',
        0.5
      );
      const len = curve.getLength();
      this.registerCurve(curve, {
        kind: 'mountain_trail',
        width: 7.0,
        divisions: Math.max(24, Math.round(len * 0.7)),
        closed: false
      });
    }

    this.buildTrailMarkers();
  }

  private registerCurve(
    curve: THREE.CatmullRomCurve3,
    opts: { kind: RoadKind; width: number; divisions: number; closed: boolean }
  ): void {
    const pts = curve.getSpacedPoints(opts.divisions);
    this.minimapPaths.push({ kind: opts.kind, closed: opts.closed, points: pts });
    const halfW = opts.width / 2;

    for (let i = 0; i < opts.divisions; i++) {
      const a = pts[i];
      const b = pts[opts.closed ? (i + 1) % opts.divisions : i + 1];
      const seg: IndexedTrailSegment = {
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        halfWidth: halfW,
        kind: opts.kind
      };
      this.segments.push(seg);
      this.indexSegment(seg);
    }
  }

  private buildRoundaboutCenterIsland(cx: number, cz: number, radius: number): void {
    const baseH = this.terrain.getHeight(cx, cz);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8b6c52, roughness: 0.9, flatShading: true });
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.92 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.84, flatShading: true });

    // Low natural stone cairn / mound in the roundabout center
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.65, radius * 0.82, 0.7, 14), stoneMat);
    mound.position.set(cx, baseH + 0.3, cz);
    mound.receiveShadow = true;
    mound.castShadow = true;

    // Iconic central algarrobo tree
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.68, 3.2, 7), barkMat);
    trunk.position.set(cx, baseH + 2.0, cz);
    trunk.castShadow = true;
    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(3.3, 1), canopyMat);
    crown1.scale.set(1.2, 0.55, 1.2);
    crown1.position.set(cx, baseH + 4.4, cz);
    crown1.castShadow = true;
    const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.3, 1), canopyMat);
    crown2.scale.set(1.15, 0.52, 1.15);
    crown2.position.set(cx + 1.8, baseH + 3.9, cz - 1.1);
    crown2.castShadow = true;

    this.scene.add(mound, trunk, crown1, crown2);

    this.collisions.addStaticBox({
      minX: cx - 1.6,
      maxX: cx + 1.6,
      minZ: cz - 1.6,
      maxZ: cz + 1.6,
      topY: baseH + 5.0
    });
  }

  /**
   * Subtle wooden enduro trail posts along the Circunvalación ring & mountain climbs (zero asphalt/highway clutter).
   */
  private buildTrailMarkers(): void {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88 });
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.35, 6);
    const bandGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.22, 6);

    const spots: Array<{ x: number; z: number }> = [];
    const c = WORLD_CONFIG.circunvalacion;
    for (let i = 0; i < 24; i++) {
      const u = (i + 0.3) / 24;
      const pt = this.ringCurve.getPointAt(u);
      const out = new THREE.Vector3(pt.x - c.centerX, 0, pt.z - c.centerZ).normalize();
      const px = pt.x + out.x * (WORLD_CONFIG.ringRoadWidth * 0.5 + 1.4);
      const pz = pt.z + out.z * (WORLD_CONFIG.ringRoadWidth * 0.5 + 1.4);
      if (!this.isPointOnTrail(px, pz, 0.6)) {
        spots.push({ x: px, z: pz });
      }
    }

    const posts = new THREE.InstancedMesh(postGeo, postMat, spots.length);
    const bands = new THREE.InstancedMesh(bandGeo, bandMat, spots.length);
    posts.castShadow = true;

    const dummy = new THREE.Object3D();
    spots.forEach((s, idx) => {
      const y = this.terrain.getHeight(s.x, s.z);
      dummy.position.set(s.x, y + 0.65, s.z);
      dummy.rotation.set(0, idx * 0.4, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(s.x, y + 1.12, s.z);
      dummy.updateMatrix();
      bands.setMatrixAt(idx, dummy.matrix);
    });

    posts.instanceMatrix.needsUpdate = true;
    bands.instanceMatrix.needsUpdate = true;
    this.scene.add(posts, bands);
  }

  private indexSegment(seg: IndexedTrailSegment): void {
    const pad = seg.halfWidth + 5;
    const minCX = Math.floor((Math.min(seg.ax, seg.bx) - pad) / this.cellSize);
    const maxCX = Math.floor((Math.max(seg.ax, seg.bx) + pad) / this.cellSize);
    const minCZ = Math.floor((Math.min(seg.az, seg.bz) - pad) / this.cellSize);
    const maxCZ = Math.floor((Math.max(seg.az, seg.bz) + pad) / this.cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = `${cx},${cz}`;
        let list = this.grid.get(k);
        if (!list) {
          list = [];
          this.grid.set(k, list);
        }
        list.push(seg);
      }
    }
  }

  /**
   * Samples smooth packed-dirt trail weight & twin tire-rut darkening for baking into Terrain's splat-map.
   */
  sampleTrailAt(x: number, z: number): TrailSample {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const list = this.grid.get(`${cx},${cz}`);
    if (!list) return { weight: 0, rut: 0 };

    let bestWeight = 0;
    let bestRut = 0;

    for (let i = 0; i < list.length; i++) {
      const seg = list[i];
      const dSq = distToSegmentSq(x, z, seg.ax, seg.az, seg.bx, seg.bz);
      const outer = seg.halfWidth + 2.4;
      if (dSq >= outer * outer) continue;

      const d = Math.sqrt(dSq);
      // Soft organic shoulder falloff
      const t = Math.max(0, Math.min(1, (outer - d) / (outer - seg.halfWidth * 0.55)));
      const weight = t * t * (3 - 2 * t);

      if (weight > bestWeight) {
        bestWeight = weight;
      }

      // Twin tire ruts (or 2 pairs of ruts on the wider Circunvalación ring!)
      const rutCenters = seg.kind === 'ring' ? [1.6, 4.1] : [1.45];
      for (const rc of rutCenters) {
        const rd = Math.abs(d - rc);
        if (rd < 0.95) {
          const rVal = (1 - rd / 0.95) * weight;
          if (rVal > bestRut) bestRut = rVal;
        }
      }
    }

    return { weight: bestWeight, rut: bestRut };
  }

  isPointOnTrail(x: number, z: number, extraMargin = 0): boolean {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const list = this.grid.get(`${cx},${cz}`);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const seg = list[i];
      const limit = seg.halfWidth + extraMargin;
      if (distToSegmentSq(x, z, seg.ax, seg.az, seg.bx, seg.bz) <= limit * limit) {
        return true;
      }
    }
    return false;
  }
}
