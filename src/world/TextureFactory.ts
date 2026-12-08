import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
  /** Registers a callback fired when the external Poly Haven texture finishes loading */
  onUpgrade?: (cb: (map: THREE.Texture, normalMap: THREE.Texture | null) => void) => void;
}

export interface TextureFactoryOptions {
  anisotropy?: number;
  useNormalMaps?: boolean;
}

export type TextureKind = 'dirt' | 'red_earth' | 'asphalt' | 'grass' | 'mountain' | 'wood' | 'water';

const EXTERNAL_SLOTS: Partial<Record<TextureKind, { diff: string; nor: string }>> = {
  dirt: { diff: '/textures/dirt_diff.jpg', nor: '/textures/dirt_nor.jpg' },
  red_earth: { diff: '/textures/red_earth_diff.jpg', nor: '/textures/red_earth_nor.jpg' },
  grass: { diff: '/textures/grass_diff.jpg', nor: '/textures/grass_nor.jpg' },
  mountain: { diff: '/textures/mountain_diff.jpg', nor: '/textures/mountain_nor.jpg' },
  wood: { diff: '/textures/wood_diff.jpg', nor: '/textures/wood_nor.jpg' }
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function configureTex(
  tex: THREE.Texture,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number
): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads CC0 Poly Haven 1K PBR textures (from public/textures/) with instant procedural
 * CanvasTexture fallback and mobile quality scaling (configurable anisotropy & normal maps).
 */
export class TextureFactory {
  private loader = new THREE.TextureLoader();
  private cache = new Map<TextureKind, PBRTextureSet>();
  private upgradeCallbacks = new Map<TextureKind, Array<(map: THREE.Texture, nor: THREE.Texture | null) => void>>();
  private readonly anisotropy: number;
  private readonly useNormalMaps: boolean;

  constructor(options?: TextureFactoryOptions) {
    this.anisotropy = options?.anisotropy ?? 4;
    this.useNormalMaps = options?.useNormalMaps ?? true;
  }

  getSet(kind: TextureKind): PBRTextureSet {
    const cached = this.cache.get(kind);
    if (cached) return cached;

    const fallback = this.createProceduralFallback(kind);
    const callbacks: Array<(map: THREE.Texture, nor: THREE.Texture | null) => void> = [];
    this.upgradeCallbacks.set(kind, callbacks);

    const set: PBRTextureSet = {
      map: fallback.map,
      normalMap: this.useNormalMaps ? fallback.normalMap : null,
      onUpgrade: (cb) => {
        callbacks.push(cb);
      }
    };
    this.cache.set(kind, set);

    const external = EXTERNAL_SLOTS[kind];
    if (external) {
      let loadedDiff: THREE.Texture | null = null;
      let loadedNor: THREE.Texture | null = null;

      const tryNotify = () => {
        const currentMap = loadedDiff ?? set.map;
        const currentNor = this.useNormalMaps ? (loadedNor ?? set.normalMap) : null;
        currentMap.repeat.copy(set.map.repeat);
        if (currentNor && set.normalMap) {
          currentNor.repeat.copy(set.normalMap.repeat);
        }
        set.map = currentMap;
        set.normalMap = currentNor;
        for (const cb of callbacks) {
          cb(currentMap, currentNor);
        }
      };

      this.loader.load(
        external.diff,
        (tex) => {
          configureTex(tex, set.map.repeat.x, set.map.repeat.y, true, this.anisotropy);
          loadedDiff = tex;
          tryNotify();
        },
        undefined,
        () => {}
      );

      if (this.useNormalMaps) {
        this.loader.load(
          external.nor,
          (tex) => {
            configureTex(
              tex,
              set.normalMap?.repeat.x ?? set.map.repeat.x,
              set.normalMap?.repeat.y ?? set.map.repeat.y,
              false,
              this.anisotropy
            );
            loadedNor = tex;
            tryNotify();
          },
          undefined,
          () => {}
        );
      }
    }

    return set;
  }

  applyToMaterial(
    mat: THREE.MeshStandardMaterial,
    kind: TextureKind,
    repeatX = 1,
    repeatY = 1,
    normalScale = 0.6
  ): PBRTextureSet {
    const set = this.getSet(kind);
    set.map.repeat.set(repeatX, repeatY);
    mat.map = set.map;

    if (this.useNormalMaps && set.normalMap) {
      set.normalMap.repeat.set(repeatX, repeatY);
      mat.normalMap = set.normalMap;
      mat.normalScale = new THREE.Vector2(normalScale, normalScale);
    } else {
      mat.normalMap = null;
    }
    mat.needsUpdate = true;

    set.onUpgrade?.((newMap, newNor) => {
      newMap.repeat.set(repeatX, repeatY);
      mat.map = newMap;
      if (this.useNormalMaps && newNor) {
        newNor.repeat.set(repeatX, repeatY);
        mat.normalMap = newNor;
      }
      mat.needsUpdate = true;
    });

    return set;
  }

  private createProceduralFallback(kind: TextureKind): {
    map: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture | null;
  } {
    const size = 256;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = colorCanvas.height = size;
    const ctx = colorCanvas.getContext('2d')!;

    let normalCanvas: HTMLCanvasElement | null = null;
    let nCtx: CanvasRenderingContext2D | null = null;
    if (this.useNormalMaps) {
      normalCanvas = document.createElement('canvas');
      normalCanvas.width = normalCanvas.height = size;
      nCtx = normalCanvas.getContext('2d')!;
      nCtx.fillStyle = 'rgb(128, 128, 255)';
      nCtx.fillRect(0, 0, size, size);
    }

    const rand = mulberry32(kind.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 13));

    if (kind === 'dirt') {
      ctx.fillStyle = '#cf8542';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(160, 88, 28, 0.28)' : 'rgba(245, 200, 120, 0.2)';
        ctx.fillRect(rand() * size, rand() * size, 3, 3);
      }
    } else if (kind === 'red_earth') {
      ctx.fillStyle = '#b45a33';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(124, 45, 18, 0.34)' : 'rgba(217, 119, 6, 0.24)';
        ctx.fillRect(rand() * size, rand() * size, 4, 3);
      }
    } else if (kind === 'asphalt') {
      ctx.fillStyle = '#252f3f';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 1000; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(15, 23, 42, 0.38)' : 'rgba(148, 163, 184, 0.2)';
        ctx.fillRect(rand() * size, rand() * size, 2, 2);
      }
    } else if (kind === 'grass') {
      ctx.fillStyle = '#3b7a38';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 1000; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(74, 150, 62, 0.38)' : 'rgba(28, 84, 38, 0.35)';
        ctx.fillRect(rand() * size, rand() * size, 2, 4);
      }
    } else if (kind === 'mountain') {
      ctx.fillStyle = '#8b4b25';
      ctx.fillRect(0, 0, size, size);
      for (let s = 0; s < 16; s++) {
        ctx.strokeStyle = s % 2 === 0 ? 'rgba(65, 28, 10, 0.42)' : 'rgba(190, 110, 50, 0.3)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, s * 16);
        ctx.lineTo(size, s * 16 + 8);
        ctx.stroke();
      }
    } else if (kind === 'wood') {
      ctx.fillStyle = '#8c552b';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 32) {
        ctx.fillStyle = '#432512';
        ctx.fillRect(0, y, size, 2);
      }
    } else if (kind === 'water') {
      ctx.fillStyle = '#06b6d4';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 140; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 12 + rand() * 28;
        const ry = 3 + rand() * 6;
        ctx.fillStyle = rand() > 0.45 ? 'rgba(125, 232, 249, 0.25)' : 'rgba(8, 145, 178, 0.25)';
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        if (nCtx) {
          nCtx.fillStyle = rand() > 0.5 ? 'rgba(155, 138, 255, 0.45)' : 'rgba(102, 118, 255, 0.45)';
          nCtx.beginPath();
          nCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
          nCtx.fill();
        }
      }
    }

    const map = configureTex(
      new THREE.CanvasTexture(colorCanvas),
      1,
      1,
      true,
      this.anisotropy
    ) as THREE.CanvasTexture;
    const normalMap = normalCanvas
      ? (configureTex(new THREE.CanvasTexture(normalCanvas), 1, 1, false, this.anisotropy) as THREE.CanvasTexture)
      : null;
    return { map, normalMap };
  }
}
