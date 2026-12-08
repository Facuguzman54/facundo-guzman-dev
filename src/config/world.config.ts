export interface TerrainFeature {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Positive raises a dune/plateau, negative carves a valley/depression */
  delta: number;
  type: 'road_dip' | 'dry_wash' | 'hill' | 'plateau';
}

export interface ClimbableMountain {
  id: string;
  x: number;
  z: number;
  /** Flat summit radius where the mirador sits cleanly */
  summitRadius: number;
  /** Outer base radius of the mountain slope */
  baseRadius: number;
  /** Peak elevation above sea/valley level */
  height: number;
  /** Angle (radians) facing the scenic overlook direction */
  viewAngle: number;
  hasMirador: boolean;
  hasSummitRamp?: boolean;
}

export interface OrganicBiomeBlob {
  x: number;
  z: number;
  rx: number;
  rz: number;
  strength: number;
}

export interface ZoneRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const WORLD_CONFIG = {
  terrainSize: 460,
  terrainSegments: 192,
  roadWidth: 9.2,
  ringRoadWidth: 12.8,
  accessRoadWidth: 7.4,

  playableBounds: {
    minX: -148,
    maxX: 112,
    minZ: -154,
    maxZ: 144
  },

  spawn: {
    x: -10,
    z: 108,
    heading: 0
  },

  water: {
    wallX: 116,
    waterCenterX: 176,
    waterWidth: 122,
    waterLength: 370,
    pier: {
      x: 116,
      z: 18,
      length: 30,
      width: 6.4,
      y: 0.9
    }
  },

  /**
   * Anillo tipo Circunvalación (ahora en huella de tierra pisada) + rotonda central + caminos internos + accesos
   */
  circunvalacion: {
    centerX: -10,
    centerZ: -6,
    radiusX: 76,
    radiusZ: 78,
    roundaboutRadius: 15
  },

  /**
   * 3 Montañas escalables dentro del mapa con cimas planas y miradores panorámicos
   */
  climbableMountains: [
    {
      id: 'mirador_este',
      x: 72,
      z: -108,
      summitRadius: 11,
      baseRadius: 46,
      height: 17.5,
      viewAngle: 0.35, // Mira hacia el agua y el valle
      hasMirador: true
    },
    {
      id: 'mirador_suroeste',
      x: -112,
      z: 88,
      summitRadius: 12,
      baseRadius: 50,
      height: 20.0,
      viewAngle: -0.75, // Mira hacia todo el valle y la circunvalación
      hasMirador: true
    },
    {
      id: 'mirador_norte',
      x: -36,
      z: -124,
      summitRadius: 11,
      baseRadius: 44,
      height: 15.5,
      viewAngle: 1.57, // Mira hacia el sur / centro del mapa
      hasMirador: true,
      hasSummitRamp: true
    }
  ] satisfies ClimbableMountain[],

  /**
   * Organic grass oasis blobs (noise-warped splat-map, zero rectangular edges)
   */
  grassBiomes: [
    { x: 86, z: 38, rx: 44, rz: 58, strength: 1.0 },
    { x: 74, z: -36, rx: 34, rz: 42, strength: 0.88 },
    { x: -10, z: -6, rx: 24, rz: 24, strength: 0.92 },
    { x: 28, z: 30, rx: 30, rz: 26, strength: 0.82 },
    { x: 24, z: -40, rx: 28, rz: 24, strength: 0.78 },
    { x: 18, z: 110, rx: 42, rz: 28, strength: 0.85 }
  ] satisfies OrganicBiomeBlob[],

  /**
   * Organic reddish desert / sandstone basins (west & high ridges)
   */
  redEarthBiomes: [
    { x: -116, z: -60, rx: 56, rz: 92, strength: 1.0 },
    { x: -108, z: 42, rx: 52, rz: 62, strength: 0.92 },
    { x: -50, z: -122, rx: 56, rz: 36, strength: 0.88 }
  ] satisfies OrganicBiomeBlob[],

