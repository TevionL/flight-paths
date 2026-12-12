// Milliseconds on the shared presentation clock. No frame history, global random
// state or Token data is needed, even when joining an engagement late.
const DURATIONS = {feint: 1600, rise: 2400, flank: 2800, press: 2100};
const LIGHT_BEATS = ["feint", "rise", "flank"];
const TRIO = DURATIONS.feint + DURATIONS.rise + DURATIONS.flank;
const RAD = Math.PI / 180;
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x));
const mix = (a, b, t) => a + (b - a) * t;

function random(seed, channel) {
  // Integer avalanche hash. Independent channels keep timing and art in sync
  // when one viewer has turned particles off.
  let n = (seed | 0) ^ Math.imul(channel + 1, 0x9e3779b9);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function ease(t, start = 0, end = 1) {
  const u = clamp((t - start) / (end - start));
  return u * u * (3 - 2 * u);
}

function arc(t, start, peak, end, hold = peak) {
  return ease(t, start, peak) * (1 - ease(t, hold, end));
}

// A phrase cycle has one or more weak trios followed by a pressure exchange.
// Pair complementary gaps so the total is known without replaying the past.
// The last gap can change by (max-min), accounted for in the cooldown.
function phraseAt(pair, now, prefs) {
  const seed = pair.seed;
  const elapsed = now - pair.since - mix(1500, 3000, random(seed, 0));
  if (!(elapsed >= 0)) return null;
  const min = clamp(prefs.minGap ?? 3000, 2000, 15000);
  const max = clamp(prefs.maxGap ?? 7000, min, 15000);
  const mean = (min + max) / 2;
  const block = TRIO + 3 * mean;
  const tail = DURATIONS.press + mean;
  const count = Math.max(1, Math.ceil(((prefs.cooldown ?? 20000) + max - min - tail) / block));
  const cycle = count * block + tail;
  const round = Math.floor(elapsed / cycle);
  const cursor = elapsed - round * cycle;
  const trio = Math.min(count - 1, Math.floor(cursor / block));
  const groupSeed = seed ^ Math.imul(round + 1, 0x51ed270b);
  const offset = Math.floor(3 * random(groupSeed, 1));
  const step = random(groupSeed, 2) < .5 ? 1 : 2;
  const g1 = mix(min, max, random(groupSeed, 3 + trio));
  const g3 = trio + 1 === count ? mix(min, max, random(groupSeed, 3 + count)) : mean;
  let t = cursor - trio * block;
  for (let i = 0; i < 4; i++) {
    const kind = i === 3 ? "press" : LIGHT_BEATS[(offset + step * i) % 3];
    if (t < DURATIONS[kind]) {
      const index = round * (count * 3 + 1) + trio * 3 + i;
      // Each adjacent pair of phrases has two different initiators. This
      // permits a double initiative across the boundary, never a third.
      const flip = random(seed, 10 + Math.floor(index / 2)) < .5;
      const reverse = pair.oneWay ? pair.oneWay === pair.b : flip !== !!(index % 2);
      const lo = clamp(prefs.minLag ?? 120, 80, 450);
      const hi = clamp(prefs.maxLag ?? 280, lo, 450);
      const lag = mix(lo, hi, random(seed ^ 0x726b4d, index));
      const side = random(seed ^ 0x89a31f, index) < .5 ? -1 : 1;
      return {kind, t, lag, side, reverse};
    }
    t -= DURATIONS[kind] + (i === 0 ? g1 : i === 1 ? 2 * mean - g1 : g3);
    if (t < 0) return null;
  }
  return null;
}

const WEIGHTS = {
  natural: {time: 1, impulse: 1, beat: 1},
  heavy: {time: 1.25, impulse: .81, beat: 1.22},
  light: {time: .8, impulse: 1.09, beat: .9},
  float: {time: 1, impulse: .56, beat: .31}
};

function weight(look) {
  return WEIGHTS[look?.preset] ?? WEIGHTS.natural;
}

// Change the time to reach peak pose without shifting the shared start, stop
// or impact. An earlier apex leaves a longer braking arc.
function retime(t, look) {
  return t / (t + (1 - t) * weight(look).time);
}

function neutral() {
  return {x: 0, y: 0, tilt: 0, scale: 1, spread: 1, flap: 0};
}

// Translation units are fractions of the renderer's local offset budget.
// Wing motion is additive to the independent continuous wing-art phase.
function pose(look, ms, x, y, tilt, lift, spread, flap) {
  const mass = weight(look);
  const scale = 1 / Math.max(1, Math.hypot(x, y));
  flap *= mass.beat * (look?.beat ?? 1);
  // Keep the fine vibration in real time. Driving it from normalized cue
  // progress would alias into erratic jumps during very short follow-ups.
  const clock = ms * clamp(look?.frequency ?? 1, .1, 1.25);
  const flutter = Math.sin(.025 * clock) * flap * (look?.flutter ?? 1);
  switch (look?.style) {
    case "angel": spread *= 1.25; flap *= .62; break;
    case "fey": flap += .23 * flutter; break;
    case "demon": spread -= .19 * flap; flap += .09 * flutter; break;
    case "dragonfly": flap *= .46 + .16 * Math.sin(.046 * clock) * (look?.flutter ?? 1); break;
    case "bird": spread += .21 * flap; break;
    case "flame": spread += .14 * flutter; flap *= .72; break;
    case "airflow": spread *= 1.12; flap *= .48; break;
  }
  return {
    x: x * scale, y: y * scale,
    tilt: clamp(tilt * mass.impulse, -10, 10) * RAD,
    scale: 1 + clamp(lift, -.02, .02),
    spread: 1 + clamp(spread, -.42, .24),
    flap: clamp(flap, -.44, .44)
  };
}

function idlePose(phrase, lead, look, mutual) {
  const {kind, side, lag} = phrase;
  const delay = lead ? 0 : lag;
  if (phrase.t <= delay) return neutral();
  const u = retime((phrase.t - delay) / (DURATIONS[kind] - delay), look);
  const make = (x, y, tilt, ...args) => pose(look, phrase.t - delay, x, y * side, tilt * side, ...args);
  switch (kind) {
    case "feint": {
      const lean = lead ? arc(u, 0, .28125, .94, .40625) : arc(u, 0, .32, .98, .43);
      const tuck = arc(u, 0, .16, .5);
      const open = arc(u, .37, .62, 1);
      return lead
        ? make(.71 * lean - .1 * tuck, .08 * lean, 4 * lean, .006 * lean,
          .08 * open - .12 * tuck, .19 * tuck - .1 * open)
        : make(.27 * lean, -.54 * lean, -5 * lean, -.006 * lean,
          -.2 * lean + .07 * open, .19 * lean - .13 * open);
    }
    case "rise": {
      const crest = arc(u, .045, .37, 1, .48);
      const down = arc(u, 0, .16, .38);
      const trim = lead ? 0 : arc(u, .46, .56, .74);
      const glide = arc(u, .21, .44, .95);
      return make((lead ? .26 : -.12) * crest, .1 * crest,
        (lead ? 3.7 : -2.6) * crest, .019 * crest - .006 * down,
        .15 * glide - .15 * down - .06 * trim, .11 * glide - .33 * down - .21 * trim);
    }
    case "flank": {
      const turn = arc(u, 0, .37, 1);
      const slip = arc(u, .14, .58, .98);
      const bank = turn - .45 * arc(u, .51, .78, 1);
      return make((lead ? .28 : .13) * slip, (lead ? .78 : .27) * turn,
        (lead ? 5.5 : -4.4) * bank, .006 * slip, -.09 * bank, -.16 * turn + .12 * slip);
    }
    case "press": {
      const push = arc(u, 0, .29, .68, .38);
      const repulse = mutual ? arc(u, .34, .61, .98) : 0;
      const brace = arc(u, .44, .72, 1);
      return lead
        ? make(.86 * push - .41 * repulse, -.12 * brace, 5 * push - 3.4 * repulse,
          .012 * push - .009 * repulse, .16 * push - .22 * repulse, -.29 * push + .18 * brace)
        : make(.52 * push - .6 * repulse, .09 * brace, -4 * push + 3.2 * repulse,
          -.011 * push + .01 * repulse, -.19 * push + .17 * repulse, .18 * push - .3 * repulse);
    }
  }
}

const contactFraction = cue => cue.duration >= 1500 ? 1 / 2.2 : .3;

/** Scheduled contact in the same absolute time domain as cue.at. */
export function impactAt(cue) {
  if (!["hit", "crit", "absorb"].includes(cue?.kind)) return Infinity;
  return cue.at + cue.duration * contactFraction(cue);
}

function exchange(cue, now, lead, look, side) {
  const {duration, kind} = cue;
  const hit = kind === "hit" || kind === "crit";
  const critical = kind === "crit";
  const miss = kind === "miss";
  const absorb = kind === "absorb";
  const contact = cue.at + duration * contactFraction(cue);
  // Only the two local poses arrest. Clock, independent wings, debris and
  // other pairs continue, and the total duration stays fixed.
  const stop = hit ? Math.min(duration * .22, critical ? 76 : 52) : 0;
  const before = retime(clamp((now - cue.at) / (contact - cue.at)), look);
  const after = retime(clamp((now - contact - stop) / (cue.at + duration - contact - stop)), look);
  const t = before + after;
  const coil = arc(before, lead ? 0 : .12, lead ? .3 : .44, .82);
  const meet = ease(before, lead ? .28 : .42, .91) * (1 - ease(after, 0, .69));
  const snap = arc(after, 0, .27, .95);
  const settle = arc(after, .29, .57, 1);
  const clock = now - cue.at - clamp(now - contact, 0, stop);
  const make = (x, y, tilt, ...args) => pose(look, clock, x, y * side, tilt * side, ...args);
  if (miss) {
    // Cross the line of attack at different times, leaving the centre empty.
    const slip = arc(t, .56, 1.12, 1.91);
    return lead
      ? make(.63 * meet - .16 * coil + .39 * snap, .55 * snap, 7.5 * snap + 2 * meet,
        .009 * meet, -.21 * coil - .13 * snap + .13 * settle, .16 * coil - .26 * meet + .14 * settle)
      : make(.21 * slip, -.88 * slip, -7.7 * slip + 2 * settle,
        -.008 * slip, -.25 * slip + .09 * settle, .22 * slip - .14 * settle);
  }
  // A neutral clash reads as two guards. Even a confirmed absorption
  // indicates neither a shield nor the reason damage was prevented.
  const force = hit ? (critical ? 1 : .72) : absorb ? .34 : 0;
  const kick = force * snap * weight(look).impulse / Math.sqrt(clamp(look?.size ?? 1, 1, 4));
  if (lead) {
    return make((hit ? .93 : .62) * meet - .28 * coil - .45 * kick, -.18 * kick,
      -3.1 * coil + 5.4 * meet - 5.2 * kick, -.012 * coil + .012 * meet - .008 * kick,
      -.27 * coil + .13 * meet - .21 * kick + .08 * settle,
      .21 * coil - .31 * meet + .17 * kick - .08 * settle);
  }
  const brace = arc(t, .61, 1.03, 1.69);
  return make(.16 * meet + .84 * kick - .07 * settle, .19 * kick,
    -3.2 * brace - 7.4 * kick + 2.5 * settle, -.005 * meet - .014 * kick + .005 * settle,
    .13 * meet - .33 * kick + .09 * settle, -.12 * brace + .33 * kick - .19 * settle);
}

function maneuver({kind, duration}, elapsed, lead, look, side) {
  const t = retime(elapsed / duration, look);
  const make = (x, y, tilt, ...args) => pose(look, elapsed, x, y * side, tilt * side, ...args);
  const drive = arc(t, 0, .38, .94);
  const check = arc(t, .32, .64, 1);
  switch (kind) {
    case "flyby":
    case "dive": {
      // Read the descent from swept wings, foreshortening and a braking
      // flare. The approved flight path owns all actual translation.
      const dive = kind === "dive";
      const pass = arc(t, .13, .48, 1);
      return lead
        ? make(.5 * drive, (dive ? .19 : .52) * pass, 6.5 * drive - 4 * check,
          (dive ? -.02 : -.006) * drive + .012 * check, (dive ? -.38 : -.24) * drive + .21 * check,
          .31 * drive - .24 * check)
        : make(.08 * check, -.24 * pass, -3.6 * check, .005 * check, -.13 * pass, .12 * pass);
    }
    case "grapple": {
      const bind = arc(t, lead ? 0 : .09, .31, 1, .68);
      const strain = Math.sin((t - (lead ? 0 : .1)) * 12) * bind;
      const sign = lead ? 1 : -1;
      return make(.46 * sign * bind, .15 * strain, sign * (3.3 * bind + 2 * strain),
        -.006 * bind, -.29 * bind, .18 * bind + .08 * strain);
    }
    case "intercept":
      return lead
        ? make(.68 * drive, -.41 * drive, -6 * drive + 4 * check,
          .01 * drive, -.16 * drive + .21 * check, .12 * drive - .3 * check)
        : make(.27 * check, .25 * check, 5.3 * check, -.006 * check, .11 * check, -.14 * check);
    case "stagger":
    case "fall":
    case "recover": {
      // B is the affected token. The observer tracks it without lunging.
      if (lead) return make(0, 0, 2.7 * check, 0, .06 * check, -.07 * check);
      const sway = drive - .72 * check;
      if (kind === "stagger") return make(.14 * drive, .28 * sway, 9.5 * sway,
        -.012 * drive, -.29 * drive + .08 * check, .24 * sway);
      if (kind === "fall") {
        const sink = arc(t, 0, .5, 1, .71);
        return make(0, .13 * sway, 7.9 * sink, -.02 * sink, -.4 * sink, .32 * sink);
      }
      return make(0, -.1 * sway, -4 * sway, .018 * check, .2 * drive, -.35 * drive + .15 * check);
    }
    default: return neutral();
  }
}

/** A and B share one axis from A towards B. Reverse both local axes, not
 * the tilt, when the cue or the scheduled initiative belongs to B. */
export function samplePair(pair, cue, now, prefs = {}, looks = {}) {
  const idle = () => ({a: neutral(), b: neutral(), phase: "idle", fx: null});
  const phrase = cue ? null : phraseAt(pair, now, prefs);
  if (!phrase && (!cue || !(now >= cue.at && now < cue.at + cue.duration))) return idle();
  const reverse = cue ? cue.a === pair.b : phrase.reverse;
  const phase = cue ? cue.kind : phrase.kind;
  const seed = cue ? pair.seed ^ Math.floor(cue.at) : pair.seed;
  const side = random(seed, 8) < .5 ? -1 : 1;
  function sample(lead, look) {
    let p;
    if (phrase) p = idlePose(phrase, lead, look, !pair.oneWay);
    else if (["miss", "hit", "crit", "absorb", "clash"].includes(phase)) {
      p = exchange(cue, now, lead, look, side);
    } else p = maneuver(cue, now - cue.at, lead, look, side);
    if (reverse) { p.x = -p.x || 0; p.y = -p.y || 0; }
    return p;
  }
  const a = sample(!reverse, looks.a);
  const b = sample(reverse, looks.b);
  let fx = null;
  if (prefs.impact !== false && (phase === "hit" || phase === "crit")) {
    const at = impactAt(cue);
    const life = Math.min(phase === "crit" ? 490 : 410, cue.at + cue.duration - at);
    if (now >= at && now < at + life) {
      fx = {seed, t: (now - at) / life, reverse, critical: phase === "crit",
        source: (reverse ? looks.b : looks.a)?.style, target: (reverse ? looks.a : looks.b)?.style};
    }
  }
  return {a, b, phase, fx};
}

const PALETTE = {
  angel: [0xffdf96, 0xfff3cd],
  demon: [0xb54e39, 0xffb174],
  fey: [0xb6a0fd, 0xa6f9ec],
  dragonfly: [0x71c7bf, 0xd1fcfa],
  bird: [0xb8a88e, 0xfff2dc],
  flame: [0xfd6922, 0xffd375],
  airflow: [0x8fbdda, 0xe3f4ff]
};

/**
 * Draw into the renderer's cleared PIXI Graphics (v7 lineStyle/moveTo/lineTo).
 * The coordinates below are local to the contact, measured in smaller token
 * radii. No emitter, texture, filter, graphic or timer survives a frame.
 */
export function drawImpact(g, fx, layout) {
  if (!fx || !(fx.t >= 0 && fx.t < 1)) return;
  const {ax, ay, bx, by, radius, alpha = 1} = layout;
  const {t, seed, critical, reverse} = fx;
  const distance = Math.hypot(bx - ax, by - ay);
  if (!(distance > 0 && radius > 0 && alpha > 0)) return;
  // Use the midpoint between the two facing edges. A dragon towered over
  // by a larger opponent should still meet the pressure wave at its rim.
  const shift = ((layout.radiusA ?? radius) - (layout.radiusB ?? radius)) / (2 * distance);
  const fraction = clamp(.5 + shift);
  const ox = mix(ax, bx, fraction);
  const oy = mix(ay, by, fraction);
  const unit = (reverse ? -1 : 1) * radius / distance;
  const ux = (bx - ax) * unit;
  const uy = (by - ay) * unit;
  function start(x, y, width, color, opacity) {
    g.lineStyle(Math.max(.55, width * radius), color, clamp(opacity * alpha));
    g.moveTo(ox + x * ux - y * uy, oy + x * uy + y * ux);
  }
  function line(x, y) {
    g.lineTo(ox + x * ux - y * uy, oy + x * uy + y * ux);
  }

  // Layered rim, broken at the back. The pressure front decelerates and
  // thins as it expands while the warm contact core dissipates first.
  const flash = 1 - ease(t, .035, .32);
  if (flash > 0) {
    const length = critical ? .39 : .25;
    start(0, -length, .119 * flash, 0xffb666, .18 * flash);
    line(.02, 0); line(0, length);
    start(0, -length * .74, .04 * flash, 0xfff4d3, .9 * flash);
    line(.02, 0); line(0, length * .74);
  }
  const rim = 1 - ease(t, .09, .78);
  if (rim > 0) {
    const radius = (.1 + .68 * (1 - (1 - t) ** 3)) * (critical ? 1.2 : 1);
    for (const dir of [1, -1]) {
      const span = (dir > 0 ? 1.23 : .89) * (.64 + .36 * rim);
      const depth = dir > 0 ? .48 : -.29;
      const x = radius * Math.cos(span) * depth;
      const y = -radius * Math.sin(span);
      for (let i = 0; i < 2; i++) {
        start(x, y, (i ? .022 : .08) * rim, i ? 0xffedc5 : 0xffba73, (i ? .71 : .14) * rim);
        for (let j = 1; j <= 12; j++) {
          const angle = span * (j / 6 - 1);
          line(radius * Math.cos(angle) * depth, radius * Math.sin(angle));
        }
      }
    }
  }

  // Each mote follows the same path at 15 and 144 fps. Particles originate
  // from both wing materials. Keep the arcs tangential to the contact so the
  // two centres stay readable, even on a critical hit.
  for (let i = 0; i < (critical ? 17 : 10); i++) {
    const rand = n => random(seed, 11 * i + n);
    const style = i % 2 ? fx.source : fx.target;
    const palette = PALETTE[style] ?? PALETTE.airflow;
    const q = clamp((t - rand(1) * .13) / (.5 + rand(2) * .38));
    if (!q || q === 1) continue;
    const dir = i % 4 < 2 ? 1 : -1;
    const long = style === "angel" || style === "airflow" || style === "flame";
    const feather = style === "bird" && i < 4;
    const angle = dir * mix(.55, 2.46, rand(3));
    const speed = mix(.38, critical ? 1.07 : .9, rand(4));
    const bend = dir * (style === "airflow" ? .57 : .22) * rand(5);
    const fade = arc(q, 0, .09, 1, .26);
    const tail = Math.max(0, q - (long ? .21 : .083) * fade);
    const length = u => speed * (1 - (1 - u) ** 2);
    const x = u => length(u) * Math.cos(angle + bend * u);
    const y = u => length(u) * Math.sin(angle + bend * u);
    const color = palette[Number(rand(6) > .48)];
    start(x(tail), y(tail), (.014 + .022 * rand(7)) * fade, color, .89 * fade);
    if (feather) {
      const vane = .03 * fade * Math.cos(7 * q + dir);
      line(x(q) + vane, y(q));
      line(x(q) + vane * .4, y(q) + dir * .06 * fade);
      line(x(q) - vane, y(q));
    } else if (long) line(x((q + tail) / 2), y((q + tail) / 2));
    line(x(q), y(q));
  }
}
