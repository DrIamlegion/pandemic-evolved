/**
 * The game's own mark: the particle inside the response ring, the same drawing the tile carries
 * (`public/icon.svg`, which the favicon loads and `discord/icon.png` is rendered from), so the tab,
 * the command bar and the server are one identity.
 *
 * It is inline SVG and not an <img> of the tile for two reasons the palette makes worth the few
 * lines: the strokes have to take their colour from `--dna`/`--holo` like every other surface, and
 * the mark is drawn at 15-17px, where a raster would only cost a request to look soft.
 *
 * The six spokes are diameters rather than twelve spikes: the filled core covers their middle, so
 * one line yields the pair of spikes on either side.
 */
const SPOKES = [0, 30, 60, 90, 120, 150];

export function BrandMark() {
  return (
    <svg className="brand-emblem" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <circle cx="256" cy="256" r="206" fill="none" stroke="var(--holo)" strokeWidth="10" strokeOpacity="0.55" />
      <g fill="none" stroke="var(--dna)" strokeWidth="34" strokeLinecap="round">
        {SPOKES.map((angle) => (
          <path key={angle} d="M256 104V408" transform={`rotate(${angle} 256 256)`} />
        ))}
      </g>
      <circle cx="256" cy="256" r="92" fill="var(--dna)" />
    </svg>
  );
}
