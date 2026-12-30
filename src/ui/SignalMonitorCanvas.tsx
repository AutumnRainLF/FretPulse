import { useEffect, useRef } from 'react';
import { rmsToDbFs } from '../dsp/preprocess';

export interface SignalMonitorCanvasProps {
  analyser: AnalyserNode | null;
  isRunning: boolean;
  rms: number;
  gateThresholdRms: number;
  dbFs: number;
}

export function SignalMonitorCanvas({
  analyser,
  isRunning,
  rms,
  gateThresholdRms,
  dbFs,
}: SignalMonitorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveRef = useRef({ rms, gateThresholdRms, dbFs });
  liveRef.current = { rms, gateThresholdRms, dbFs };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let waveBuf: Float32Array<ArrayBuffer> | null = null;
    let freqBuf: Uint8Array<ArrayBuffer> | null = null;

    if (analyser) {
      waveBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const cssW = canvas.clientWidth || 640;
      const cssH = canvas.clientHeight || 168;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Background
      ctx.fillStyle = '#0a0f16';
      ctx.fillRect(0, 0, cssW, cssH);

      const meterH = 26;
      const plotH = cssH - meterH - 10;

      // Center guide line
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, plotH / 2);
      ctx.lineTo(cssW, plotH / 2);
      ctx.stroke();

      if (isRunning && analyser && freqBuf && waveBuf) {
        // Spectrum bars (focus on low-to-mid guitar band: first ~25% of FFT bins)
        analyser.getByteFrequencyData(freqBuf);
        const visibleBins = Math.max(32, Math.floor(freqBuf.length * 0.25));
        const barW = cssW / visibleBins;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
        for (let i = 0; i < visibleBins; i += 1) {
          const val = freqBuf[i] / 255;
          const bh = val * (plotH - 10);
          ctx.fillRect(i * barW, plotH - bh, Math.max(1, barW - 1), bh);
        }

        // Time-domain waveform
        analyser.getFloatTimeDomainData(waveBuf);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        const step = cssW / waveBuf.length;
        for (let i = 0; i < waveBuf.length; i += 1) {
          const x = i * step;
          const y = plotH / 2 - waveBuf[i] * (plotH * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(147, 164, 189, 0.6)';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('点击上方“开始麦克风监听”以查看实时波形与频谱', cssW / 2, plotH / 2);
      }

      // dBFS level meter bar
      const meterY = cssH - meterH + 4;
      const barX = 12;
      const barW = cssW - 110;
      const barH = 12;
      const minDb = -60;
      const maxDb = 0;

      ctx.fillStyle = '#182232';
      ctx.fillRect(barX, meterY, barW, barH);

      const { dbFs: curDb, gateThresholdRms: curGate } = liveRef.current;
      const clampedDb = Math.max(minDb, Math.min(maxDb, curDb));
      const fillRatio = (clampedDb - minDb) / (maxDb - minDb);
      const gateDb = Math.max(minDb, Math.min(maxDb, rmsToDbFs(curGate)));
      const gateRatio = (gateDb - minDb) / (maxDb - minDb);

      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#0ea5e9');
      grad.addColorStop(0.65, '#34d399');
      grad.addColorStop(0.88, '#f59e0b');
      grad.addColorStop(1, '#ef4444');
      ctx.fillStyle = grad;
      ctx.fillRect(barX, meterY, Math.max(0, barW * fillRatio), barH);

      // Noise gate marker
      const gateX = barX + barW * gateRatio;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gateX, meterY - 3);
      ctx.lineTo(gateX, meterY + barH + 3);
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${curDb.toFixed(1)} dBFS`, cssW - 12, meterY + barH / 2);

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [analyser, isRunning]);

  return (
    <div className="signal-monitor">
      <canvas ref={canvasRef} className="signal-canvas" />
      <div className="monitor-legend">
        <span>青色线条：实时时域波形</span>
        <span>柱状阴影：吉他中低频频谱</span>
        <span className="legend-gate">橙色竖线：噪声门限 ({rmsToDbFs(gateThresholdRms).toFixed(0)} dB)</span>
      </div>
    </div>
  );
}
