/**
 * The game's BSL-4 mark: the dark badge, the red containment hexagon and the twelve-ray pathogen
 * core. It is the same drawing the tab carries (`public/favicon.svg`), so the tile, the setup
 * lockup, the command bar and the result card cannot drift apart.
 *
 * It is inline SVG and not an <img> of the tile because the mark is drawn at 20-38px, where a
 * raster would only cost a request to look soft.
 *
 * The three colours are the mark's own, not chrome tokens: an identity badge is fixed, so it must
 * not take on the tint of the surface it is stamped onto.
 */
const BADGE = "#111316";
const HEX = "#d94848";
const CORE = "#e07b39";

/** A regular hexagon on the 512 grid, point up: circumradius 195.4, so the flat sides sit at
 *  x 86.8 / 425.2 and the points at y 60.6 / 451.4. The 20px stroke is the tile's thickness. */
const HEX_POINTS = "425.2 353.7 256 451.4 86.8 353.7 86.8 158.3 256 60.6 425.2 158.3";

/** Twelve 23px rays every 30°, round-capped. The cap centre sits at r 117 so the tips reach
 *  r 128.5; the core disc at r 59 swallows the inner ends, which is why one line per ray is enough. */
const RAYS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

export function BrandLogo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `brand-logo ${className}` : "brand-logo"}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="256" cy="256" r="256" fill={BADGE} />
      <polygon points={HEX_POINTS} fill="none" stroke={HEX} strokeWidth="20" strokeLinejoin="miter" />
      <g stroke={CORE} strokeWidth="23" strokeLinecap="round">
        {RAYS.map((angle) => (
          <path key={angle} d="M256 256V139" transform={`rotate(${angle} 256 256)`} />
        ))}
      </g>
      <circle cx="256" cy="256" r="59" fill={CORE} />
    </svg>
  );
}
