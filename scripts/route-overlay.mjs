/**
 * Private, purely visual route preview. Only the planner's own positions are
 * projected. No fog / obstacle lookups or replicated canvas objects are used.
 */
const NS = "http://www.w3.org/2000/svg";
const INK = "#150e15", IVORY = "#fff1d7", GOLD = "#edc683", RED = "#ff7c66";
const display = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});
const valid = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const at = p => "translate(" + p.x + " " + p.y + ")";

function add(parent, type, attrs, text) {
  const node = document.createElementNS(NS, type);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function line(parent, d, stroke, width, attrs = {}) {
  return add(parent, "path", {d, fill: "none", stroke, "stroke-width": width, ...attrs});
}

function label(parent, value, {x = 0, y = 0, color = IVORY, size = 13, serif = false} = {}) {
  add(parent, "text", {
    x, y, fill: color, "font-size": size, "text-anchor": "middle", "font-weight": 600,
    "dominant-baseline": "central", "font-family": serif ? "Georgia,serif" : '"Segoe UI","Microsoft YaHei",sans-serif'
  }, value);
}

function ring(parent, r, fill, stroke, width, attrs = {}) {
  add(parent, "circle", {r, fill, stroke, "stroke-width": width, ...attrs});
}

function drawRange(parent, center, radius) {
  const g = add(parent, "g", {transform: at(center), opacity: 0.78});
  ring(g, radius, "none", "#160e13", 3, {opacity: 0.68});
  ring(g, radius, "none", GOLD, 1.4, {"stroke-dasharray": "9 5"});
  if (radius < 46) return;
  for (const [x, y] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
    line(g, "M0 -4 3 0 0 4 -3 0Z", GOLD, 1.1, {transform: at({x, y}), fill: INK});
  }
}

function drawSegment(parent, from, to, tone, later) {
  const length = distance(from, to);
  if (length < 1) return;
  const angle = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  const g = add(parent, "g", {transform: at(from) + " rotate(" + angle + ")", opacity: later ? 0.72 : 1});
  const d = "M0 0H" + length;
  line(g, d, INK, 5, {opacity: 0.77});
  line(g, d, tone, 2.3, later ? {"stroke-dasharray": "6 6"} : {});
  if (length > 65) {
    line(g, "M-7 -5 6 0 -7 5 -4 0Z", INK, 1.4, {transform: at({x: length / 2, y: 0}), fill: tone});
  }
}

function drawMarker(parent, p, selected, tone) {
  const g = add(parent, "g", {transform: at(p)});
  const r = selected ? 14 : 11;
  if (selected) {
    ring(g, 17.4, INK, tone, 0.8, {opacity: 0.93});
    for (const angle of [90, 180, 270, 0]) {
      line(g, "M-3 -16 0 -22 3 -16 0 -13Z", INK, 1,
        {transform: "rotate(" + angle + ")", fill: tone});
    }
  }
  ring(g, r, selected ? "#591827" : "#1d1319", INK, 4);
  ring(g, r, "none", tone, selected ? 2 : 1.5);
  line(g, "M" + (-r + 3) + " 0 a" + (r - 3) + " " + (r - 3) + " 0 0 1 " + (r * 2 - 6) + " 0",
    IVORY, 0.8, {opacity: 0.4});
  label(g, p.i + 1, {serif: true, size: selected ? 15 : 12});
  if (p.stop) {
    add(g, "rect", {x: r - 5, y: r - 5, width: 14, height: 14, rx: 3, fill: INK, stroke: GOLD});
    line(g, "M-2 -3V3 M2 -3V3", IVORY, 1.9, {transform: at({x:r+2, y:r+2})});
  }
}

// Put labels on the least crowded side of a marker. Coordinates stay in client
// pixels across zooms, so the drag target is always exactly at the token center.
function callout(parent, target, rows, tone, bounds, occupied, length, direction = -1) {
  const measure = value => Array.from(value).reduce((n, c) => n + (c.codePointAt(0) > 255 ? 13 : 8), 0);
  const w = Math.min(bounds.width - 6, Math.max(58, 20 + Math.max(...rows.map(measure))));
  const h = 8 + rows.length * 16;
  if (w < 28 || bounds.height < h + 6) return;
  let best;
  for (const dy of [direction, -direction]) {
    for (const dx of [0, 1, -1]) {
      const desiredX = target.x + dx * (w / 2 + 30);
      const desiredY = target.y + dy * (length + h / 2);
      const x = Math.max(bounds.left + 3 + w / 2, Math.min(bounds.right - 3 - w / 2, desiredX));
      const y = Math.max(bounds.top + 3 + h / 2, Math.min(bounds.bottom - 3 - h / 2, desiredY));
      const overlaps = occupied.filter(q => Math.abs(q.x - x) < w / 2 + (q.w ?? 36) / 2
        && Math.abs(q.y - y) < h / 2 + (q.h ?? 36) / 2).length;
      const score = overlaps * 300 + Math.abs(desiredX - x) + Math.abs(desiredY - y)
        + (dy === direction ? 0 : 16) + Math.abs(dx) * 8;
      if (!best || score < best.score) best = {x,y,score};
    }
  }
  const {x,y} = best;
  if (Math.abs(y - target.y) < 19 + h / 2 && Math.abs(x - target.x) < 19 + w / 2) return;
  const d = "M" + target.x + " " + target.y + "L" + x + " " + y;
  line(parent, d, INK, 3);
  line(parent, d, tone, 1.3, {"stroke-dasharray": "3 3"});
  const g = add(parent, "g", {transform: at(best)});
  const u = w / 2, v = h / 2;
  const frame = "M" + (5-u) + " " + -v + "h" + (w-10) + "l5 5v" + (h-10) + "l-5 5h" + (10-w) + "l-5 -5v" + (10-h) + "Z";
  line(g, frame, INK, 3.7, {fill: INK});
  line(g, frame, tone, 1);
  rows.forEach((row, i) => label(g, row, {y: 12 - v + i*16, color: i ? tone : IVORY, size: i ? 11 : 13}));
  occupied.push({x,y,w,h});
}

export function createRouteOverlay(token) {
  const board = document.getElementById("board");
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "flight-paths-route-overlay");
  svg.style.cssText = "position:fixed;pointer-events:none!important;overflow:hidden;user-select:none;z-index:0;display:block";
  // The board and route sit beneath the UI, never on top of the chat / planner.
  if (board?.parentElement) board.after(svg);
  else document.body.prepend(svg);
  let disposed = false;

  function project(point) {
    if (!valid(point)) return null;
    const center = token.document.getCenterPoint(point);
    const p = canvas.clientCoordinatesFromCanvas(center);
    return valid(p) ? {x:p.x, y:p.y} : null;
  }

  function update({start, points = [], index = -1, blocked, radius, origin = start, unit = "", limit, stopAt = -1}) {
    if (disposed) return;
    if (canvas.ready === false || token.destroyed || token.visible === false || !valid(start)
      || (token.document.hidden && !game.user.isGM)) {
      svg.replaceChildren();
      return;
    }
    const rect = board?.getBoundingClientRect();
    const left = Math.max(0, rect?.left ?? 0), top = Math.max(0, rect?.top ?? 0);
    const right = Math.min(window.innerWidth, rect?.right ?? window.innerWidth);
    const bottom = Math.min(window.innerHeight, rect?.bottom ?? window.innerHeight);
    const width = right-left, height = bottom-top;
    const bounds = {left, top, right, bottom, width, height};
    const isOnScreen = p => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
    if (width <= 0 || height <= 0) return svg.replaceChildren();
    Object.assign(svg.style, {left:left+"px", top:top+"px", width:width+"px", height:height+"px"});
    svg.setAttribute("viewBox", [left,top,width,height].join(" "));
    const output = document.createDocumentFragment();
    const startScreen = project(start);
    if (!startScreen) return svg.replaceChildren();
    const tone = blocked ? RED : GOLD;
    if (Number.isFinite(radius) && radius > 0) {
      const projectedOrigin = project(origin ?? start);
      const density = canvas.dimensions?.distancePixels ?? canvas.scene.grid.size / canvas.scene.grid.distance;
      const r = radius * density * (canvas.stage?.scale?.x ?? 1);
      if (projectedOrigin && Number.isFinite(r) && r > 1
        && r <= distance(projectedOrigin, {x:left, y:top}) + Math.hypot(width,height)) {
        drawRange(output, projectedOrigin, r);
      }
    }

    const marks = [];
    let previous = startScreen;
    for (let i = 0; i < points.length; i++) {
      const p = project(points[i]);
      if (!p) return svg.replaceChildren();
      drawSegment(output, previous, p, tone, stopAt >= 0 && i > stopAt);
      marks.push({...p, i, stop:i === stopAt || points[i].stop === true});
      previous = p;
    }
    if (marks.length && !marks.some(p => distance(p,startScreen) < 22)) {
      line(output, "M0 -6 6 0 0 6 -6 0Z", INK, 2, {transform: at(startScreen), fill:GOLD});
    }
    const chosen = marks[index];
    const limitScreen = project(limit);
    const occupied = [...marks, startScreen];
    if (limitScreen) occupied.push(limitScreen);
    if (chosen && isOnScreen(chosen)) {
      const elevation = points[index].elevation;
      const delta = elevation - (points[index-1] ?? start).elevation;
      const steps = Math.abs(delta) / (canvas.scene.grid.distance || 1);
      const rise = 33 + Math.min(24, steps * 4);
      const suffix = String(unit).slice(0, 12);
      const rows = [(display.format(elevation) + " " + suffix).trim()];
      if (Math.abs(delta) > 1e-6) rows.push((delta > 0 ? "↑ " : "↓ ") + display.format(Math.abs(delta)));
      const stacked = marks.filter(p => distance(p,chosen) < 19);
      if (stacked.length > 1) {
        rows.push(stacked.slice(0,4).map(p => "#" + (p.i + 1)).join(" ") + (stacked.length > 4 ? " …" : ""));
      }
      callout(output, chosen, rows, tone, bounds, occupied, rise, delta < 0 ? 1 : -1);
    }
    if (limitScreen && isOnScreen(limitScreen)) {
      const name = /^(cn|zh|tw)/i.test(game.i18n.lang) ? "最远可达" : "Limit";
      callout(output, limitScreen, [name], GOLD, bounds, occupied, 32, 1);
      line(output, "M0 -9 7 0 0 9 -7 0Z", INK, 4, {transform: at(limitScreen), fill:GOLD});
      line(output, "M0 -5 3 0 0 5 -3 0Z", IVORY, 1, {transform: at(limitScreen), fill:INK});
    }
    // One medallion per projected position. The planner's selected point wins.
    const visible = [];
    for (const p of [chosen, ...marks]) {
      if (p && !visible.some(m => distance(m,p) < 19)) visible.push(p);
    }
    for (const p of visible.reverse()) drawMarker(output, p, p === chosen, tone);
    svg.replaceChildren(output);
  }

  return {update, destroy() { disposed = true; svg.remove(); }};
}
