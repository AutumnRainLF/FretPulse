/**
 * Pure TypeScript iterative radix-2 Cooley-Tukey FFT with Hann windowing.
 * Zero DOM/external dependencies; reusable by both onset detection (N=1024)
 * and M4 Chroma chord recognition (N=4096).
 */
export class RealFft {
  readonly size: number;
  private readonly hann: Float32Array;
  private readonly real: Float32Array;
  private readonly imag: Float32Array;
  private readonly mag: Float32Array;
  private readonly bitRev: Uint32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new RangeError(`FFT size must be a power of 2 >= 2, received ${size}`);
    }
    this.size = size;
    this.hann = new Float32Array(size);
    this.real = new Float32Array(size);
    this.imag = new Float32Array(size);
    this.mag = new Float32Array(size / 2);
    this.bitRev = new Uint32Array(size);

    for (let i = 0; i < size; i += 1) {
      this.hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
    }

    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i += 1) {
      let rev = 0;
      let x = i;
      for (let b = 0; b < bits; b += 1) {
        rev = (rev << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = rev;
    }
  }

  /**
   * Computes the magnitude spectrum of the latest `size` samples of `input`
   * (zero-padded on the left if `input.length < size`).
   */
  computeMagnitudeSpectrum(input: ArrayLike<number>): Float32Array {
    const n = this.size;
    const real = this.real;
    const imag = this.imag;
    const hann = this.hann;
    const bitRev = this.bitRev;
    const offset = Math.max(0, input.length - n);
    const copyLen = Math.min(n, input.length);
    const padStart = n - copyLen;

    for (let i = 0; i < n; i += 1) {
      const sample = i < padStart ? 0 : input[offset + (i - padStart)];
      const dst = bitRev[i];
      real[dst] = sample * hann[i];
      imag[dst] = 0;
    }

    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const angleStep = (-2 * Math.PI) / len;
      const wMulR = Math.cos(angleStep);
      const wMulI = Math.sin(angleStep);

      for (let start = 0; start < n; start += len) {
        let wr = 1;
        let wi = 0;
        for (let k = 0; k < half; k += 1) {
          const i1 = start + k;
          const i2 = i1 + half;
          const tr = wr * real[i2] - wi * imag[i2];
          const ti = wr * imag[i2] + wi * real[i2];
          real[i2] = real[i1] - tr;
          imag[i2] = imag[i1] - ti;
          real[i1] += tr;
          imag[i1] += ti;

          const nextWr = wr * wMulR - wi * wMulI;
          wi = wr * wMulI + wi * wMulR;
          wr = nextWr;
        }
      }
    }

    const halfN = n >> 1;
    const scale = 2 / n;
    const mag = this.mag;
    for (let i = 0; i < halfN; i += 1) {
      mag[i] = Math.hypot(real[i], imag[i]) * scale;
    }
    return mag;
  }
}

export function computeMagnitudeSpectrum(samples: Float32Array, fftSize: number): Float32Array {
  const fft = new RealFft(fftSize);
  return new Float32Array(fft.computeMagnitudeSpectrum(samples));
}
