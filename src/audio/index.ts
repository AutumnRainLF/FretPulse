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
