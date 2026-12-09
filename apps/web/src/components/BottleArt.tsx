/**
 * Drawn bottle shown when a product has no photo yet: a quiet, on-brand placeholder
 * (gold glass on a warm ground) so the shop never shows a broken image.
 */
const GROUNDS = ["#efe6d2", "#e9e1d6", "#ece4dc", "#e6e0d0", "#f0e8dc"];

export function BottleArt({ seed, label, className = "" }: { seed: string; label?: string; className?: string }) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const ground = GROUNDS[h % GROUNDS.length];
  const shape = h % 3; // three bottle shapes
  return (
    <svg viewBox="0 0 300 375" role="img" aria-label={label ?? ""} className={`block size-full ${className}`} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`g-${h}`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#e3c873" />
          <stop offset="0.55" stopColor="#c9a646" />
          <stop offset="1" stopColor="#8f6f22" />
        </linearGradient>
        <linearGradient id={`s-${h}`} x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="300" height="375" fill={ground} />
      <ellipse cx="150" cy="318" rx="78" ry="10" fill="#000" opacity="0.08" />
      {shape === 0 && (
        <g>
          <rect x="128" y="70" width="44" height="34" rx="3" fill="#1c1a17" />
          <rect x="138" y="104" width="24" height="16" fill="#8f6f22" />
          <rect x="88" y="120" width="124" height="196" rx="10" fill={`url(#g-${h})`} />
          <rect x="98" y="130" width="22" height="176" rx="6" fill={`url(#s-${h})`} />
        </g>
      )}
      {shape === 1 && (
        <g>
          <circle cx="150" cy="84" r="22" fill="#1c1a17" />
          <rect x="140" y="104" width="20" height="20" fill="#8f6f22" />
          <path d="M150 124c58 0 84 44 84 96s-26 96-84 96-84-44-84-96 26-96 84-96z" fill={`url(#g-${h})`} />
          <path d="M100 170c8-22 22-30 34-32-14 18-20 56-18 120-14-22-22-56-16-88z" fill={`url(#s-${h})`} />
        </g>
      )}
      {shape === 2 && (
        <g>
          <rect x="132" y="58" width="36" height="52" rx="2" fill="#1c1a17" />
          <rect x="140" y="110" width="20" height="14" fill="#8f6f22" />
          <path d="M104 124h92l18 192H86z" fill={`url(#g-${h})`} />
          <path d="M112 134h18l-10 172h-22z" fill={`url(#s-${h})`} />
        </g>
      )}
      <text x="150" y="232" textAnchor="middle" fontFamily="Georgia, serif" fontSize="15" letterSpacing="5" fill="#1c1a17" opacity="0.7">
        LUXORA
      </text>
    </svg>
  );
}

/** A product photo, or the drawn bottle if there is none. */
export function ProductImage({ url, alt, seed, className = "" }: { url?: string | null; alt: string; seed: string; className?: string }) {
  if (url) {
    // Product photos come from the catalogue's file storage (any host), so a plain <img> is used
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={alt} loading="lazy" className={`block size-full object-cover ${className}`} />;
  }
  return <BottleArt seed={seed} label={alt} className={className} />;
}
