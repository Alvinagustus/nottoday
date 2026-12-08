import { useEffect, useState } from 'react';

interface TypewriterPhraseProps {
  phrases: string[];
  typingMs?: number;
  deletingMs?: number;
  holdMs?: number;
}

export function TypewriterPhrase({
  phrases,
  typingMs = 68,
  deletingMs = 38,
  holdMs = 1900,
}: TypewriterPhraseProps) {
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charCount, setCharCount] = useState(phrases[0]?.length ?? 0);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (phrases.length <= 1) return;
    const current = phrases[phraseIdx % phrases.length] ?? '';

    if (!isDeleting && charCount === current.length) {
      const t = window.setTimeout(() => setIsDeleting(true), holdMs);
      return () => window.clearTimeout(t);
    }
    if (isDeleting && charCount === 0) {
      setIsDeleting(false);
      setPhraseIdx((prev) => (prev + 1) % phrases.length);
      return;
    }

    const delay = isDeleting ? deletingMs : typingMs;
    const t = window.setTimeout(() => {
      setCharCount((prev) => prev + (isDeleting ? -1 : 1));
    }, delay);
    return () => window.clearTimeout(t);
  }, [charCount, deletingMs, holdMs, isDeleting, phraseIdx, phrases, typingMs]);

  const current = phrases[phraseIdx % phrases.length] ?? '';
  const visible = current.slice(0, charCount);

  return (
    <span className="inline-flex items-baseline">
      <span>{visible}</span>
      <span
        aria-hidden="true"
        className="inline-block w-[3px] h-[0.88em] ml-1 rounded-full bg-[var(--brand-primary)] align-baseline animate-hw-caret"
      />
    </span>
  );
}
