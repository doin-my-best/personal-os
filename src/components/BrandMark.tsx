/** The Doin' My Best mark: the day line with its dot. Sits on `.mark`, which sets --mark-bg. */
export function BrandMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="104 104 304 304" width={size} height={size} aria-hidden="true">
      <path d="M120 256H392" stroke="currentColor" strokeOpacity="0.4" strokeWidth="30" strokeLinecap="round" />
      <path d="M120 256H300" stroke="currentColor" strokeWidth="30" strokeLinecap="round" />
      <circle cx="300" cy="256" r="54" fill="var(--mark-bg)" />
      <circle cx="300" cy="256" r="36" fill="currentColor" />
    </svg>
  );
}
