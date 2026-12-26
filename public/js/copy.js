// Copy is maintained at the source. Translation must never mutate the text:
// a previous display-time "clean-up" layer silently removed words and could
// desynchronise the dictionaries from the rendered UI. Keep this as a tiny
// compatibility shim because older modules and the i18n observer import it.
export function cleanCopy(input) {
  return input == null ? input : String(input);
}
