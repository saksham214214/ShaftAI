import React, { useEffect, useRef, useState } from 'react';
import { Gamepad2, Pause, Play, RotateCcw, Sparkles, Volume2, VolumeX, X } from 'lucide-react';

interface InteractiveGameStudioProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerateAiGame: (prompt: string) => void;
}

type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

const HIGH_SCORE_KEY = 'deep_ai_relay_high_score';

export const InteractiveGameStudio: React.FC<InteractiveGameStudioProps> = ({
  isOpen,
  onClose,
  onGenerateAiGame,
}) => {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem(HIGH_SCORE_KEY) || 0));
  const [lives, setLives] = useState(3);
  const [muted, setMuted] = useState(false);
  const [customGamePrompt, setCustomGamePrompt] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState>('TITLE_MENU');
  const mutedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const keysRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    stateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const playTone = (freq: number, dur = 0.09, type: OscillatorType = 'triangle') => {
    if (mutedRef.current) return;
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch {
      // ignore audio lock
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let player = { x: 400, y: 400, r: 16, vx: 0, vy: 0, dashCd: 0 };
    let orbs: Array<{ x: number; y: number; r: number; value: number }> = [];
    let hazards: Array<{ x: number; y: number; vx: number; vy: number; r: number }> = [];
    let currentScore = 0;
    let currentLives = 3;
    let spawnTimer = 0;
    let hazardTimer = 0;
    let invuln = 0;

    const resetWorld = () => {
      player = { x: canvas.width / 2, y: canvas.height / 2, r: 15, vx: 0, vy: 0, dashCd: 0 };
      orbs = [
        { x: 180, y: 150, r: 10, value: 10 },
        { x: 620, y: 320, r: 10, value: 10 },
      ];
      hazards = [
        { x: 90, y: 90, vx: 135, vy: 110, r: 14 },
        { x: 700, y: 120, vx: -125, vy: 130, r: 14 },
      ];
      currentScore = 0;
      currentLives = 3;
      invuln = 0;
      setScore(0);
      setLives(3);
    };
    resetWorld();

    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current[e.code] = true;
      if (e.code === 'Space' && stateRef.current === 'PLAYING' && player.dashCd <= 0) {
        player.dashCd = 0.7;
        player.vx *= 1.9;
        player.vy *= 1.9;
        playTone(540, 0.08, 'sine');
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (stateRef.current === 'PLAYING') setGameState('PAUSED');
        else if (stateRef.current === 'PAUSED') setGameState('PLAYING');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let rafId = 0;
    let last = performance.now();

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const W = canvas.width;
      const H = canvas.height;

      // Crisp Light Grid Backdrop
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < W; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }
      for (let gy = 0; gy < H; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }

      if (stateRef.current === 'PLAYING') {
        const accel = 260;
        let ax = 0;
        let ay = 0;
        if (keysRef.current.ArrowLeft || keysRef.current.KeyA) ax -= 1;
        if (keysRef.current.ArrowRight || keysRef.current.KeyD) ax += 1;
        if (keysRef.current.ArrowUp || keysRef.current.KeyW) ay -= 1;
        if (keysRef.current.ArrowDown || keysRef.current.KeyS) ay += 1;

        if (ax !== 0 || ay !== 0) {
          const mag = Math.hypot(ax, ay);
          player.vx = (ax / mag) * accel;
          player.vy = (ay / mag) * accel;
        } else {
          player.vx *= 0.85;
          player.vy *= 0.85;
        }

        if (player.dashCd > 0) player.dashCd -= dt;
        if (invuln > 0) invuln -= dt;

        player.x = Math.max(player.r, Math.min(W - player.r, player.x + player.vx * dt));
        player.y = Math.max(player.r, Math.min(H - player.r, player.y + player.vy * dt));

        spawnTimer += dt;
        if (spawnTimer > 1.8 && orbs.length < 6) {
          spawnTimer = 0;
          orbs.push({
            x: 40 + Math.random() * (W - 80),
            y: 40 + Math.random() * (H - 80),
            r: 10,
            value: 10,
          });
        }

        hazardTimer += dt;
        if (hazardTimer > 8 && hazards.length < 7) {
          hazardTimer = 0;
          hazards.push({
            x: Math.random() > 0.5 ? 24 : W - 24,
            y: 40 + Math.random() * (H - 80),
            vx: (Math.random() > 0.5 ? 1 : -1) * (130 + currentScore * 0.2),
            vy: (Math.random() > 0.5 ? 1 : -1) * 125,
            r: 14,
          });
        }

        // Collect orbs
        orbs = orbs.filter((orb) => {
          const dist = Math.hypot(player.x - orb.x, player.y - orb.y);
          if (dist < player.r + orb.r) {
            currentScore += orb.value;
            setScore(currentScore);
            setHighScore((prev) => {
              const next = Math.max(prev, currentScore);
              localStorage.setItem(HIGH_SCORE_KEY, String(next));
              return next;
            });
            playTone(680, 0.08, 'sine');
            return false;
          }
          return true;
        });

        // Update hazards
        for (const h of hazards) {
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          if (h.x < h.r || h.x > W - h.r) h.vx *= -1;
          if (h.y < h.r || h.y > H - h.r) h.vy *= -1;

          if (invuln <= 0 && Math.hypot(player.x - h.x, player.y - h.y) < player.r + h.r) {
            currentLives -= 1;
            setLives(currentLives);
            invuln = 1.2;
            playTone(180, 0.18, 'sawtooth');
            if (currentLives <= 0) {
              setGameState('GAME_OVER');
            }
          }
        }
      }

      // Draw Energy Orbs
      for (const orb of orbs) {
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Draw Hazards
      for (const h of hazards) {
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fca5a5';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Draw Player Ship
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.globalAlpha = invuln > 0 && Math.floor(invuln * 10) % 2 === 0 ? 0.45 : 1;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, player.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, player.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-5xl h-[90dvh] bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
        {/* Top HUD Bar */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <Gamepad2 className="w-4 h-4 text-blue-600" />
            <span className="font-display text-sm font-semibold text-slate-900">
              ShaftAI Game Studio
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs font-medium text-slate-700 tabular-nums">
            <span>Score: <strong className="text-slate-900">{score}</strong></span>
            <span>Best: <strong className="text-blue-600">{highScore}</strong></span>
            <span>Shields: <strong className="text-rose-600">{lives}</strong></span>
          </div>

          <div className="flex items-center gap-1.5">
            {gameState === 'PLAYING' && (
              <button
                type="button"
                onClick={() => setGameState('PAUSED')}
                className="p-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              title={muted ? 'Unmute SFX' : 'Mute SFX'}
              className="p-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Game Studio"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Game Canvas & FSM Overlays (no backdrop-filter over canvas) */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center bg-slate-100 p-3">
          <canvas
            ref={canvasRef}
            width={800}
            height={480}
            className="w-full h-full max-w-[800px] max-h-[480px] object-contain rounded-xl border border-slate-300 bg-white shadow-sm"
          />

          {gameState === 'TITLE_MENU' && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full text-center shadow-xl space-y-4">
                {/* Inline SVG graphic title lockup */}
                <svg viewBox="0 0 280 56" className="w-56 mx-auto" aria-hidden="true">
                  <rect x="4" y="6" width="44" height="44" rx="12" fill="#2563eb" />
                  <circle cx="26" cy="28" r="10" fill="#ffffff" />
                  <circle cx="26" cy="28" r="4" fill="#0f172a" />
                  <text x="60" y="34" fill="#0f172a" fontSize="22" fontWeight="700" fontFamily="sans-serif">
                    RELAY RUNNER
                  </text>
                </svg>
                <p className="text-xs text-slate-600">
                  Move with WASD or Arrow Keys. Press Space to boost. Collect blue signal orbs and dodge red drones.
                </p>
                <button
                  type="button"
                  onClick={() => setGameState('PLAYING')}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Start Game</span>
                </button>
              </div>
            </div>
          )}

          {gameState === 'PAUSED' && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-xs w-full text-center shadow-xl space-y-3">
                <h3 className="font-display text-lg font-semibold text-slate-900">Paused</h3>
                <button
                  type="button"
                  onClick={() => setGameState('PLAYING')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGameState('TITLE_MENU')}
                  className="w-full px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
                >
                  Back to Title
                </button>
              </div>
            </div>
          )}

          {gameState === 'GAME_OVER' && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-xs w-full text-center shadow-xl space-y-3">
                <h3 className="font-display text-lg font-semibold text-slate-900">Signal Lost</h3>
                <p className="text-sm text-slate-700 tabular-nums">
                  Final Score: <strong>{score}</strong> · High Score: <strong>{highScore}</strong>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLives(3);
                    setScore(0);
                    setGameState('PLAYING');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Custom AI Game Generator Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!customGamePrompt.trim()) return;
            onGenerateAiGame(customGamePrompt.trim());
            onClose();
          }}
          className="px-4 py-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
        >
          <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
          <input
            type="text"
            value={customGamePrompt}
            onChange={(e) => setCustomGamePrompt(e.target.value)}
            placeholder="Or describe any custom 2D game to generate with AI (e.g. Chess, Space Invaders, Platformer)..."
            className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={!customGamePrompt.trim()}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            Build Custom Game
          </button>
        </form>
      </div>
    </div>
  );
};
