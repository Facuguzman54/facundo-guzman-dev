/// <reference types="vite/client" />
import './styles/main.css';
import { COPY } from './config/copy';
import { AudioManager } from './core/AudioManager';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameState } from './core/GameState';
import { BikeEntity } from './entities/Bike';
import { CodyAI } from './entities/CodyAI';
import { Destructibles } from './entities/Destructibles';
import { EasterEggs } from './entities/EasterEggs';
import { ParticleSystem } from './entities/ParticleSystem';
import { TomatoTruck } from './entities/TomatoTruck';
import { InputManager } from './input/InputManager';
import { CollisionWorld } from './physics/CollisionTypes';
import { VehiclePhysics } from './physics/VehiclePhysics';
import { LeaderboardService } from './services/LeaderboardService';
import { HUD } from './ui/HUD';
import { Minimap } from './ui/Minimap';
import { bindInstantTap, Modals } from './ui/Modals';
import { FloraInstanced } from './world/FloraInstanced';
import { Landmarks } from './world/Landmarks';
import { RoadNetwork } from './world/RoadNetwork';
import { Terrain } from './world/Terrain';
import { TextureFactory } from './world/TextureFactory';
import { WeatherSystem } from './world/WeatherSystem';

const FS_ENTER_PATH = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5';
const FS_EXIT_PATH = 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5';

type FullscreenElementExt = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocumentExt = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

function isFullscreenSupported(): boolean {
  const doc = document as FullscreenDocumentExt;
  const root = document.documentElement as FullscreenElementExt;
  const hasRequest =
    typeof root.requestFullscreen === 'function' ||
    typeof root.webkitRequestFullscreen === 'function';
  if (!hasRequest) return false;
  if (typeof doc.fullscreenEnabled === 'boolean') return doc.fullscreenEnabled;
  if (typeof doc.webkitFullscreenEnabled === 'boolean') return doc.webkitFullscreenEnabled;
  return true;
}

