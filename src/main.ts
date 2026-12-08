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
import { Modals } from './ui/Modals';
import { FloraInstanced } from './world/FloraInstanced';
import { Landmarks } from './world/Landmarks';
import { RoadNetwork } from './world/RoadNetwork';
import { Terrain } from './world/Terrain';
import { TextureFactory } from './world/TextureFactory';
import { WeatherSystem } from './world/WeatherSystem';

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
    const textures = new TextureFactory();

    // Build dirt-trail network first so Terrain bakes all packed trails & tire ruts into its splat-map
    const terrain = new Terrain(engine.scene, textures, collisions);
    const road = new RoadNetwork(engine.scene, terrain, collisions);
    road.build();
    terrain.build(road);

    const landmarks = new Landmarks(engine.scene, terrain, collisions, textures);
    landmarks.build();

    const flora = new FloraInstanced(engine.scene, terrain, road, collisions);
    flora.build();

    // Entities & systems
    const particles = new ParticleSystem(engine.scene, terrain, engine.quality.maxDustParticles);
    const bike = new BikeEntity(engine.scene, state, terrain, collisions, audio, events);
    const truck = new TomatoTruck(engine.scene, state, terrain, collisions, audio, events, road.ringCurve);
    const cody = new CodyAI(engine.scene, state, terrain, collisions, particles, audio, events);
    const destructibles = new Destructibles(engine.scene, state, terrain, road, particles, audio, events);
    const easterEggs = new EasterEggs(engine.scene, state, terrain, particles, audio, events);
    const weather = new WeatherSystem(engine, state, particles, audio, events);
    const physics = new VehiclePhysics(state, bike, truck, terrain, road, collisions, particles, audio, events);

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

    const toggleTime = () => {
      weather.toggleTimeOfDay();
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
      },
      onNewRun: startNewRun,
      onContinueExploring: () => audio.stopChaseMusic()
    });

    const input = new InputManager({
      onJump: () => physics.triggerJump(),
      onReset: () => bike.resetPosition(),
      onToggleMute: toggleMute,
      onToggleTime: toggleTime,
      onToggleCamera: toggleCamera,
      onToggleNightDev: import.meta.env.DEV ? () => { weather.toggleNightDev(); } : undefined
    });

    document.getElementById('btn-reset-bike')?.addEventListener('click', () => bike.resetPosition());
    document.getElementById('btn-toggle-audio')?.addEventListener('click', toggleMute);
    document.getElementById('btn-toggle-time')?.addEventListener('click', toggleTime);
    document.getElementById('btn-toggle-camera')?.addEventListener('click', toggleCamera);

    // Main loop
    engine.start((dt, now) => {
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
        minimap.render(state.bike.pos, state.bike.heading, cody.pos, truck.pos, truck.chasing);
      } else {
        // Gentle idle camera framing before pressing start
        engine.followBike(state.bike.pos, state.bike.heading, state.bike.pitch, state.bike.tilt, dt);
      }
    });

    // Reveal the scene smoothly once the first WebGL frame has rendered
    requestAnimationFrame(() => hideLoader());
  } catch (err) {
    console.error(err);
    const detail = err instanceof Error ? err.message : String(err);
    showFallbackError(`Detalle técnico: ${detail}`);
  }
}

bootstrap();
