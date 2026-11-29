/** The tooltip's figures, as the rows they are drawn on: every part on one line on a wide
 *  map, and the first part on a row of its own on a narrow one, where a single line would
 *  fill most of the map. Nothing is abbreviated — stacking is what lets the plate shrink
 *  without losing a word, so the row count is worth pinning down in a test.
 */
export function tooltipLines(parts: string[], compact: boolean): string[] {
  if (!compact || parts.length < 2) return [parts.join(" · ")];
  return [parts[0], parts.slice(1).join(" · ")];
}
