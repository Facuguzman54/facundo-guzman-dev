export interface StaticAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export interface DynamicOBB {
  x: number;
  z: number;
  heading: number;
  halfW: number;
  halfD: number;
  topY: number;
  tag?: 'truck' | 'trailer' | 'bike' | 'sign';
}

export interface RampData {
  x: number;
  z: number;
  baseH: number;
  dirAngle: number;
  width: number;
  length: number;
  height: number;
  slopeAngle: number;
  cos: number;
  sin: number;
}

export interface RoadSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export function normalizeAngle(a: number): number {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const c1 = vx * wx + vz * wz;
  if (c1 <= 0) return wx * wx + wz * wz;
  const c2 = vx * vx + vz * vz;
  if (c2 <= c1) {
    const dx = px - bx;
    const dz = pz - bz;
    return dx * dx + dz * dz;
  }
  const t = c1 / c2;
  const projX = ax + t * vx;
  const projZ = az + t * vz;
  const dx = px - projX;
  const dz = pz - projZ;
  return dx * dx + dz * dz;
}

export function resolveCircleOBB(
  pos: { x: number; z: number },
  radius: number,
  obb: DynamicOBB
): { hit: boolean; nx: number; nz: number } {
  const dx = pos.x - obb.x;
  const dz = pos.z - obb.z;
  const cos = Math.cos(-obb.heading);
  const sin = Math.sin(-obb.heading);

  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;

  const closestX = Math.max(-obb.halfW, Math.min(localX, obb.halfW));
  const closestZ = Math.max(-obb.halfD, Math.min(localZ, obb.halfD));

  const distX = localX - closestX;
  const distZ = localZ - closestZ;
  const distSq = distX * distX + distZ * distZ;

  if (distSq < radius * radius) {
    const dist = Math.sqrt(distSq) || 0.001;
    const overlap = radius - dist;
    const pushLocalX = (distX / dist) * overlap;
    const pushLocalZ = (distZ / dist) * overlap;

    const invCos = Math.cos(obb.heading);
    const invSin = Math.sin(obb.heading);
    const worldPushX = pushLocalX * invCos - pushLocalZ * invSin;
    const worldPushZ = pushLocalX * invSin + pushLocalZ * invCos;

    pos.x += worldPushX;
    pos.z += worldPushZ;

    const normLen = Math.hypot(worldPushX, worldPushZ) || 1;
    return { hit: true, nx: worldPushX / normLen, nz: worldPushZ / normLen };
  }
  return { hit: false, nx: 0, nz: 0 };
}

/**
 * Spatial hash grid so static AABB queries stay O(1) even as the map grows large.
 */
export class CollisionWorld {
  readonly staticBoxes: StaticAABB[] = [];
  readonly dynamicOBBs: DynamicOBB[] = [];
  readonly ramps: RampData[] = [];

  private readonly cellSize = 24;
  private grid = new Map<string, StaticAABB[]>();

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  addStaticBox(box: StaticAABB): void {
    this.staticBoxes.push(box);
    const minCX = Math.floor(box.minX / this.cellSize);
    const maxCX = Math.floor(box.maxX / this.cellSize);
    const minCZ = Math.floor(box.minZ / this.cellSize);
    const maxCZ = Math.floor(box.maxZ / this.cellSize);
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        let bucket = this.grid.get(k);
        if (!bucket) {
          bucket = [];
          this.grid.set(k, bucket);
        }
        bucket.push(box);
      }
    }
  }

  queryStaticNear(x: number, z: number, radius: number): StaticAABB[] {
    const minCX = Math.floor((x - radius) / this.cellSize);
    const maxCX = Math.floor((x + radius) / this.cellSize);
    const minCZ = Math.floor((z - radius) / this.cellSize);
    const maxCZ = Math.floor((z + radius) / this.cellSize);

    if (minCX === maxCX && minCZ === maxCZ) {
      return this.grid.get(this.key(minCX, minCZ)) ?? [];
    }

    const result: StaticAABB[] = [];
    const seen = new Set<StaticAABB>();
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const bucket = this.grid.get(this.key(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const box = bucket[i];
          if (!seen.has(box)) {
            seen.add(box);
            result.push(box);
          }
        }
      }
    }
    return result;
  }

  addDynamicOBB(obb: DynamicOBB): void {
    this.dynamicOBBs.push(obb);
  }

  addRamp(ramp: RampData): void {
    this.ramps.push(ramp);
  }

  isSpotClear(x: number, z: number, radius: number, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean {
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
      return false;
    }

    const nearby = this.queryStaticNear(x, z, radius + 1);
    for (let i = 0; i < nearby.length; i++) {
      const box = nearby[i];
      if (x + radius > box.minX && x - radius < box.maxX && z + radius > box.minZ && z - radius < box.maxZ) {
        return false;
      }
    }

    for (let i = 0; i < this.dynamicOBBs.length; i++) {
      const obb = this.dynamicOBBs[i];
      const dist = Math.hypot(x - obb.x, z - obb.z);
      if (dist < Math.max(obb.halfW, obb.halfD) + radius + 1.5) {
        return false;
      }
    }

    return true;
  }
}
