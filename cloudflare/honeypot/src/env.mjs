/** `DRY_RUN` may arrive as a Wrangler var string or as a real boolean in the tests. */
export function isOn(value) {
  return value === true || ["1", "true", "yes", "on"].includes(String(value ?? "").toLowerCase());
}
