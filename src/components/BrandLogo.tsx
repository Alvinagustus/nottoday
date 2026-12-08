interface BrandLogoProps {
  variant?: 'full' | 'mark';
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({
  variant = 'full',
  size = 'md',
}: BrandLogoProps) {
  const iconDim =
    size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-8 h-8' : 'w-6 h-6';
  const textSize =
    size === 'sm'
      ? 'text-[16px]'
      : size === 'lg'
      ? 'text-[22px]'
      : 'text-[19px]';

  return (
    <span className="group inline-flex items-center gap-2.5 select-none text-[var(--ink-primary)]">
      {/* Bespoke Swiss Geometric N-Slash Monogram: 2 ink pillars + 1 Terracotta cut, zero overlap, no box */}
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={`${iconDim} shrink-0 nt-logo-mark transition-transform duration-150 ease-out group-hover:scale-[1.05]`}
      >
        <path d="M4 5H9V27H4V5Z" fill="currentColor" />
        <path d="M11 5H16.2L21 27H15.8L11 5Z" fill="var(--brand-primary)" />
        <path d="M23 5H28V27H23V5Z" fill="currentColor" />
      </svg>

      {variant === 'full' && (
        <span
          className={`inline-flex items-baseline font-bold tracking-[-0.03em] leading-none ${textSize}`}
        >
          <span>Not</span>
          <span className="font-medium text-[var(--ink-body)]">Today</span>
        </span>
      )}
    </span>
  );
}
