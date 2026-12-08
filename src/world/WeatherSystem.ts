import * as THREE from 'three';
import { COPY } from '../config/copy';
import { PHYSICS_CONFIG } from '../config/physics.config';
import type { AudioManager } from '../core/AudioManager';
import type { Engine } from '../core/Engine';
import type { EventBus } from '../core/EventBus';
import type { GameState, TimeOfDay } from '../core/GameState';
import type { ParticleSystem } from '../entities/ParticleSystem';

export class WeatherSystem {
  private nextGustTimer = 18;
  private gustRemaining = 0;
  private dustSpawnTimer = 0;
  private lastAppliedTimeOfDay: TimeOfDay = 'day';
  private lastAppliedZonda = 0;

  constructor(
    private engine: Engine,
    private state: GameState,
    private particles: ParticleSystem,
    private audio: AudioManager,
    private events: EventBus
  ) {
    this.engine.setTimeOfDay(this.state.timeOfDay, 0);
    this.lastAppliedTimeOfDay = this.state.timeOfDay;
  }

  setTimeOfDay(mode: TimeOfDay, announce = false): TimeOfDay {
    this.state.timeOfDay = mode;
    this.engine.setTimeOfDay(mode, this.state.zonda.intensity);
    this.lastAppliedTimeOfDay = mode;
    this.lastAppliedZonda = this.state.zonda.intensity;
    this.events.emit('timeOfDay:changed', { mode });

    if (announce) {
      if (mode === 'night') {
        this.events.emit('toast:show', { message: COPY.toasts.timeNight, accent: 'cyan' });
      } else if (mode === 'sunset') {
        this.events.emit('toast:show', { message: COPY.toasts.timeSunset, accent: 'amber' });
      } else {
        this.events.emit('toast:show', { message: COPY.toasts.timeDay, accent: 'amber' });
      }
    }
    return this.state.timeOfDay;
  }

  toggleTimeOfDay(): TimeOfDay {
    const next: TimeOfDay = this.state.timeOfDay === 'day' ? 'sunset' : 'day';
    return this.setTimeOfDay(next, true);
  }

  toggleNightDev(): TimeOfDay {
    const next: TimeOfDay = this.state.timeOfDay === 'night' ? 'day' : 'night';
    return this.setTimeOfDay(next, true);
  }

  update(dt: number): void {
    if (!this.state.started) {
      this.audio.updateWind(0, false);
      return;
    }

    if (this.state.started && !this.state.nightTriggered && this.state.elapsedTime >= 300) {
      this.state.nightTriggered = true;
      this.setTimeOfDay('night', true);
    } else if (this.state.timeOfDay !== this.lastAppliedTimeOfDay) {
      this.setTimeOfDay(this.state.timeOfDay, false);
    }

    const zCfg = PHYSICS_CONFIG.zonda;
    if (this.gustRemaining > 0) {
      this.gustRemaining -= dt;
      if (this.gustRemaining <= 0) {
        this.state.zonda.active = false;
        this.nextGustTimer = zCfg.minInterval + Math.random() * (zCfg.maxInterval - zCfg.minInterval);
        this.events.emit('zonda:changed', {
          active: false,
          dirX: this.state.zonda.dirX,
          dirZ: this.state.zonda.dirZ
        });
        this.events.emit('toast:show', { message: COPY.toasts.zondaEnd, accent: 'cyan' });
      }
    } else {
      this.nextGustTimer -= dt;
      if (this.nextGustTimer <= 0) {
        // Zonda typically blows from the west/northwest down from the mountains
        const angle = -0.35 + (Math.random() - 0.5) * 0.7;
        this.state.zonda.dirX = Math.cos(angle);
        this.state.zonda.dirZ = Math.sin(angle);
        this.state.zonda.active = true;
        this.gustRemaining = zCfg.minDuration + Math.random() * (zCfg.maxDuration - zCfg.minDuration);
        this.events.emit('zonda:changed', {
          active: true,
          dirX: this.state.zonda.dirX,
          dirZ: this.state.zonda.dirZ
        });
        this.events.emit('toast:show', { message: COPY.toasts.zondaStart, accent: 'amber' });
      }
    }

    const targetIntensity = this.state.zonda.active ? 1 : 0;
    this.state.zonda.intensity += (targetIntensity - this.state.zonda.intensity) * Math.min(1, dt * 1.4);

    if (this.state.zonda.intensity > 0.01 || this.lastAppliedZonda > 0.01) {
      const z = this.state.zonda.intensity > 0.01 ? this.state.zonda.intensity : 0;
      this.engine.setTimeOfDay(this.state.timeOfDay, z);
      this.lastAppliedZonda = z;
    }

    this.audio.updateWind(this.state.zonda.intensity, this.state.started);

    // Spawn warm blowing sand streaks across the player's view during Zonda
    if (this.state.zonda.intensity > 0.15) {
      this.dustSpawnTimer += dt;
      const interval = this.engine.quality.isMobile ? 0.11 : 0.055;
      if (this.dustSpawnTimer >= interval) {
        this.dustSpawnTimer = 0;
        const bp = this.state.bike.pos;
        const origin = new THREE.Vector3(
          bp.x - this.state.zonda.dirX * 16 + (Math.random() - 0.5) * 28,
          bp.y + 0.5 + Math.random() * 4.5,
          bp.z - this.state.zonda.dirZ * 16 + (Math.random() - 0.5) * 28
        );
        const windVel = new THREE.Vector3(
          this.state.zonda.dirX * 26,
          0.4 + Math.random() * 1.4,
          this.state.zonda.dirZ * 26
        );
        this.particles.spawnDust(origin, Math.random() > 0.4 ? 0xf59e0b : 0xfde68a, windVel, 0.9);
      }
    }
  }
}
