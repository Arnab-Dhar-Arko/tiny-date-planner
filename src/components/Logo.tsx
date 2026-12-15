/** TravelTab mark: a luggage tag that doubles as a torn receipt. */
export function Logo({ size = 40, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 148 148" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} className="logo">
      <rect width="148" height="148" rx="34" fill="#c80053" />
      <g transform="translate(-5 6)">
        <g transform="rotate(-12 74 76)">
          <path d="M52 38 L63 27 H85 L96 38 V110 L90.5 116 L85 110 L79.5 116 L74 110 L68.5 116 L63 110 L57.5 116 L52 110 Z" fill="#ffffff" />
          <circle cx="74" cy="39" r="6.5" fill="#c80053" />
          <rect x="61" y="56" width="26" height="7" rx="3.5" fill="#f3b3cc" />
          <rect x="61" y="70" width="17" height="7" rx="3.5" fill="#f3b3cc" />
          <path d="M60 92 H88" stroke="#c80053" strokeWidth="5" strokeLinecap="round" strokeDasharray="1 8" />
        </g>
        <path d="M70 39 C78 20 98 14 114 22" fill="none" stroke="#ffd36b" strokeWidth="5.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
