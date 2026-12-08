import { useEffect, useState } from 'react';

interface KineticPhraseRotatorProps {
  phrases: string[];
  holdMs?: number;
  transitionMs?: number;
  className?: string;
}

type MotionPhase = 'visible' | 'exiting' | 'entering';

export function KineticPhraseRotator({
  phrases,
  holdMs = 2300,
  transitionMs = 340,
  className = '',
}: KineticPhraseRotatorProps) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<MotionPhase>('visible');

  useEffect(() => {
    if (phrases.length <= 1) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let holdTimer: number | undefined;
    let swapTimer: number | undefined;
    let settleTimer: number | undefined;

    const scheduleCycle = () => {
      holdTimer = window.setTimeout(() => {
        if (document.visibilityState === 'hidden') {
          scheduleCycle();
          return;
        }
        if (prefersReducedMotion) {
          setIndex((prev) => (prev + 1) % phrases.length);
          scheduleCycle();
          return;
        }

        setPhase('exiting');
        swapTimer = window.setTimeout(() => {
          setIndex((prev) => (prev + 1) % phrases.length);
          setPhase('entering');
          settleTimer = window.setTimeout(() => {
            setPhase('visible');
            scheduleCycle();
          }, 30);
        }, transitionMs);
      }, holdMs);
    };

    scheduleCycle();

    return () => {
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      if (swapTimer !== undefined) window.clearTimeout(swapTimer);
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    };
  }, [holdMs, phrases.length, transitionMs]);

  const currentPhrase = phrases[index % phrases.length] ?? '';

  const motionStyle: React.CSSProperties =
    phase === 'exiting'
      ? {
          opacity: 0,
          filter: 'blur(9px)',
          transform: 'translateY(-10px) scale(0.98)',
          transition: `opacity ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), filter ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }
      : phase === 'entering'
        ? {
            opacity: 0,
            filter: 'blur(9px)',
            transform: 'translateY(12px) scale(0.98)',
            transition: 'none',
          }
        : {
            opacity: 1,
            filter: 'blur(0px)',
            transform: 'translateY(0) scale(1)',
            transition: `opacity ${transitionMs + 80}ms cubic-bezier(0.22, 1, 0.36, 1), filter ${transitionMs + 80}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${transitionMs + 80}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          };

  return (
    <span
      className={`inline-block will-change-[opacity,filter,transform] ${className}`}
      style={{
        fontFamily: "'Instrument Serif', Georgia, serif",
        fontStyle: 'italic',
        fontWeight: 400,
        letterSpacing: '-0.01em',
        ...motionStyle,
      }}
    >
      {currentPhrase}
    </span>
  );
}
