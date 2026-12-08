/// <reference types="vite/client" />

export interface InputSnapshot {
  throttle: number;
  steer: number;
  turbo: boolean;
  braking: boolean;
  joyActive: boolean;
  joyX: number;
  joyY: number;
  joyMag: number;
}

export interface InputCallbacks {
  onJump: () => void;
  onReset: () => void;
  onToggleMute: () => void;
  onToggleTime?: () => void;
  onToggleCamera: () => void;
  onToggleNightDev?: () => void;
}

export class InputManager {
  private keys: Record<string, boolean> = {};
  private touch = { gas: false, brake: false };
  private joy = { active: false, pointerId: null as number | null, x: 0, y: 0 };

  constructor(private callbacks: InputCallbacks) {
    this.bindKeyboard();
    this.bindTouchControls();
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (this.isTypingInInput(e.target)) return;
      this.keys[e.code] = true;

      if (e.code === 'Space') {
        e.preventDefault();
        this.callbacks.onJump();
      } else if (e.code === 'KeyR') {
        this.callbacks.onReset();
      } else if (e.code === 'KeyM') {
        this.callbacks.onToggleMute();
      } else if (import.meta.env.DEV && e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.callbacks.onToggleTime?.();
      } else if ((e.code === 'KeyV' || e.code === 'KeyC') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.callbacks.onToggleCamera();
      } else if (import.meta.env.DEV && e.code === 'KeyN' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.callbacks.onToggleNightDev?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    window.addEventListener('blur', () => {
      this.keys = {};
      this.touch.gas = false;
      this.touch.brake = false;
    });
  }

  private bindTouchControls(): void {
    const bindHold = (btnId: string, key: 'gas' | 'brake') => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      const setActive = (val: boolean) => {
        this.touch[key] = val;
        btn.classList.toggle('pressed', val);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        setActive(true);
      });
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        setActive(false);
      });
      btn.addEventListener('pointercancel', () => setActive(false));
    };

    bindHold('btn-gas', 'gas');
    bindHold('btn-brake', 'brake');

    const btnJump = document.getElementById('btn-jump');
    if (btnJump) {
      btnJump.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btnJump.classList.add('pressed');
        this.callbacks.onJump();
      });
      btnJump.addEventListener('pointerup', () => btnJump.classList.remove('pressed'));
      btnJump.addEventListener('pointercancel', () => btnJump.classList.remove('pressed'));
    }

    const joyZone = document.getElementById('joystick-zone');
    const joyKnob = document.getElementById('joystick-knob');
    if (!joyZone || !joyKnob) return;

    const updateJoy = (clientX: number, clientY: number) => {
      const rect = joyZone.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const maxRadius = rect.width * 0.36;

      let dx = clientX - centerX;
      let dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }

      this.joy.x = dx / maxRadius;
      this.joy.y = dy / maxRadius;
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    const resetJoy = (e?: PointerEvent) => {
      if (e && e.pointerId !== this.joy.pointerId) return;
      this.joy.active = false;
      this.joy.pointerId = null;
      this.joy.x = 0;
      this.joy.y = 0;
      joyKnob.style.transform = 'translate(0px, 0px)';
    };

    joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.joy.active) return;
      this.joy.active = true;
      this.joy.pointerId = e.pointerId;
      joyZone.setPointerCapture(e.pointerId);
      updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener('pointermove', (e) => {
      if (!this.joy.active || e.pointerId !== this.joy.pointerId) return;
      e.preventDefault();
      updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener('pointerup', resetJoy);
    joyZone.addEventListener('pointercancel', resetJoy);
  }

  getSnapshot(): InputSnapshot {
    let throttle = 0;
    let steer = 0;

    if (this.keys['KeyW'] || this.keys['ArrowUp'] || this.touch.gas) throttle += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown'] || this.touch.brake) throttle -= 0.85;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) steer += 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) steer -= 1;

    const turbo = Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']);
    const braking = Boolean(this.keys['KeyS'] || this.keys['ArrowDown'] || this.touch.brake);

    return {
      throttle,
      steer,
      turbo,
      braking,
      joyActive: this.joy.active,
      joyX: this.joy.x,
      joyY: this.joy.y,
      joyMag: Math.hypot(this.joy.x, this.joy.y)
    };
  }
}
