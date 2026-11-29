import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APP_NAME, BrandLogo } from './BrandMark';

const SPLASH_HOLD_MS = 2600;
const SPLASH_FADE_MS = 400;
const SPLASH_START_DELAY_MS = 40;

interface SplashIntroProps {
  onDone: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const SplashIntro: React.FC<SplashIntroProps> = ({ onDone }) => {
  const [started, setStarted] = useState(false);
  const [fading, setFading] = useState(false);
  const doneRef = useRef(false);
  const fadingRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  const startFade = useCallback(() => {
    if (doneRef.current || fadingRef.current) return;
    fadingRef.current = true;
    setFading(true);
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    fadeTimerRef.current = window.setTimeout(finish, SPLASH_FADE_MS);
  }, [finish]);

  useEffect(() => {
    if (prefersReducedMotion()) {
      finish();
      return;
    }

    const startTimer = window.setTimeout(() => {
      setStarted(true);
      holdTimerRef.current = window.setTimeout(startFade, SPLASH_HOLD_MS);
    }, SPLASH_START_DELAY_MS);

    return () => {
      window.clearTimeout(startTimer);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
    };
  }, [finish, startFade]);

  useEffect(() => {
    // Capture phase ensures Space, Enter, and Escape skip the splash without triggering studio shortcuts or playback.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        startFade();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [startFade]);

  if (prefersReducedMotion()) return null;

  return (
    <div
      role="status"
      aria-label={`${APP_NAME} loading`}
      onClick={startFade}
      style={{ transitionDuration: `${SPLASH_FADE_MS}ms` }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-app text-ink select-none cursor-pointer transition-opacity ease-out ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle warm ambient glow matching Fahad Captionit's amber/orange palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-72 w-72 rounded-full bg-gradient-to-br from-amber-500/18 via-orange-500/8 to-transparent blur-3xl"
      />

      <div className="relative flex flex-col items-center px-6 text-center">
        <div className="relative overflow-hidden rounded-[22px] shadow-lg shadow-amber-500/15">
          <BrandLogo size={88} animated={started} className="block" />
          {started && (
            <span
              aria-hidden="true"
              className="fc-splash-sheen pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            />
          )}
        </div>

        <div className={started ? 'fc-splash-wordmark mt-5 flex flex-col items-center' : 'mt-5 flex flex-col items-center opacity-0'}>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Fahad{' '}
            <span className="bg-gradient-to-r from-[#F59E0B] to-[#EA580C] bg-clip-text text-transparent">
              Captionit
            </span>
          </h1>
          <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            Urdu &amp; Punjabi captions
          </p>
        </div>

        <div className="mt-7 h-1 w-44 overflow-hidden rounded-full bg-slate-800/70">
          {started && (
            <div className="fc-splash-progress h-full w-full rounded-full bg-gradient-to-r from-amber-400 via-amber-500 to-orange-600" />
          )}
        </div>

        <p className="mt-4 text-[11px] text-slate-500">
          Click or press Esc to skip
        </p>
      </div>
    </div>
  );
};
