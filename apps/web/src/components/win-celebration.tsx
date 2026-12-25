import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IconTrophy } from '@tabler/icons-react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  shape: 'rect' | 'circle' | 'ribbon';
  alpha: number;
}

const COLORS = [
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#eab308',
];

function createBurst(
  originX: number,
  originY: number,
  count: number,
  angleCenter: number,
  spread: number,
  speedMin: number,
  speedMax: number,
): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = angleCenter + (Math.random() - 0.5) * spread;
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    const shapeRoll = Math.random();
    const shape: Particle['shape'] = shapeRoll < 0.55 ? 'rect' : shapeRoll < 0.8 ? 'ribbon' : 'circle';
    out.push({
      x: originX + (Math.random() - 0.5) * 30,
      y: originY + (Math.random() - 0.5) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: shape === 'ribbon' ? 5 + Math.random() * 4 : 7 + Math.random() * 7,
      h: shape === 'ribbon' ? 14 + Math.random() * 10 : 6 + Math.random() * 6,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
      rotation: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.24,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 0.08 + Math.random() * 0.14,
      shape,
      alpha: 1,
    });
  }
  return out;
}

export function WinCelebrationOverlay({
  active,
  onDone,
}: {
  active: boolean;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const w = window.innerWidth;
    const h = window.innerHeight;
    const particles: Particle[] = [
      // Left cannon
      ...createBurst(0, h * 0.72, 65, -Math.PI * 0.28, 0.75, 11, 23),
      // Right cannon
      ...createBurst(w, h * 0.72, 65, -Math.PI * 0.72, 0.75, 11, 23),
      // Center-top shower
      ...createBurst(w * 0.5, h * 0.2, 55, -Math.PI * 0.5, Math.PI * 1.4, 5, 15),
    ];

    const secondWaveTimer = window.setTimeout(() => {
      particles.push(
        ...createBurst(w * 0.25, h * 0.35, 35, -Math.PI * 0.5, Math.PI * 1.2, 6, 15),
        ...createBurst(w * 0.75, h * 0.35, 35, -Math.PI * 0.5, Math.PI * 1.2, 6, 15),
      );
    }, 450);

    const start = performance.now();
    const duration = 3600;
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      const fadeStart = duration - 900;
      const globalFade = elapsed > fadeStart ? Math.max(0, 1 - (elapsed - fadeStart) / 900) : 1;

      for (const p of particles) {
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.36;
        p.x += p.vx + Math.sin(p.tilt) * 0.9;
        p.y += p.vy;
        p.rotation += p.vRot;
        p.tilt += p.vTilt;

        const alpha = p.alpha * globalFade;
        if (alpha <= 0.01 || p.y > window.innerHeight + 40) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, Math.cos(p.tilt) * 0.75 + 0.25);
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }

      if (elapsed < duration) {
        raf = requestAnimationFrame(tick);
      } else {
        onDone();
      }
    };

    raf = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('resize', resize);
      window.clearTimeout(secondWaveTimer);
      cancelAnimationFrame(raf);
    };
  }, [active, onDone]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div className="fixed inset-x-0 top-12 flex justify-center px-4">
        <div
          className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-white/95 px-6 py-3.5 shadow-2xl backdrop-blur"
          style={{ animation: 'cluberpWinPop 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md">
            <IconTrophy size={24} stroke={2} />
          </span>
          <div>
            <p className="text-lg font-extrabold tracking-tight text-emerald-700">Congratulations!</p>
            <p className="text-xs font-medium text-slate-600">Victory recorded for the team</p>
          </div>
        </div>
      </div>
      <style>{`
        @keyframes cluberpWinPop {
          0% { opacity: 0; transform: translateY(-20px) scale(0.86); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>,
    document.body,
  );
}
