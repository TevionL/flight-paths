import {imagePath, normalizeAppearance} from "./appearance.mjs";
import {advanceClock, cueClock, makeClock, wingAnchor, wingFrame, wingParts, wingPose} from "./wing-art.mjs";

const limit = value => Math.max(-1, Math.min(1, Math.round(value * 100) / 100));

/** Self-contained, private preview. The editor owns saving and must call destroy on close. */
export function mountWingPreview(container, appearance, token) {
  const surface = document.createElement("canvas");
  const zh = /^(cn|zh|tw)(?:$|[-_])/i.test(game.i18n.lang);
  const reduced = game.settings.get("flight-paths", "reduceMotion")
    || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const artName = token?.document?.texture?.src;
  const ctx = surface.getContext("2d");
  const listener = new AbortController();
  const opt = {signal: listener.signal};
  const cache = new Map();
  const start = performance.now();
  let style, parts, frameId, body, clock, pointer;
  let dead = false, width = 0, height = 0, fallback = false, generation = 0;
  let portrait, lastQueue = -1, signature, origin = start;
  const label = zh ? "拖动以对齐翼根" : "Drag to align the wings";
  surface.style.cssText = "display:block;width:100%;height:100%;touch-action:none;cursor:grab;border:none;";
  surface.setAttribute("aria-label", label);
  surface.title = label;
  container.replaceChildren(surface);

  function load(src) {
    if (!src) return Promise.reject(new Error("No image"));
    if (!cache.has(src)) cache.set(src, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image unavailable"));
      image.src = src;
    }));
    return cache.get(src);
  }
  if (imagePath(artName)) load(artName).then(image => {
    if (!dead) { portrait = image; paint(performance.now()); }
  }).catch(() => {});

  async function prepare(revision) {
    const specs = wingParts(style, !reduced);
    try {
      const imgs = await Promise.all(specs.map(p => load(p.path)));
      if (dead || generation !== revision) return;
      if (style.split && specs[0]?.split && imgs[0].naturalWidth < 20) throw new Error("Too narrow");
      parts = specs.map((part, i) => ({
        part, image: imgs[i], frame: wingFrame(part, imgs[i].naturalWidth, imgs[i].naturalHeight)
      })).reverse();
      paint(performance.now());
    } catch {
      if (dead || generation !== revision) return;
      fallback = true;
      if (style.style === "image") {
        style = {...style, style: "bird", rootX: 0, rootY: .5};
        await prepare(revision);
      } else paint(performance.now());
    }
  }

  function update(next) {
    if (dead) return;
    const fresh = normalizeAppearance(next);
    if (fresh.style === "auto") fresh.style = !token || Number(token.actor?._source?.system?.attributes?.movement?.fly) > 0
      ? "bird" : "none";
    const key = JSON.stringify([fresh.style, fresh.imageLeft, fresh.imageRight, fresh.split]);
    const now = performance.now();
    if (key !== signature) {
      signature = key;
      style = fresh;
      origin = now;
      lastQueue = -1;
      parts = [];
      fallback = false;
      clock = makeClock(now, style, 0);
      void prepare(++generation);
    } else {
      if (style.beatInterval !== fresh.beatInterval) clock.scheduled = now + fresh.beatInterval * 1000;
      style = fallback && fresh.style === "image" ? {...fresh, style: "bird", rootX: 0, rootY: .5} : fresh;
    }
    paint(now);
  }

  function resize() {
    const bounds = surface.getBoundingClientRect();
    if (dead) return;
    width = bounds.width;
    height = bounds.height;
    const resolution = Math.min(devicePixelRatio || 1, 2);
    surface.width = Math.round(width * resolution);
    surface.height = Math.round(height * resolution);
    ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
    paint(performance.now());
  }

  function paint(now) {
    if (!style || dead || !width || !height) return;
    const elapsed = (now - origin) % 7350;
    const step = elapsed < 1300 ? 0 : elapsed < 3050 ? 1 : elapsed < 3550 ? 2 : 3;
    const phase = ["takeoff", "cruise", "brake", "hover"][step];
    if (!reduced && parts.length) {
      if (lastQueue !== step) cueClock(clock, phase, now, style);
      lastQueue = step;
      advanceClock(clock, style, now, step < 3);
    }
    body = Math.min(width / (1.1 + 2 * style.scale), height / (1.1 + style.scale * .84));
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.strokeStyle = "rgba(213,183,123,.23)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-width / 2, 0); ctx.lineTo(width / 2, 0);
    ctx.moveTo(0, -height / 2); ctx.lineTo(0, height / 2);
    ctx.stroke();
    for (const {part, image, frame} of parts) {
      const pose = wingPose(style, part, reduced ? null : clock);
      const root = wingAnchor(style, part, frame);
      ctx.save();
      ctx.translate(body * pose.x, body * pose.y);
      ctx.rotate(pose.rotation);
      ctx.scale(body * pose.scaleX * frame.scale, body * pose.scaleY * frame.scale);
      ctx.globalAlpha = pose.alpha;
      ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h, -root.x * frame.w, -root.y * frame.h, frame.w, frame.h);
      ctx.restore();
    }
    const radius = body * .47;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    const glint = ctx.createRadialGradient(-radius * .28, -radius * .38, 0, 0, 0, radius);
    glint.addColorStop(0, "#553336"); glint.addColorStop(1, "#100e14");
    ctx.fillStyle = glint;
    ctx.fill();
    ctx.strokeStyle = "#af9162"; ctx.lineWidth = 1.5; ctx.stroke();
    if (portrait) ctx.drawImage(portrait, -body / 2, -body / 2, body, body);
    else {
      ctx.strokeStyle = "#e9ca93"; ctx.beginPath();
      ctx.moveTo(0, -radius * .68); ctx.lineTo(radius * .31, 0); ctx.lineTo(0, radius * .68);
      ctx.lineTo(-radius * .31, 0); ctx.closePath(); ctx.stroke();
    }
    if (pointer && parts.length) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(body * (style.offsetX + side * .18), body * (style.offsetY - .08), 3, 0, Math.PI * 2);
        ctx.fillStyle = "#efca8b"; ctx.fill();
        ctx.strokeStyle = "#170c0f"; ctx.stroke();
      }
    }
    ctx.restore();
    ctx.font = "12px sans-serif";
    ctx.fillStyle = fallback ? "#ffb5a7" : "#dec599";
    const labels = zh ? ["起飞", "滑翔", "制动", "悬停"] : ["Takeoff", "Glide", "Brake", "Hover"];
    const caption = fallback ? (zh ? "素材不可用" : "Image unavailable")
      : !parts.length ? (style.style === "none" ? (zh ? "无翼" : "No wings") : "")
      : reduced ? (zh ? "静态" : "Static") : labels[step];
    ctx.fillText(caption, 10, 18);
  }

  function loop(now) {
    if (dead) return;
    if (surface.isConnected && width && height && !document.hidden) paint(now);
    frameId = requestAnimationFrame(loop);
  }

  surface.addEventListener("pointerdown", event => {
    if (pointer || event.button !== 0 || !parts.length || !body) return;
    event.preventDefault();
    pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, dx: style.offsetX, dy: style.offsetY};
    surface.setPointerCapture(event.pointerId);
    surface.style.cursor = "grabbing";
    paint(performance.now());
  }, opt);
  surface.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer?.id || !body) return;
    const offsetX = limit(pointer.dx + (event.clientX - pointer.x) / body);
    const offsetY = limit(pointer.dy + (event.clientY - pointer.y) / body);
    style = {...style, offsetX, offsetY};
    container.dispatchEvent(new CustomEvent("wing-offset", {detail: {offsetX, offsetY}}));
    paint(performance.now());
  }, opt);
  surface.addEventListener("lostpointercapture", () => {
    pointer = null; surface.style.cursor = "grab"; paint(performance.now());
  }, opt);

  const observer = new ResizeObserver(resize);
  observer.observe(surface);
  update(appearance);
  resize();
  if (!reduced) frameId = requestAnimationFrame(loop);
  return {
    update,
    destroy() {
      dead = true;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      listener.abort();
      cache.clear();
      parts = [];
      portrait = null;
      surface.remove();
    }
  };
}
