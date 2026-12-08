export class AudioManager {
  private ctx: AudioContext | null = null;
  private muted = false;

  // Dynamic engine synth nodes
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  // Zonda wind noise nodes
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  // 8-bit chiptune chase music state
  private chaseIntervalId: number | null = null;
  private chaseStep = 0;
  private chaseMasterGain: GainNode | null = null;
  private chaseNoiseBuffer: AudioBuffer | null = null;

  private static readonly CHASE_STEP_MS = 105; // ~143 BPM 16th notes

  // 32-step (2-bar) tense D-minor arcade chase bassline (Hz)
  private static readonly CHASE_BASS_HZ: ReadonlyArray<number> = [
    73.42, 146.83, 73.42, 73.42, 146.83, 73.42, 87.31, 110.0,
    116.54, 87.31, 116.54, 116.54, 87.31, 116.54, 110.0, 98.0,
    98.0, 196.0, 98.0, 98.0, 116.54, 98.0, 110.0, 116.54,
    110.0, 110.0, 138.59, 110.0, 164.81, 138.59, 110.0, 138.59
  ];

  // 32-step tense staccato arpeggio melody (Hz, 0 = rest)
  private static readonly CHASE_MELODY_HZ: ReadonlyArray<number> = [
    587.33, 0, 440.0, 349.23, 587.33, 659.25, 698.46, 0,
    698.46, 0, 587.33, 466.16, 698.46, 0, 659.25, 587.33,
    783.99, 0, 587.33, 466.16, 783.99, 698.46, 659.25, 587.33,
    659.25, 554.37, 440.0, 554.37, 659.25, 783.99, 880.0, 0
  ];

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.setupContinuousLoops();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.muted && this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0.0001, now, 0.05);
      }
      if (this.muted && this.windGain) {
        this.windGain.gain.setTargetAtTime(0.0001, now, 0.05);
      }
      if (this.chaseMasterGain) {
        this.chaseMasterGain.gain.cancelScheduledValues(now);
        this.chaseMasterGain.gain.setTargetAtTime(
          this.muted || this.chaseIntervalId === null ? 0.0001 : 1.0,
          now,
          0.02
        );
      }
    }
    return this.muted;
  }

  private setupContinuousLoops(): void {
    if (!this.ctx) return;
    try {
      // Soft motorcycle purr
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      filter.type = 'lowpass';
      filter.frequency.value = 210;
      gain.gain.value = 0.0001;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.engineOsc = osc;
      this.engineFilter = filter;
      this.engineGain = gain;

      // Filtered white noise for Zonda wind
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const wFilter = this.ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 420;
      wFilter.Q.value = 1.6;

      const wGain = this.ctx.createGain();
      wGain.gain.value = 0.0001;

      noise.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(this.ctx.destination);
      noise.start();

      this.windFilter = wFilter;
      this.windGain = wGain;
    } catch {
      // Audio loops are non-critical
    }
  }

  updateEngine(speedRatio: number, throttle: number, active: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }
    const clamped = Math.max(0, Math.min(1.3, speedRatio));
    const freq = 52 + clamped * 96 + Math.abs(throttle) * 16;
    const cutoff = 180 + clamped * 520;
    const vol = 0.022 + clamped * 0.032 + Math.abs(throttle) * 0.012;
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
  }

  updateWind(intensity: number, active: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active || intensity <= 0.01) {
      this.windGain.gain.setTargetAtTime(0.0001, now, 0.2);
      return;
    }
    this.windGain.gain.setTargetAtTime(intensity * 0.075, now, 0.25);
    this.windFilter.frequency.setTargetAtTime(340 + intensity * 380, now, 0.25);
  }

  playTone(freq: number, type: OscillatorType = 'sine', duration = 0.15, vol = 0.11): void {
    if (this.muted) return;
    try {
      this.unlock();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    } catch {
      // Ignore audio errors
    }
  }

  playCatch(): void {
    this.playTone(523.25, 'triangle', 0.13, 0.14);
    window.setTimeout(() => this.playTone(783.99, 'triangle', 0.2, 0.14), 90);
  }

  playRetroSecret(): void {
    // 8-bit Chrome Dino style arpeggio
    this.playTone(587.33, 'square', 0.09, 0.09);
    window.setTimeout(() => this.playTone(880, 'square', 0.11, 0.09), 85);
    window.setTimeout(() => this.playTone(1174.66, 'square', 0.18, 0.09), 180);
  }

  playHorn(): void {
    this.playTone(185, 'sawtooth', 0.24, 0.14);
    window.setTimeout(() => this.playTone(155, 'sawtooth', 0.34, 0.14), 210);
  }

  startChaseMusic(): void {
    if (this.chaseIntervalId !== null) return;
    this.chaseStep = 0;

    if (!this.muted) {
      this.unlock();
      this.ensureChaseBus();
      if (this.ctx && this.chaseMasterGain) {
        const now = this.ctx.currentTime;
        this.chaseMasterGain.gain.cancelScheduledValues(now);
        this.chaseMasterGain.gain.setTargetAtTime(1.0, now, 0.005);
      }
    }

    this.chaseIntervalId = window.setInterval(() => {
      this.playChaseStep();
    }, AudioManager.CHASE_STEP_MS);
    this.playChaseStep();
  }

  stopChaseMusic(): void {
    if (this.chaseIntervalId !== null) {
      window.clearInterval(this.chaseIntervalId);
      this.chaseIntervalId = null;
    }
    this.chaseStep = 0;

    if (this.ctx && this.chaseMasterGain) {
      const now = this.ctx.currentTime;
      this.chaseMasterGain.gain.cancelScheduledValues(now);
      this.chaseMasterGain.gain.setTargetAtTime(0.0001, now, 0.015);
    }
  }

  private ensureChaseBus(): void {
    if (!this.ctx) return;
    if (!this.chaseMasterGain) {
      const master = this.ctx.createGain();
      master.gain.value = this.muted || this.chaseIntervalId === null ? 0.0001 : 1.0;
      master.connect(this.ctx.destination);
      this.chaseMasterGain = master;
    }
    if (!this.chaseNoiseBuffer) {
      const length = Math.max(1, Math.floor(this.ctx.sampleRate * 0.08));
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.chaseNoiseBuffer = buffer;
    }
  }

  private playChaseStep(): void {
    const step = this.chaseStep;
    this.chaseStep = (this.chaseStep + 1) % AudioManager.CHASE_BASS_HZ.length;

    if (this.muted) return;

    try {
      if (!this.ctx) {
        this.unlock();
      }
      if (!this.ctx || this.ctx.state !== 'running') return;
      this.ensureChaseBus();
      if (!this.chaseMasterGain) return;

      const now = this.ctx.currentTime;
      if (this.chaseMasterGain.gain.value < 0.5) {
        this.chaseMasterGain.gain.setTargetAtTime(1.0, now, 0.015);
      }

      // 1. Driving minor-key square bassline
      const bassFreq = AudioManager.CHASE_BASS_HZ[step];
      if (bassFreq > 0) {
        const bassOsc = this.ctx.createOscillator();
        const bassFilter = this.ctx.createBiquadFilter();
        const bassGain = this.ctx.createGain();
        bassOsc.type = 'square';
        bassOsc.frequency.setValueAtTime(bassFreq, now);
        bassFilter.type = 'lowpass';
        bassFilter.frequency.setValueAtTime(950, now);

        bassGain.gain.setValueAtTime(0.0001, now);
        bassGain.gain.linearRampToValueAtTime(0.036, now + 0.005);
        bassGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.088);

        bassOsc.connect(bassFilter);
        bassFilter.connect(bassGain);
        bassGain.connect(this.chaseMasterGain);
        bassOsc.start(now);
        bassOsc.stop(now + 0.092);
      }

      // 2. Tense staccato 8-bit arpeggio melody (square accents + triangle passing notes)
      const melodyFreq = AudioManager.CHASE_MELODY_HZ[step];
      if (melodyFreq > 0) {
        const isAccent = step % 2 === 0;
        const melOsc = this.ctx.createOscillator();
        const melGain = this.ctx.createGain();
        melOsc.type = isAccent ? 'square' : 'triangle';
        melOsc.frequency.setValueAtTime(melodyFreq, now);

        melGain.gain.setValueAtTime(0.0001, now);
        melGain.gain.linearRampToValueAtTime(isAccent ? 0.024 : 0.03, now + 0.004);
        melGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.078);

        melOsc.connect(melGain);
        melGain.connect(this.chaseMasterGain);
        melOsc.start(now);
        melOsc.stop(now + 0.082);
      }

      // 3. Crisp filtered noise percussion ticks + 8-bit kick pulse
      if (step % 4 === 0) {
        const kickOsc = this.ctx.createOscillator();
        const kickGain = this.ctx.createGain();
        kickOsc.type = 'triangle';
        kickOsc.frequency.setValueAtTime(135, now);
        kickOsc.frequency.exponentialRampToValueAtTime(48, now + 0.055);

        kickGain.gain.setValueAtTime(0.042, now);
        kickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.062);

        kickOsc.connect(kickGain);
        kickGain.connect(this.chaseMasterGain);
        kickOsc.start(now);
        kickOsc.stop(now + 0.065);
      }

      if (this.chaseNoiseBuffer && (step % 8 === 4 || step % 2 === 1)) {
        const isSnare = step % 8 === 4;
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.chaseNoiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = isSnare ? 'bandpass' : 'highpass';
        filter.frequency.setValueAtTime(isSnare ? 1850 : 6800, now);
        if (isSnare) filter.Q.setValueAtTime(1.4, now);

        const percGain = this.ctx.createGain();
        const dur = isSnare ? 0.055 : 0.026;
        percGain.gain.setValueAtTime(isSnare ? 0.026 : 0.014, now);
        percGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

        noise.connect(filter);
        filter.connect(percGain);
        percGain.connect(this.chaseMasterGain);
        noise.start(now);
        noise.stop(now + dur + 0.005);
      }
    } catch {
      // Non-critical chase synth error
    }
  }
}
