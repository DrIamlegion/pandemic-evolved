/** The map tooltip's geometry, in one place because two places depend on it: the plate is drawn
 *  with these numbers, and the dev audit derives its margins from them. A second copy of any of
 *  these figures is a copy that can drift out of step with the drawing.
 */

/** Gap between the plate and the map's edge, in map units. The plate is clamped this far inside
 *  the frame, so on screen the gap shrinks with the map — 1.8px on the 440px map at the 1024
 *  floor — which is why it is kept in map units and not in pixels. */
export const TIP_STANDOFF = 4;

/** Leading of one figures row, in screen pixels: the plate's height grows by one step per extra
 *  row, and each row's baseline sits one step below the last. */
export const TIP_LINE_STEP = 13;
