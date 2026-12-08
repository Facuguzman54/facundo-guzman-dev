import type { CameraMode, TimeOfDay } from './GameState';

export interface GameEventMap {
  'score:add': { points: number; message?: string };
  'toast:show': { message: string; accent?: 'amber' | 'cyan' | 'rose' | 'fuchsia' };
  'cody:caught': { catches: number; total: number };
  'mission:completed': { score: number; elapsedTime: number };
  'secret:found': { id: string; count: number; total: number; message: string; points: number };
  'zonda:changed': { active: boolean; dirX: number; dirZ: number };
  'timeOfDay:changed': { mode: TimeOfDay };
  'truck:chaseChanged': { chasing: boolean };
  'camera:changed': { mode: CameraMode };
  'bike:reset': void;
  'game:newRun': void;
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEventMap, Set<Listener<unknown>>>();

  on<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<unknown>);
    return () => {
      set?.delete(listener as Listener<unknown>);
    };
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      listener(payload);
    }
  }
}
