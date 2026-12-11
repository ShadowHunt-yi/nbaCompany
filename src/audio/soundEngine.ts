/**
 * 纯 Web Audio API 赛事音效合成引擎（零外部音频资源依赖，支持全局静音开关）
 * 覆盖：刷网、暴扣重击、打铁回弹、排球大帽拍击、生断切球、球鞋急停摩擦、观众欢呼声浪、裁判哨声、终场蜂鸣器、选秀钟声与签约提示音。
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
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
        this.masterGain.connect(this.ctx.destination);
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

  /** 三分/中投刷网声（带通滤波白噪音） */
  playSwish() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const duration = 0.16;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.25;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800, ctx.currentTime);
    filter.Q.setValueAtTime(1.4, ctx.currentTime);
    src.connect(filter);
    filter.connect(out);
    src.start();
  }

  /** 暴扣低频重击 + 金属篮筐回震声 */
  playRimDunk() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.24);
    gain.gain.setValueAtTime(0.34, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + 0.27);

    // 篮筐金属弹簧谐振尾音
    const rimOsc = ctx.createOscillator();
    const rimGain = ctx.createGain();
    rimOsc.type = 'sawtooth';
    rimOsc.frequency.setValueAtTime(220, t + 0.015);
    rimOsc.frequency.exponentialRampToValueAtTime(112, t + 0.19);
    rimGain.gain.setValueAtTime(0.08, t + 0.015);
    rimGain.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
    rimOsc.connect(rimGain);
    rimGain.connect(out);
    rimOsc.start(t + 0.015);
    rimOsc.stop(t + 0.22);
  }

  /** 打铁砸筐金属回弹声 */
  playRimClank() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(165, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
    osc.connect(gain);
    gain.connect(out);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  }

  /** 排球大帽清脆拍球 + 低频冲击声 */
  playBlockSwat() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dur = 0.09;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 2.2);
      data[i] = (Math.random() * 2 - 1) * env * 0.42;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1450, t);
    hp.Q.setValueAtTime(0.9, t);
    noise.connect(hp);
    hp.connect(out);
    noise.start(t);

    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(185, t);
    thump.frequency.exponentialRampToValueAtTime(52, t + 0.12);
    thumpGain.gain.setValueAtTime(0.28, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    thump.connect(thumpGain);
    thumpGain.connect(out);
    thump.start(t);
    thump.stop(t + 0.14);
  }

  /** 生断切球短促剥球声 */
  playStealPoke() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const dur = 0.06;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 1.8);
      data[i] = (Math.random() * 2 - 1) * env * 0.3;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t);
    bp.Q.setValueAtTime(1.6, t);
    src.connect(bp);
    bp.connect(out);
    src.start(t);
  }

  /** 脚踝终结/欧洲步球鞋地板高频摩擦声（Sneaker Squeak） */
  playSneakerSqueak() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2350, t);
    osc.frequency.exponentialRampToValueAtTime(3250, t + 0.032);
    osc.frequency.exponentialRampToValueAtTime(2600, t + 0.068);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.065, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.072);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + 0.078);
  }

  /** 球馆观众欢呼声浪（用于隔扣、关键三分、血帽与攻击波爆发） */
  playCrowdRoar(intensity = 0.7) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const clamped = Math.max(0.25, Math.min(1.0, intensity));
    const dur = 0.55 + clamped * 0.35;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const u = i / bufferSize;
      // 柔和涌起 -> 峰顶欢呼 -> 自然回落
      const env = u < 0.22 ? u / 0.22 : Math.pow(1 - (u - 0.22) / 0.78, 1.35);
      data[i] = (Math.random() * 2 - 1) * env * 0.11 * clamped;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, t);
    bp.frequency.linearRampToValueAtTime(1050, t + dur * 0.3);
    bp.frequency.linearRampToValueAtTime(540, t + dur);
    bp.Q.setValueAtTime(0.85, t);
    src.connect(bp);
    bp.connect(out);
    src.start(t);
  }

  /** 裁判 / 叫暂停哨声 */
  playWhistle() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2850, ctx.currentTime);
    osc.frequency.setValueAtTime(2980, ctx.currentTime + 0.06);
    osc.frequency.setValueAtTime(2820, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(out);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  }

  /** 节末 / 终场蜂鸣器 */
  playBuzzer() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(out);
    osc.start();
    osc.stop(ctx.currentTime + 0.56);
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
  playDribbleBounce(volume = 0.09) {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.068);
    gain.gain.setValueAtTime(Math.max(0.02, Math.min(0.18, volume)), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  /** NBA 球馆经典风琴冲锋和弦（Hammond Organ Charge：攻击波高潮或 ATO 暂停重返球场时响起） */
  playMomentumOrgan() {
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;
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
      gain.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }
}

export const soundEngine = new SoundEngine();
