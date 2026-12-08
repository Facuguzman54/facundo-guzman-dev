import type * as THREE from 'three';
import { WORLD_CONFIG } from '../config/world.config';
import type { MinimapRoadPath } from '../world/RoadNetwork';

/**
 * Pre-renders the static map background (water, pier, mountain contours, and all dirt trails)
 * once onto an offscreen canvas, then updates only the 3 dynamic markers at ~16 FPS.
 */
export class Minimap {
  private ctx: CanvasRenderingContext2D | null = null;
  private staticLayer: HTMLCanvasElement | null = null;
  private width = 108;
  private height = 108;
  private lastRenderTime = -1000;
  private readonly minIntervalMs = 60;

  constructor(private roadPaths: MinimapRoadPath[]) {
    const canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
    if (canvas) {
      this.width = canvas.width;
      this.height = canvas.height;
      this.ctx = canvas.getContext('2d');
      this.bakeStaticLayer();
    }
  }

  private toMap(x: number, z: number): [number, number] {
    const b = WORLD_CONFIG.playableBounds;
    const nx = (x - (b.minX - 10)) / (b.maxX + 40 - (b.minX - 10));
    const nz = (z - (b.minZ - 10)) / (b.maxZ + 12 - (b.minZ - 10));
    return [nx * this.width, nz * this.height];
  }

  private bakeStaticLayer(): void {
    const off = document.createElement('canvas');
    off.width = this.width;
    off.height = this.height;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    // Dark map base
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, this.width, this.height);

    // Eastern water edge
    const [waterX] = this.toMap(WORLD_CONFIG.water.wallX, 0);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.35)';
    ctx.fillRect(waterX, 0, this.width - waterX, this.height);

    // Pier line
    const p = WORLD_CONFIG.water.pier;
    const [px1, py1] = this.toMap(p.x, p.z);
    const [px2, py2] = this.toMap(p.x + p.length, p.z);
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(px1, py1);
    ctx.lineTo(px2, py2);
    ctx.stroke();

    // Topographic contour rings for the 3 climbable mountains
    for (const m of WORLD_CONFIG.climbableMountains) {
      const [mx, my] = this.toMap(m.x, m.z);
      ctx.fillStyle = 'rgba(180, 115, 65, 0.25)';
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Dirt trails (huellas de tierra)
    const drawOrder: Array<MinimapRoadPath['kind']> = ['mountain_trail', 'avenue', 'access', 'roundabout', 'ring'];
    for (const kind of drawOrder) {
      for (const path of this.roadPaths) {
        if (path.kind !== kind || path.points.length < 2) continue;
        ctx.strokeStyle =
          kind === 'ring'
            ? 'rgba(230, 178, 118, 0.78)'
            : kind === 'mountain_trail'
            ? 'rgba(245, 158, 11, 0.55)'
            : kind === 'roundabout'
            ? 'rgba(217, 165, 108, 0.7)'
            : kind === 'access'
            ? 'rgba(196, 148, 98, 0.5)'
            : 'rgba(205, 158, 108, 0.6)';
        ctx.lineWidth = kind === 'ring' ? 3.0 : kind === 'access' || kind === 'mountain_trail' ? 1.5 : 2.0;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(path.points.length / 40));
        for (let i = 0; i < path.points.length; i += step) {
          const [rx, ry] = this.toMap(path.points[i].x, path.points[i].z);
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        if (path.closed) {
          ctx.closePath();
        } else {
          const last = path.points[path.points.length - 1];
          const [lx, ly] = this.toMap(last.x, last.z);
          ctx.lineTo(lx, ly);
        }
        ctx.stroke();
      }
    }

    this.staticLayer = off;
  }

  render(
    bikePos: THREE.Vector3,
    bikeHeading: number,
    codyPos: THREE.Vector3,
    truckPos: THREE.Vector3,
    truckChasing: boolean,
    now = performance.now()
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (now - this.lastRenderTime < this.minIntervalMs) return;
    this.lastRenderTime = now;

    if (this.staticLayer) {
      ctx.drawImage(this.staticLayer, 0, 0);
    } else {
      ctx.clearRect(0, 0, this.width, this.height);
    }

    // Truck dot
    const [tx, ty] = this.toMap(truckPos.x, truckPos.z);
    ctx.fillStyle = truckChasing ? '#ef4444' : '#22c55e';
    ctx.beginPath();
    ctx.arc(tx, ty, truckChasing ? 3.6 : 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Cody dot
    const [cx, cy] = this.toMap(codyPos.x, codyPos.z);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.0, 0, Math.PI * 2);
    ctx.fill();

    // Player arrow
    const [bx, by] = this.toMap(bikePos.x, bikePos.z);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-bikeHeading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -4.8);
    ctx.lineTo(3.4, 3.8);
    ctx.lineTo(-3.4, 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
