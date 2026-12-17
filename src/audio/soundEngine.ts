/**
 * 纯 Web Audio API 赛事音效合成引擎（零外部音频资源依赖，支持全局静音开关）
 * - 零 GC 预烘焙白/粉红噪声缓冲（每 AudioContext 仅生成一次，彻底消除高频音效时的 AudioBuffer 分配与随机循环）
 * - 主总线 DynamicsCompressorNode 柔和限幅，防止暴扣 + 观众声浪 + 风琴叠加削波爆音
 * - 支持可选球场空间声像定位（pan ∈ [-1, 1]）与 ±5% 微妙音高抖动，避免重复音效机械感
 * 覆盖：刷网、暴扣重击、打铁回弹、排球大帽拍击、生断切球、球鞋急停摩擦、观众欢呼声浪、裁判哨声、终场蜂鸣器、选秀钟声与签约提示音。
 */
const NOISE_BUFFER_SECONDS = 1.5;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private noiseBufCtx: AudioContext | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private muted = false;

  private ensureCtx(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (!this.masterGain) {
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, this.ctx.currentTime);
        if (typeof this.ctx.createDynamicsCompressor === 'function') {
          const comp = this.ctx.createDynamicsCompressor();
          const now = this.ctx.currentTime;
          comp.threshold.setValueAtTime(-10, now);
          comp.knee.setValueAtTime(12, now);
          comp.ratio.setValueAtTime(6, now);
          comp.attack.setValueAtTime(0.004, now);
          comp.release.setValueAtTime(0.14, now);
          this.masterGain.connect(comp);
          comp.connect(this.ctx.destination);
          this.limiter = comp;
        } else {
          this.masterGain.connect(this.ctx.destination);
          this.limiter = null;
        }
      }
      if (this.ctx.state === 'suspended') {
        // 自动播放策略挂起时仅异步唤醒，绝不向冻结的 t=0 队列堆叠音效防止首次点击爆音！
        void this.ctx.resume().catch(() => {});
        return null;
      }
      return { ctx: this.ctx, out: this.masterGain };
    } catch {
      return null;
    }
  }

  private ensureNoiseBuffers(ctx: AudioContext): { white: AudioBuffer; pink: AudioBuffer } {
    if (this.noiseBufCtx === ctx && this.whiteNoiseBuf && this.pinkNoiseBuf) {
      return { white: this.whiteNoiseBuf, pink: this.pinkNoiseBuf };
    }
    const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
    const length = Math.max(1024, Math.floor(sampleRate * NOISE_BUFFER_SECONDS));

    const white = ctx.createBuffer(1, length, sampleRate);
    const whiteData = white.getChannelData(0);

    const pink = ctx.createBuffer(1, length, sampleRate);
    const pinkData = pink.getChannelData(0);

    // Paul Kellet 7-pole pink noise filter（一次烘焙，全场复用）
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1;
      whiteData[i] = w;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      pinkData[i] = Math.max(-1, Math.min(1, p));
    }

    this.noiseBufCtx = ctx;
    this.whiteNoiseBuf = white;
    this.pinkNoiseBuf = pink;
    return { white, pink };
  }

  private resolveOutput(ctx: AudioContext, out: AudioNode, pan?: number): AudioNode {
    if (
      pan === undefined ||
      !Number.isFinite(pan) ||
      Math.abs(pan) < 0.01 ||
      typeof ctx.createStereoPanner !== 'function'
    ) {
      return out;
    }
    const panner = ctx.createStereoPanner();
    const clampedPan = Math.max(-1, Math.min(1, pan));
    panner.pan.setValueAtTime(clampedPan, ctx.currentTime);
    panner.connect(out);
    return panner;
  }

  private pitchJitter(range = 0.05): number {
    return 1 + (Math.random() * 2 - 1) * range;
  }

  private createLoopedNoiseSource(
    ctx: AudioContext,
    buffer: AudioBuffer,
    t: number,
    playbackRate: number
  ): { src: AudioBufferSourceNode; offset: number } {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    if (src.playbackRate && typeof src.playbackRate.setValueAtTime === 'function') {
      src.playbackRate.setValueAtTime(playbackRate, t);
    }
    const bufDur = Math.max(0.1, buffer.duration || NOISE_BUFFER_SECONDS);
    const offset = Math.random() * Math.max(0.01, bufDur * 0.65);
    return { src, offset };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(muted ? 0 : 1, now);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** 三分/中投刷网声（预烘焙白噪音 + 带通滤波 + Gain 包络） */
  playSwish(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);
    const duration = 0.16;

    const { white } = this.ensureNoiseBuffers(ctx);
    const { src, offset } = this.createLoopedNoiseSource(ctx, white, t, jitter);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800 * jitter, t);
    filter.Q.setValueAtTime(1.4, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.25, t + duration * 0.42);
    env.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t, offset);
    src.stop(t + duration + 0.015);
  }

  /** 暴扣低频重击 + 金属篮筐回震声 */
  playRimDunk(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(40 * jitter, t + 0.24);
    gain.gain.setValueAtTime(0.34, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.27);

    // 篮筐金属弹簧谐振尾音
    const rimOsc = ctx.createOscillator();
    const rimGain = ctx.createGain();
    rimOsc.type = 'sawtooth';
    rimOsc.frequency.setValueAtTime(220 * jitter, t + 0.015);
    rimOsc.frequency.exponentialRampToValueAtTime(112 * jitter, t + 0.19);
    rimGain.gain.setValueAtTime(0.08, t + 0.015);
    rimGain.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
    rimOsc.connect(rimGain);
    rimGain.connect(dest);
    rimOsc.start(t + 0.015);
    rimOsc.stop(t + 0.22);
  }

  /** 打铁砸筐金属回弹声 */
  playRimClank(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(165 * jitter, t + 0.11);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  /** 排球大帽清脆拍球 + 低频冲击声（复用预烘焙白噪声） */
  playBlockSwat(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);
    const dur = 0.09;

    const { white } = this.ensureNoiseBuffers(ctx);
    const { src: noise, offset } = this.createLoopedNoiseSource(ctx, white, t, jitter);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1450 * jitter, t);
    hp.Q.setValueAtTime(0.9, t);

    const noiseEnv = ctx.createGain();
    noiseEnv.gain.setValueAtTime(0.42, t);
    noiseEnv.gain.exponentialRampToValueAtTime(0.001, t + dur);

    noise.connect(hp);
    hp.connect(noiseEnv);
    noiseEnv.connect(dest);
    noise.start(t, offset);
    noise.stop(t + dur + 0.015);

    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(185 * jitter, t);
    thump.frequency.exponentialRampToValueAtTime(52 * jitter, t + 0.12);
    thumpGain.gain.setValueAtTime(0.28, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    thump.connect(thumpGain);
    thumpGain.connect(dest);
    thump.start(t);
    thump.stop(t + 0.14);
  }

  /** 生断切球短促剥球声（复用预烘焙白噪声） */
  playStealPoke(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);
    const dur = 0.06;

    const { white } = this.ensureNoiseBuffers(ctx);
    const { src, offset } = this.createLoopedNoiseSource(ctx, white, t, jitter);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200 * jitter, t);
    bp.Q.setValueAtTime(1.6, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(dest);
    src.start(t, offset);
    src.stop(t + dur + 0.015);
  }

  /** 脚踝终结/欧洲步球鞋地板高频摩擦声（Sneaker Squeak） */
  playSneakerSqueak(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2350 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(3250 * jitter, t + 0.032);
    osc.frequency.exponentialRampToValueAtTime(2600 * jitter, t + 0.068);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.065, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.072);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.078);
  }

  /** 球馆观众欢呼声浪（预烘焙粉红噪声，用于隔扣、关键三分、血帽与攻击波爆发） */
  playCrowdRoar(intensity = 0.7, pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);
    const clamped = Math.max(0.25, Math.min(1.0, intensity));
    const dur = 0.55 + clamped * 0.35;

    const { pink } = this.ensureNoiseBuffers(ctx);
    const { src, offset } = this.createLoopedNoiseSource(ctx, pink, t, jitter);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620 * jitter, t);
    bp.frequency.linearRampToValueAtTime(1050 * jitter, t + dur * 0.3);
    bp.frequency.linearRampToValueAtTime(540 * jitter, t + dur);
    bp.Q.setValueAtTime(0.85, t);

    // 柔和涌起 -> 峰顶欢呼 -> 自然回落
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.14 * clamped, t + dur * 0.22);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(dest);
    src.start(t, offset);
    src.stop(t + dur + 0.02);
  }

  /** 裁判 / 叫暂停哨声 */
  playWhistle(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.04);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2850 * jitter, t);
    osc.frequency.setValueAtTime(2980 * jitter, t + 0.06);
    osc.frequency.setValueAtTime(2820 * jitter, t + 0.12);
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  /** 节末 / 终场蜂鸣器 */
  playBuzzer(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, t);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.56);
  }

  /** NBA 选秀夜经典和弦钟声 */
  playDraftChime() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = ctx.currentTime + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** 交易 / 签约达成提示音 */
  playDealSigned() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = ctx.currentTime + idx * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /** 地板运球低频弹性拍击声（模拟实木球馆弹性回响） */
  playDribbleBounce(volume = 0.09, pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dest = this.resolveOutput(ctx, out, pan);
    const jitter = this.pitchJitter(0.05);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(48 * jitter, t + 0.068);
    gain.gain.setValueAtTime(Math.max(0.02, Math.min(0.18, volume)), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  /** NBA 球馆经典风琴冲锋和弦（Hammond Organ Charge：攻击波高潮或 ATO 暂停重返球场时响起） */
  playMomentumOrgan(pan?: number) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const dest = this.resolveOutput(ctx, out, pan);
    const notes = [261.63, 329.63, 392.0, 523.25]; // C4-E4-G4-C5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, ctx.currentTime);
      const t = ctx.currentTime + idx * 0.085;
      const dur = idx === notes.length - 1 ? 0.34 : 0.11;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.055, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }

  /** 内部限幅器只读访问（便于诊断/单元测试验证主总线限幅管线） */
  getLimiterNode(): DynamicsCompressorNode | null {
    return this.limiter;
  }
}

export const soundEngine = new SoundEngine();
