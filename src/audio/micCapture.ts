import { computeRmsAndPeak } from '../dsp/preprocess';

/**
 * Microphone capture defaults tailored for acoustic/electric guitar DSP.
 * Voice-processing features (AEC/NS/AGC) must stay disabled to preserve harmonics and transients.
 */
export const DEFAULT_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    sampleRate: 48000,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

export const DEFAULT_AUDIO_SAMPLE_RATE = 48000;
export const DEFAULT_OFFSET_MS_DESKTOP = 25;
export const DEFAULT_OFFSET_MS_ANDROID = 45;

export type CaptureMode = 'worklet' | 'fallback';

export interface RawAudioFrame {
  samples: Float32Array;
  sampleRate: number;
  audioTimeSec: number;
  rms: number;
  peak: number;
}

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
}

export interface MicStartOptions {
  deviceId?: string | null;
  frameSize?: number;
  hopSize?: number;
  onFrame: (frame: RawAudioFrame) => void;
  onError?: (err: Error) => void;
}

interface WorkletFrameMessage {
  type: 'frame';
  samples: Float32Array;
  audioTimeSec: number;
  rms: number;
  peak: number;
  sampleRate: number;
}

export async function listAudioInputDevices(): Promise<AudioInputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `麦克风输入 ${idx + 1}`,
    }));
}

export class MicCaptureController {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highpassNode: BiquadFilterNode | null = null;
  private lowpassNode: BiquadFilterNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentSinkNode: GainNode | null = null;
  private fallbackTimerId: number | null = null;
  private mode: CaptureMode = 'worklet';
  private running = false;

  async start(options: MicStartOptions): Promise<{ mode: CaptureMode; sampleRate: number }> {
    await this.stop();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器环境不支持 getUserMedia 麦克风采集，请在 HTTPS 或 localhost 下访问。');
    }

    const frameSize = options.frameSize ?? 2048;
    const hopSize = options.hopSize ?? 512;

    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      sampleRate: DEFAULT_AUDIO_SAMPLE_RATE,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : {}),
    };

    const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.stream = stream;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtxCtor({
      latencyHint: 'interactive',
      sampleRate: DEFAULT_AUDIO_SAMPLE_RATE,
    });
    this.ctx = ctx;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    this.sourceNode = source;

    // Band-pass 65 Hz – 2500 Hz to suppress desk rumble while keeping guitar fundamentals & key harmonics.
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 65;
    highpass.Q.value = 0.707;
    this.highpassNode = highpass;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 2500;
    lowpass.Q.value = 0.707;
    this.lowpassNode = lowpass;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = frameSize;
    analyser.smoothingTimeConstant = 0.75;
    this.analyserNode = analyser;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(analyser);

    let useWorklet = false;
    if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
      try {
        const workletUrl = `${import.meta.env.BASE_URL}worklets/capture-processor.js`;
        await ctx.audioWorklet.addModule(workletUrl);
        const workletNode = new AudioWorkletNode(ctx, 'fretpulse-capture-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          processorOptions: { frameSize, hopSize },
        });
        const silentSink = ctx.createGain();
        silentSink.gain.value = 0;

        workletNode.port.onmessage = (event: MessageEvent<WorkletFrameMessage>) => {
          const data = event.data;
          if (!data || data.type !== 'frame') return;
          options.onFrame({
            samples: data.samples,
            sampleRate: data.sampleRate,
            audioTimeSec: data.audioTimeSec,
            rms: data.rms,
            peak: data.peak,
          });
        };

        lowpass.connect(workletNode);
        workletNode.connect(silentSink);
        silentSink.connect(ctx.destination);

        this.workletNode = workletNode;
        this.silentSinkNode = silentSink;
        this.mode = 'worklet';
        useWorklet = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        options.onError?.(new Error(`AudioWorklet 加载失败，已降级为 AnalyserNode 轮询：${msg}`));
      }
    }

    if (!useWorklet) {
      this.mode = 'fallback';
      const buffer = new Float32Array(new ArrayBuffer(frameSize * 4));
      this.fallbackTimerId = window.setInterval(() => {
        if (!this.analyserNode || !this.ctx) return;
        this.analyserNode.getFloatTimeDomainData(buffer);
        const copy = new Float32Array(buffer);
        const { rms, peak } = computeRmsAndPeak(copy);
        options.onFrame({
          samples: copy,
          sampleRate: this.ctx.sampleRate,
          audioTimeSec: this.ctx.currentTime,
          rms,
          peak,
        });
      }, 12);
    }

    this.running = true;
    return { mode: this.mode, sampleRate: ctx.sampleRate };
  }

  async stop(): Promise<void> {
    this.running = false;

    if (this.fallbackTimerId !== null) {
      window.clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
    }

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.silentSinkNode) {
      this.silentSinkNode.disconnect();
      this.silentSinkNode = null;
    }

    if (this.analyserNode) {
      this.analyserNode.disconnect();
      this.analyserNode = null;
    }

    if (this.lowpassNode) {
      this.lowpassNode.disconnect();
      this.lowpassNode = null;
    }

    if (this.highpassNode) {
      this.highpassNode.disconnect();
      this.highpassNode = null;
    }

    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.ctx) {
      const closingCtx = this.ctx;
      this.ctx = null;
      if (closingCtx.state !== 'closed') {
        await closingCtx.close().catch(() => undefined);
      }
    }
  }

  getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  getMode(): CaptureMode {
    return this.mode;
  }

  getSampleRate(): number {
    return this.ctx?.sampleRate ?? DEFAULT_AUDIO_SAMPLE_RATE;
  }

  getEstimatedHardwareLatencyMs(): number | null {
    if (!this.ctx) return null;
    const base = typeof this.ctx.baseLatency === 'number' ? this.ctx.baseLatency : 0;
    const output = typeof this.ctx.outputLatency === 'number' ? this.ctx.outputLatency : 0;
    return Math.round((base + output) * 1000 * 10) / 10;
  }

  isRunning(): boolean {
    return this.running;
  }
}
