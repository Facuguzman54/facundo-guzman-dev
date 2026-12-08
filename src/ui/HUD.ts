import type * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG, type SurfaceType } from '../config/physics.config';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';

export function formatTime(seconds: number): string {
  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(Math.floor(seconds % 60)).padStart(2, '0');
  return `${mins}:${secs}`;
}

export class HUD {
  private elCatches = document.getElementById('hud-catches')!;
  private elScore = document.getElementById('hud-score')!;
  private elTimer = document.getElementById('hud-timer')!;
  private elSecrets = document.getElementById('hud-secrets')!;
  private elSurfaceLabel = document.getElementById('surface-label')!;
  private elSurfaceDot = document.getElementById('surface-dot')!;
  private elSpeed = document.getElementById('hud-speed')!;
  private elShield = document.getElementById('hud-shield')!;
  private elZonda = document.getElementById('hud-zonda')!;
  private elZondaOverlay = document.getElementById('zonda-overlay')!;
  private elToast = document.getElementById('hud-toast')!;
  private elCompassArrow = document.getElementById('compass-arrow')!;
  private elCompassDist = document.getElementById('compass-dist')!;
  private elAudioIcon = document.getElementById('audio-icon')!;
  private elTimeIcon: HTMLElement | null = document.getElementById('time-icon');
  private elCameraIcon = document.getElementById('camera-icon')!;

  private lastSurface: SurfaceType | null = null;
  private lastTimerStr = '';
  private lastSpeedStr = '';
  private lastShieldVisible = false;
  private lastCompassDist = '';
  private lastCompassDeg = -9999;
  private toastTimeout: number | undefined;

  constructor(private state: GameState, private events: EventBus) {
    document.title = COPY.pageTitle;
    const sig = document.getElementById('brand-signature');
    if (sig) sig.textContent = COPY.signature;

    this.elToast.textContent = COPY.hud.initialToast;
    this.syncCounters();
    this.bindEvents();
  }

  private bindEvents(): void {
    this.events.on('score:add', ({ points, message }) => {
      this.state.score += points;
      this.elScore.textContent = String(this.state.score);
      if (message) this.showToast(message, 'amber');
    });

    this.events.on('toast:show', ({ message, accent }) => {
      this.showToast(message, accent ?? 'amber');
    });

    this.events.on('cody:caught', ({ catches, total }) => {
      this.elCatches.textContent = `${catches} / ${total}`;
    });

    this.events.on('secret:found', ({ count, total }) => {
      this.elSecrets.textContent = `${count} / ${total}`;
    });

    this.events.on('zonda:changed', ({ active }) => {
      this.elZonda.classList.toggle('hidden', !active);
      this.elZondaOverlay.style.opacity = active ? '1' : '0';
    });

    this.events.on('timeOfDay:changed', ({ mode }) => {
      if (this.elTimeIcon) {
        this.elTimeIcon.textContent = mode === 'night' ? '🌙' : mode === 'sunset' ? '🌅' : '☀️';
      }
    });

    this.events.on('camera:changed', ({ mode }) => {
      this.elCameraIcon.textContent = mode === 'first-person' ? '🏍️' : '🎥';
    });
  }

  setMutedVisual(muted: boolean): void {
    this.elAudioIcon.textContent = muted ? '🔇' : '🔊';
  }

  syncCounters(): void {
    this.elCatches.textContent = `${this.state.catches} / ${this.state.totalCatches}`;
    this.elScore.textContent = String(this.state.score);
    this.elTimer.textContent = formatTime(this.state.elapsedTime);
    this.elSecrets.textContent = `${this.state.foundSecrets.size} / ${this.state.totalSecrets}`;
  }

  showToast(message: string, accent: 'amber' | 'cyan' | 'rose' | 'fuchsia' = 'amber'): void {
    this.elToast.textContent = message;
    this.elToast.classList.remove('border-amber-500', 'border-cyan-400', 'border-rose-500', 'border-fuchsia-400');
    const borderClass =
      accent === 'cyan'
        ? 'border-cyan-400'
        : accent === 'rose'
        ? 'border-rose-500'
        : accent === 'fuchsia'
        ? 'border-fuchsia-400'
        : 'border-amber-500';
    this.elToast.classList.add(borderClass);

    window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.elToast.classList.remove('border-cyan-400', 'border-rose-500', 'border-fuchsia-400');
      this.elToast.classList.add('border-amber-500');
    }, 2800);
  }

  update(codyPos: THREE.Vector3, distToCody: number): void {
    const timerStr = formatTime(this.state.elapsedTime);
    if (timerStr !== this.lastTimerStr) {
      this.lastTimerStr = timerStr;
      this.elTimer.textContent = timerStr;
    }

    const alt = Math.max(0, Math.round(this.state.bike.pos.y));
    const speedStr =
      alt >= 3 ? `${this.state.bike.speedKmh} km/h • +${alt}m` : `${this.state.bike.speedKmh} km/h`;
    if (speedStr !== this.lastSpeedStr) {
      this.lastSpeedStr = speedStr;
      this.elSpeed.textContent = speedStr;
    }

    const shieldVisible = this.state.bike.shieldTimer > 0;
    if (shieldVisible !== this.lastShieldVisible) {
      this.lastShieldVisible = shieldVisible;
      this.elShield.classList.toggle('hidden', !shieldVisible);
    }

    if (this.lastSurface !== this.state.currentSurface) {
      this.lastSurface = this.state.currentSurface;
      const cfg = PHYSICS_CONFIG.surfaces[this.state.currentSurface];
      this.elSurfaceLabel.textContent = cfg.label;
      this.elSurfaceDot.className = `w-2 h-2 rounded-full ${cfg.dotColor}`;
    }

    // Compass pointing to Cody (only touch DOM when angle or meter changes)
    const dx = codyPos.x - this.state.bike.pos.x;
    const dz = codyPos.z - this.state.bike.pos.z;
    let screenAngle: number;
    if (this.state.cameraMode === 'first-person') {
      const h = this.state.bike.heading;
      const forwardDot = dx * -Math.sin(h) + dz * -Math.cos(h);
      const rightDot = dx * Math.cos(h) + dz * -Math.sin(h);
      screenAngle = Math.atan2(-forwardDot, rightDot);
    } else {
      const worldAngle = Math.atan2(dz, dx);
      screenAngle = worldAngle - Math.PI / 4;
    }
    const compassDeg = Math.round((screenAngle * 180) / Math.PI);
    if (compassDeg !== this.lastCompassDeg) {
      this.lastCompassDeg = compassDeg;
      this.elCompassArrow.style.transform = `rotate(${compassDeg}deg)`;
    }

    const distStr = `${COPY.hud.codyCompassPrefix} ${Math.round(distToCody)}m`;
    if (distStr !== this.lastCompassDist) {
      this.lastCompassDist = distStr;
      this.elCompassDist.textContent = distStr;
    }
  }
}
