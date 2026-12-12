export const WING_STYLES = Object.freeze([
  "auto", "none", "fey", "angel", "demon", "dragonfly", "bird", "flame", "airflow", "image"
]);

export const WING_PRESETS = Object.freeze(["natural", "light", "heavy", "float"]);
export const DEFAULT_APPEARANCE = Object.freeze({
  style: "auto", scale: 1, angle: 0, flutter: 1,
  imageLeft: "", imageRight: "", offsetX: 0, offsetY: 0,
  preset: "natural", frequency: 1, beat: 1, beatInterval: 4, phase: 24,
  rootX: 0, rootY: 0.5, split: 0, fold: 0.42
});

export function canonicalWingStyle(style) {
  switch (style) {
    case "feather": return "bird";
    case "bat": return "demon";
    default: return WING_STYLES.includes(style) ? style : null;
  }
}

function bounded(value, fallback, min, max) {
  if (value == null || (typeof value === "string" && !value.trim())) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

/** Only world-accessible paths. Do not replicate local paths or inline image data via flags. */
export function imagePath(value) {
  if (typeof value !== "string") return "";
  const path = value.trim();
  if (path.length > 2048 || /[\u0000-\u001f\\]/u.test(path) || path.startsWith("//")) return "";
  if (/^[a-z][a-z\d+.-]*:/iu.test(path) && !/^https?:\/\//iu.test(path)) return "";
  return path;
}

export function normalizeAppearance(appearance = {}) {
  const entry = appearance && typeof appearance === "object" ? appearance : {};
  const num = (key, min, max) => bounded(entry[key], DEFAULT_APPEARANCE[key], min, max);
  const split = num("split", 0, 0.95);
  return {
    style: canonicalWingStyle(entry.style) ?? DEFAULT_APPEARANCE.style,
    preset: WING_PRESETS.includes(entry.preset) ? entry.preset : DEFAULT_APPEARANCE.preset,
    scale: num("scale", 0.25, 3), angle: num("angle", -90, 90), flutter: num("flutter", 0, 2.5),
    imageLeft: imagePath(entry.imageLeft), imageRight: imagePath(entry.imageRight),
    offsetX: num("offsetX", -1, 1), offsetY: num("offsetY", -1, 1),
    frequency: num("frequency", 0.1, 3), beat: num("beat", 0, 2.5), beatInterval: num("beatInterval", 1, 20),
    phase: num("phase", 0, 180), rootX: num("rootX", 0, 0.5), rootY: num("rootY", 0, 1),
    split: split ? Math.max(0.05, split) : 0, fold: num("fold", 0, 1)
  };
}
