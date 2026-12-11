export const WING_STYLES = Object.freeze([
  "auto", "none", "fey", "angel", "demon", "dragonfly", "bird", "flame", "airflow", "image"
]);

export const DEFAULT_APPEARANCE = Object.freeze({
  style: "auto", scale: 1, angle: 0, flutter: 1,
  imageLeft: "", imageRight: "", offsetX: 0, offsetY: 0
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

function imagePath(value) {
  return typeof value === "string" ? value.trim().slice(0, 2048) : "";
}

export function normalizeAppearance(appearance = {}) {
  const entry = appearance && typeof appearance === "object" ? appearance : {};
  return {
    style: canonicalWingStyle(entry.style) ?? DEFAULT_APPEARANCE.style,
    scale: bounded(entry.scale, DEFAULT_APPEARANCE.scale, 0.25, 3),
    angle: bounded(entry.angle, DEFAULT_APPEARANCE.angle, -90, 90),
    flutter: bounded(entry.flutter, DEFAULT_APPEARANCE.flutter, 0, 2.5),
    imageLeft: imagePath(entry.imageLeft),
    imageRight: imagePath(entry.imageRight),
    offsetX: bounded(entry.offsetX, DEFAULT_APPEARANCE.offsetX, -1, 1),
    offsetY: bounded(entry.offsetY, DEFAULT_APPEARANCE.offsetY, -1, 1)
  };
}