function getFullscreenElement(): Element | null {
  const doc = document as FullscreenDocumentExt;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isTouchMobileDevice(): boolean {
  return (
    (window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
    navigator.maxTouchPoints > 0
  );
}

function requestFullscreenSafe(): void {
  if (!isFullscreenSupported() || getFullscreenElement()) return;
  const root = document.documentElement as FullscreenElementExt;
  try {
    const req = root.requestFullscreen
      ? root.requestFullscreen({ navigationUI: 'hide' })
      : root.webkitRequestFullscreen?.();
    if (req && typeof req.catch === 'function') {
      req.catch(() => {
        if (root.requestFullscreen) {
          try {
            const fallback = root.requestFullscreen();
            if (fallback && typeof fallback.catch === 'function') {
              fallback.catch(() => {});
            }
          } catch {
            // Ignore browser fullscreen rejection
          }
        }
      });
    }
  } catch {
    try {
      const fallback = root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.();
      if (fallback && typeof fallback.catch === 'function') {
        fallback.catch(() => {});
      }
    } catch {
      // Ignore browser fullscreen rejection
    }
  }
}

function exitFullscreenSafe(): void {
  const doc = document as FullscreenDocumentExt;
  try {
    const res = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {
    // Ignore browser fullscreen exit error
  }
}

function toggleFullscreen(): void {
  if (!isFullscreenSupported()) return;
  if (getFullscreenElement()) {
    exitFullscreenSafe();
  } else {
    requestFullscreenSafe();
  }
}

function hideLoader(): void {
  const loader = document.getElementById('app-loader');
  if (!loader || loader.classList.contains('fade-out')) return;
  loader.classList.add('fade-out');
  window.setTimeout(() => loader.remove(), 380);
}

function showFallbackError(message: string): void {
  hideLoader();
  const fb = document.getElementById('error-fallback');
  const msg = document.getElementById('error-fallback-msg');
  if (msg) msg.textContent = message;
  if (fb) {
    fb.classList.remove('hidden');
    fb.classList.add('flex');
  }
}

function bootstrap(): void {
  document.getElementById('btn-retry-error')?.addEventListener('click', () => window.location.reload());

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    showFallbackError('No se encontró el lienzo principal.');
    return;
  }

  try {
    const events = new EventBus();
    const state = new GameState();
    const audio = new AudioManager();
    const engine = new Engine(canvas);
    const collisions = new CollisionWorld();
    const textures = new TextureFactory({
      anisotropy: engine.quality.anisotropy,
      useNormalMaps: engine.quality.useNormalMaps
    });

    // Build dirt-trail network first so Terrain bakes all packed trails & tire ruts into its splat-map
    const terrain = new Terrain(engine.scene, textures, collisions, engine.quality);
    const road = new RoadNetwork(engine.scene, terrain, collisions);
    road.build();
    terrain.build(road);

    const landmarks = new Landmarks(engine.scene, terrain, collisions, textures);
    landmarks.build();

    const flora = new FloraInstanced(engine.scene, terrain, road, collisions);
    flora.build();

    // Entities & systems
    const particles = new ParticleSystem(
      engine.scene,
      terrain,
      engine.quality.maxDustParticles,
      engine.quality.shadowsEnabled && !engine.quality.isMobile
    );
    const bike = new BikeEntity(engine.scene, state, terrain, collisions, audio, events);
    const truck = new TomatoTruck(engine.scene, state, terrain, collisions, audio, events, road.ringCurve);
    const cody = new CodyAI(engine.scene, state, terrain, collisions, particles, audio, events);
    const destructibles = new Destructibles(engine.scene, state, terrain, road, particles, audio, events);
    const easterEggs = new EasterEggs(engine.scene, state, terrain, particles, audio, events);
    const weather = new WeatherSystem(engine, state, particles, audio, events);
    const physics = new VehiclePhysics(state, bike, truck, terrain, road, collisions, particles, audio, events);

    // Remove manual time-of-day toggle button in production before HUD binds
    const timeBtn = document.getElementById('btn-toggle-time');
    if (!import.meta.env.DEV) {
      timeBtn?.remove();
    }

    // UI & Services
    const leaderboard = new LeaderboardService();
    const hud = new HUD(state, events);
    const minimap = new Minimap(road.minimapPaths);

    // Position bike & camera cleanly on spawn (default first-person)
    state.bike.pos.y = terrain.getHeight(state.bike.pos.x, state.bike.pos.z);
    bike.group.position.copy(state.bike.pos);
    bike.group.rotation.y = state.bike.heading;
    engine.setCameraMode(state.cameraMode);
    bike.setFirstPersonMode(state.cameraMode === 'first-person');
    events.emit('camera:changed', { mode: state.cameraMode });
    engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, 0, true);

    const toggleMute = () => {
      const muted = audio.toggleMute();
      hud.setMutedVisual(muted);
    };

    events.on('timeOfDay:changed', ({ mode }) => {
      bike.setHeadlightEnabled(mode === 'sunset' || mode === 'night');
    });

    events.on('truck:chaseChanged', ({ chasing }) => {
      if (chasing && !state.missionCompleted) {
        audio.startChaseMusic();
      } else {
        audio.stopChaseMusic();
      }
    });

    events.on('mission:completed', () => {
      audio.stopChaseMusic();
    });

    const toggleCamera = () => {
      const next = state.cameraMode === 'isometric' ? 'first-person' : 'isometric';
      state.cameraMode = next;
      engine.setCameraMode(next);
      bike.setFirstPersonMode(next === 'first-person');
      engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, 0, true);
      events.emit('camera:changed', { mode: next });
      events.emit('toast:show', {
        message: next === 'first-person' ? COPY.toasts.cameraFirstPerson : COPY.toasts.cameraIsometric,
        accent: 'cyan'
      });
    };

    const startNewRun = () => {
      const spawnY = terrain.getHeight(state.bike.pos.x, state.bike.pos.z);
      state.resetRun(spawnY);
      audio.stopChaseMusic();
      weather.setTimeOfDay('day', false);
      bike.reattachRagdoll(false);
      bike.setFirstPersonMode(state.cameraMode === 'first-person');
      cody.reset();
      truck.reset();
      hud.syncCounters();
      hud.showToast(COPY.hud.initialToast, 'amber');
      engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, 0, true);
    };

    new Modals(state, leaderboard, audio, events, {
      onStartGame: () => {
        state.started = true;
        if (isTouchMobileDevice()) {
          requestFullscreenSafe();
        }
      },
      onNewRun: startNewRun,
      onContinueExploring: () => audio.stopChaseMusic()
    });

    const input = new InputManager({
      onJump: () => physics.triggerJump(),
      onReset: () => bike.resetPosition(),
      onToggleMute: toggleMute,
      onToggleTime: import.meta.env.DEV ? () => { weather.toggleTimeOfDay(); } : undefined,
      onToggleCamera: toggleCamera,
      onToggleNightDev: import.meta.env.DEV ? () => { weather.toggleNightDev(); } : undefined
    });

    bindInstantTap(document.getElementById('btn-reset-bike'), () => bike.resetPosition());
    bindInstantTap(document.getElementById('btn-toggle-audio'), toggleMute);
    if (import.meta.env.DEV) {
      timeBtn?.classList.remove('hidden');
      bindInstantTap(timeBtn, () => weather.toggleTimeOfDay());
    }
    bindInstantTap(document.getElementById('btn-toggle-camera'), toggleCamera);

    // Quality tier synchronization (blob shadows, SpotLight, quality button visual, auto-downgrade toast)
    const qualityBtn = document.getElementById('btn-toggle-quality');
    const qualityIcon = document.getElementById('quality-icon');
    const syncQualityVisuals = () => {
      const q = engine.quality;
      const useBlob = !q.shadowsEnabled;
      bike.setBlobShadowVisible(useBlob);
      cody.setBlobShadowVisible(useBlob);
      truck.setBlobShadowVisible(useBlob);
      bike.setAllowSpotLight(q.useSpotLight);

      if (qualityBtn && qualityIcon) {
        const isLow = q.tier === 'low';
        qualityIcon.textContent = isLow ? '⚡' : q.tier === 'medium' ? '⚙️' : '✨';
        qualityBtn.title = `Calidad gráfica: ${q.tier.toUpperCase()}`;
        qualityBtn.classList.toggle('border-amber-400/70', isLow);
        qualityBtn.classList.toggle('border-slate-700/75', !isLow);
      }
    };
    syncQualityVisuals();

    engine.onQualityChanged((profile, reason) => {
      syncQualityVisuals();
      events.emit('toast:show', {
        message: reason === 'auto' ? COPY.toasts.qualityAutoLow : COPY.toasts.qualityChanged(profile.tier),
        accent: 'cyan'
      });
    });

    bindInstantTap(qualityBtn, () => {
      engine.cycleQualityTier();
    });

    // Dev-only live FPS + quality tier badge (eliminated in prod)
    const devFpsBadge = document.getElementById('dev-fps-badge');
    if (import.meta.env.DEV && devFpsBadge) {
      devFpsBadge.classList.remove('hidden');
    } else {
      devFpsBadge?.remove();
    }

    // Fullscreen toggle button & viewport resize sync
    const fullscreenBtn = document.getElementById('btn-toggle-fullscreen');
    if (isFullscreenSupported()) {
      fullscreenBtn?.classList.remove('hidden');
      const fullscreenIcon = document.getElementById('fullscreen-icon');
      const fullscreenPath = fullscreenIcon?.querySelector('path');

      const syncFullscreenButton = () => {
        if (!fullscreenBtn) return;
        const active = Boolean(getFullscreenElement());
        const label = active ? 'Salir de pantalla completa' : 'Pantalla completa';
        fullscreenBtn.setAttribute('aria-pressed', String(active));
        fullscreenBtn.setAttribute('aria-label', label);
        fullscreenBtn.title = label;
        fullscreenBtn.classList.toggle('border-cyan-400/70', active);
        fullscreenBtn.classList.toggle('border-slate-700/75', !active);
        fullscreenIcon?.classList.toggle('text-cyan-300', active);
        fullscreenIcon?.classList.toggle('text-slate-200', !active);
        fullscreenPath?.setAttribute('d', active ? FS_EXIT_PATH : FS_ENTER_PATH);
      };

      bindInstantTap(fullscreenBtn, toggleFullscreen, { requireActivation: true });
      syncFullscreenButton();

      let fsResizeTimer: number | undefined;
      const handleFullscreenChange = () => {
        syncFullscreenButton();
        window.dispatchEvent(new Event('resize'));
        window.clearTimeout(fsResizeTimer);
        fsResizeTimer = window.setTimeout(() => {
          window.dispatchEvent(new Event('resize'));
        }, 120);
      };
      document.addEventListener('fullscreenchange', handleFullscreenChange);
      document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    } else {
      fullscreenBtn?.remove();
    }

    // Main loop
    let lastDevFpsUpdate = 0;
    engine.start(
      (dt, now) => {
        terrain.update(dt, now);
        landmarks.update(now, state.zonda.intensity);

        if (state.started) {
          state.elapsedTime += dt;
          truck.update(dt, now);
          physics.update(dt, now, input.getSnapshot());
          destructibles.update(dt);
          easterEggs.update(dt, now);
          weather.update(dt);
          particles.update(dt);

          const distToCody = cody.update(dt, now);
          engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, dt);
          hud.update(cody.pos, distToCody);
          minimap.render(state.bike.pos, state.bike.heading, cody.pos, truck.pos, truck.chasing, now);
        } else {
          // Gentle idle camera framing before pressing start
          engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, dt);
        }

        if (import.meta.env.DEV && devFpsBadge && now - lastDevFpsUpdate > 450) {
          lastDevFpsUpdate = now;
          devFpsBadge.textContent = `${engine.currentFps} FPS • ${engine.quality.tier.toUpperCase()} • DPR ${engine.quality.pixelRatio.toFixed(2)}`;
        }
      },
      () => state.started
    );

    // Reveal the scene smoothly once the first WebGL frame has rendered
    requestAnimationFrame(() => hideLoader());
  } catch (err) {
    console.error(err);
    const detail = err instanceof Error ? err.message : String(err);
    showFallbackError(`Detalle técnico: ${detail}`);
  }
}

bootstrap();
