/**
 * The bureau wax seal, drawn by hand as SVG: a scalloped wax edge, an inner
 * ring, and the SB monogram. Used in the masthead and on sealed states.
 */
export function Seal({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label="SealedBureau wax seal"
    >
      <defs>
        <radialGradient id="seal-wax" cx="38%" cy="34%" r="80%">
          <stop offset="0%" stopColor="#B04A36" />
          <stop offset="55%" stopColor="#9A3324" />
          <stop offset="100%" stopColor="#7C2718" />
        </radialGradient>
      </defs>
      <path
        fill="url(#seal-wax)"
        d="M50 3
           C55 3 57 7 62 8 C67 9 70 5 75 8 C80 11 79 16 83 19
           C87 22 92 21 94 26 C96 31 92 35 94 40 C96 45 100 48 98 53
           C96 58 91 59 90 64 C89 69 92 74 88 78 C84 82 79 80 75 83
           C71 86 71 91 66 93 C61 95 58 91 53 92 C48 93 45 97 40 95
           C35 93 35 88 30 86 C25 84 20 86 16 82 C12 78 14 73 11 69
           C8 65 3 64 3 59 C3 54 7 51 6 46 C5 41 1 37 4 32
           C7 27 12 28 15 24 C18 20 16 15 20 11 C24 7 29 10 33 8
           C37 6 38 2 43 2 C46 2 47 3 50 3 Z"
      />
      <circle cx="50" cy="50" r="34" fill="none" stroke="#F4EFE6" strokeOpacity="0.85" strokeWidth="1.6" />
      <circle cx="50" cy="50" r="30.5" fill="none" stroke="#F4EFE6" strokeOpacity="0.45" strokeWidth="0.8" />
      <text
        x="50"
        y="58"
        textAnchor="middle"
        fontFamily="Fraunces, Georgia, serif"
        fontWeight="600"
        fontSize="25"
        letterSpacing="1"
        fill="#F4EFE6"
      >
        SB
      </text>
      <path d="M34 66 H66" stroke="#F4EFE6" strokeOpacity="0.7" strokeWidth="1.2" />
      <circle cx="50" cy="71" r="1.6" fill="#F4EFE6" fillOpacity="0.8" />
    </svg>
  );
}
