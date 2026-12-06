import './brand.css';

/** The app's glyph: the day line with its dot, in the accent color. */
export function BrandGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg className="brand-glyph" viewBox="0 0 28 12" width={(size * 28) / 12} height={size} aria-hidden="true">
      <path d="M2 6H26" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
      <path d="M2 6H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18" cy="6" r="3.6" fill="currentColor" />
    </svg>
  );
}

/** The glyph and the name, small and letterspaced like the eyebrows. `words={false}` shows the glyph alone. */
export function Brand({ size = 'sm', words = true, className = '' }: { size?: 'xs' | 'sm' | 'md'; words?: boolean; className?: string }) {
  const glyph = size === 'xs' ? 9 : size === 'sm' ? 10 : 12;
  return (
    <span className={`brand-lockup ${size} ${className}`} aria-label="Doin’ My Best" role="img">
      <BrandGlyph size={glyph} />
      {words && <span className="brand-words">Doin’ My Best</span>}
    </span>
  );
}
