import { useEffect, useRef } from 'react';

/**
 * A small live line chart, hand-rolled on a canvas (no chart library, per §5).
 * Samples are pushed one-per-heartbeat by the scene, so the trace advances in
 * time with the pulse — change has a shape, entrained to the metronome.
 */
export function Sparkline({
  samplesRef, color = '#cf9a1e', min = 0, max = 200, baseline,
}: {
  samplesRef: React.MutableRefObject<number[]>;
  color?: string;
  /**
   * Bottom of the y axis. Defaults to zero, which is right for a flow or a
   * count — but wrong for a quantity that lives in a narrow band well away from
   * it. pH on a 0-based axis is a flat line at the top of the card; on a
   * 7.0–7.7 axis it is a trace with a shape.
   */
  min?: number;
  max?: number;
  baseline?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const fill = hexToRgba(color, 0.14);
    let raf = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr; canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const span = max - min || 1;
      const y = (v: number) =>
        h - 6 - ((Math.min(Math.max(v, min), max) - min) / span) * (h - 12);

      if (baseline != null) {
        ctx.strokeStyle = 'rgba(42,34,51,0.16)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(0, y(baseline)); ctx.lineTo(w, y(baseline)); ctx.stroke();
        ctx.setLineDash([]);
      }

      const s = samplesRef.current;
      if (s.length > 1) {
        const n = s.length;
        const step = w / Math.max(n - 1, 1);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i < n; i++) ctx.lineTo(i * step, y(s[i]));
        ctx.lineTo((n - 1) * step, h);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const px = i * step, py = y(s[i]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc((n - 1) * step, y(s[n - 1]), 3, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [samplesRef, color, min, max, baseline]);

  return <canvas ref={canvasRef} className="sparkline-canvas" />;
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