  /**
   * Multi-elevation topographic zones: mesetas, lomas, valles y badenes
   */
  terrainFeatures: [
    // Meseta amplia Oeste (zona más elevada que el valle central)
    { x: -106, z: -18, rx: 68, rz: 82, delta: 4.8, type: 'plateau' },
    // Altiplano Norte
    { x: 6, z: -118, rx: 74, rz: 42, delta: 4.2, type: 'plateau' },
    // Colina suave interior NO
    { x: -42, z: -42, rx: 28, rz: 26, delta: 3.4, type: 'hill' },
    // Colina suave interior SO
    { x: -46, z: 32, rx: 26, rz: 24, delta: 2.8, type: 'hill' },
    // Lomas en el sureste interno
    { x: 28, z: 28, rx: 24, rz: 22, delta: 2.2, type: 'hill' },

    // Badenes en huellas principales
    { x: -10, z: 44, rx: 11, rz: 6.5, delta: -0.65, type: 'road_dip' },
    { x: -10, z: -52, rx: 11, rz: 6.5, delta: -0.65, type: 'road_dip' },
    { x: -50, z: -6, rx: 6.5, rz: 11, delta: -0.65, type: 'road_dip' },
    { x: 36, z: -6, rx: 6.5, rz: 11, delta: -0.65, type: 'road_dip' },

    // Depresiones / cauces secos naturales
    { x: 42, z: -42, rx: 18, rz: 16, delta: -1.65, type: 'dry_wash' },
    { x: -56, z: 108, rx: 18, rz: 15, delta: -1.5, type: 'dry_wash' },
    { x: 48, z: 82, rx: 16, rz: 14, delta: -1.3, type: 'dry_wash' }
  ] satisfies TerrainFeature[],

  ramps: [
    { x: -44, z: -42, angle: 0.45, w: 5.2, l: 7.4, h: 1.85 },
    { x: 26, z: -42, angle: -0.55, w: 5.2, l: 7.4, h: 1.85 },
    { x: -44, z: 34, angle: 0.75, w: 5.2, l: 7.4, h: 1.85 },
    { x: 26, z: 34, angle: -0.75, w: 5.2, l: 7.2, h: 1.8 },
    { x: -106, z: -68, angle: -0.35, w: 5.4, l: 7.8, h: 2.05 },
    // Epic jump ramp right off the North Summit!
    { x: -36, z: -115, angle: Math.PI, w: 5.6, l: 7.8, h: 2.1 }
  ] as ReadonlyArray<{ x: number; z: number; angle: number; w: number; l: number; h: number }>,

  ypfStation: {
    x: 24,
    z: 118
  },

  vineyard: {
    x: 88,
    z: 58,
    rows: 5,
    cols: 5
  },

  landmarks: {
    mushroomRock: { x: -124, z: -96 },
    redMesa: { x: -128, z: -30 },
    rockArch: { x: -106, z: -6 },
    bochasField: { x: -114, z: 26 },
    trexZone: { x: -114, z: -134 }
  },

  codyWaypoints: [
    [-10, 56], // South Avenue (open packed dirt trail)
    [5, -6], // East edge of central roundabout trail (clear of central algarrobo tree & mound)
    [-62, -6], // West Avenue (open trail)
    [-10, -84], // North Avenue / Circunvalación junction
    [66, -24], // East Circunvalación ring trail
    [82, 18], // East-South access trail toward the pier
    [32, 68], // South-East access trail
    [-78, 30], // West-South Circunvalación / access junction (open trail)
    [68, -110], // East Mirador summit (open approach side, clear of wooden deck)
    [-116, 91], // Southwest Mirador summit (open approach side, clear of wooden deck)
    [-36, -129] // North Mirador summit (open north approach side, clear of deck & jump ramp)
  ] as ReadonlyArray<readonly [number, number]>
} as const;
