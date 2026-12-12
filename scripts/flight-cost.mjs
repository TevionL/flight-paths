/**
 * Foundry expands a segment into snapped grid samples for terrain and action cost.
 * Project those samples onto the actual 3D line. Charging fractional progress keeps
 * the visual path, preview, and persisted per-step cost on the same scale.
 */
const MARKER = Symbol.for("flight-paths.distance-wrapper");
const EPSILON = 1e-8;

export function distanceMode() {
  return game.settings.get("flight-paths", "distanceMode") === "native" ? "native" : "euclidean";
}

export function pixelScale(document) {
  const scene = document.parent;
  return scene?.dimensions?.distancePixels || scene?.grid?.size / scene?.grid?.distance;
}

export function lineDistance(a, b, pixelsPerUnit) {
  return Math.hypot((b.x - a.x) / pixelsPerUnit, (b.y - a.y) / pixelsPerUnit, b.elevation - a.elevation);
}

function fraction(origin, end, sample, pixelsPerUnit) {
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const dz = (end.elevation - origin.elevation) * pixelsPerUnit;
  const den = dx * dx + dy * dy + dz * dz;
  if (den <= EPSILON) return 0;
  return ((sample.x - origin.x) * dx + (sample.y - origin.y) * dy +
    (sample.elevation - origin.elevation) * pixelsPerUnit * dz) / den;
}

function isNewFlight(point) {
  // Explicit costs are already settled history or decisions made by another module.
  return point.action === "fly" && point.cost === undefined;
}

export function priceFlights(path, measurement, pixelsPerUnit, baseline) {
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0
    || !measurement?.waypoints || measurement.waypoints.length !== path.length) return measurement;
  const measured = measurement.waypoints;
  let first = -1;
  for (let i = 1; i < path.length; i++) {
    if (!isNewFlight(path[i])) continue;
    const origin = path[i - 1];
    let j = i;
    while (path[j].intermediate && !path[j].explicit && !path[j].checkpoint
      && j + 1 < path.length && isNewFlight(path[j + 1])) j++;
    const end = path[j];
    const length = lineDistance(origin, end, pixelsPerUnit);
    if (!Number.isFinite(length)) { i = j; continue; }
    if (first < 0) first = i;
    let progress = 0;
    for (let k = i; k <= j; k++) {
      const ratio = fraction(origin, end, path[k], pixelsPerUnit);
      const next = k === j ? 1 : Math.min(1, Math.max(progress, Number.isFinite(ratio) ? ratio : progress));
      const segment = measured[k].backward;
      const distance = length * (next - progress);
      progress = next;
      if (!Number.isFinite(segment.cost)) continue; // Never turn an impassable square into a legal one.
      // Native distance is continuous, but the cost paid on a grid is quantized.
      // Divide out only the grid price, preserving terrain and action multipliers.
      const gridPrice = baseline?.waypoints?.[k]?.backward?.cost ?? segment.distance;
      const multiplier = gridPrice > EPSILON ? segment.cost / gridPrice : path[k].terrain?.difficulty ?? 1;
      segment.cost = distance === 0 ? 0 : distance * multiplier;
    }
    i = j;
  }
  if (first !== -1) {
    let cumulative = measured[first - 1].cost ?? 0;
    for (let k = first; k < measured.length; k++) {
      cumulative += measured[k].backward.cost;
      measured[k].cost = cumulative;
    }
    measurement.cost = cumulative;
  }
  return measurement;
}

export function installDistancePricing() {
  const prototype = CONFIG.Token.objectClass?.prototype ?? foundry.canvas.placeables.Token.prototype;
  const measure = prototype.measureMovementPath;
  if (!measure || measure[MARKER]) return;
  function measureFlightPath(path, options) {
    const result = measure.call(this, path, options);
    if (path.length > 1 && path.some(isNewFlight) && distanceMode() === "euclidean") {
      // TokenDocument measures the same steps without the Token's terrain cost function.
      // A grid may charge zero for 0→4 ft and a whole square for 4→5 ft.
      const baseline = this.document.parent?.grid?.isGridless ? null : this.document.measureMovementPath?.(path);
      return priceFlights(path, result, pixelScale(this.document), baseline);
    }
    return result;
  }
  Object.defineProperty(measureFlightPath, MARKER, {value: true});
  prototype.measureMovementPath = measureFlightPath;
}
