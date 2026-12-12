import assert from "node:assert/strict";
import test from "node:test";
import {DEFAULT_APPEARANCE, WING_PRESETS, normalizeAppearance} from "../scripts/appearance.mjs";
import {WING_ART_MOTION, advanceClock, cueClock, makeClock, wingAnchor, wingFrame, wingParts, wingPose} from "../scripts/wing-art.mjs";
import {installWings, refreshWings, noteWingMotion} from "../scripts/wings.mjs";

test("legacy flags and imported paths survive migration without local paths", () => {
  assert.deepEqual(normalizeAppearance(), DEFAULT_APPEARANCE);
  assert.equal(normalizeAppearance({style: "feather"}).style, "bird");
  assert.equal(normalizeAppearance({style: "bat"}).style, "demon");
  assert.equal(normalizeAppearance({preset: 42}).preset, "natural");
  for (const imageLeft of ["file:///tmp/s.png", "C:/a.png", "javascript:void(0)", "data:image/svg+xml,foo"]) {
    assert.equal(normalizeAppearance({imageLeft}).imageLeft, "");
  }
  const style = normalizeAppearance({angle: -500, rootX: 15, frequency: -2, beat: 0, split: .001});
  assert.equal(style.angle, -90);
  assert.equal(style.rootX, .5);
  assert.equal(style.frequency, .1);
  assert.equal(style.beat, 0);
  assert.equal(style.split, .05);
});

test("independent, mirrored and split artwork retains correct anchor orientation", () => {
  const style = normalizeAppearance({style: "image", imageLeft: "examples/left.png", rootX: .2});
  const mirrored = wingParts(style);
  assert.equal(mirrored[1].path, mirrored[0].path);
  assert.equal(wingPose(style, mirrored[0], null).scaleX, -wingPose(style, mirrored[1], null).scaleX);
  const two = wingParts({...style, imageRight: "examples/right.png"});
  assert.equal(two[1].path, "examples/right.png");
  assert.equal(wingAnchor(style, two[1], wingFrame(two[1], 100, 100)).x, .2);
  const halves = wingParts({...style, imageRight: "ignored.png", split: .43});
  const [a, b] = halves.map(part => wingFrame(part, 401, 180));
  assert.equal(a.w, b.x);
  assert.equal(a.w + b.w, 401);
  assert.equal(halves[1].path, "examples/left.png");
  assert.equal(wingAnchor(style, halves[0], a).x, .8);
  assert.equal(wingAnchor(style, halves[1], b).x, .2);
});

test("all seven families and motion presets have finite poses and stable roots", () => {
  const fingerprints = new Set();
  for (const key of Object.keys(WING_ART_MOTION)) {
    if (key === "image") continue;
    for (const preset of WING_PRESETS) {
      const style = normalizeAppearance({style: key, preset, offsetX: .02, offsetY: .23});
      const clock = makeClock(0, style, .27);
      cueClock(clock, "takeoff", 0, style);
      const parts = wingParts(style);
      for (let t = 0; t < 1050; t += 25) {
        if (t === 400) cueClock(clock, "bankLeft", t, style);
        if (t === 700) cueClock(clock, "brake", t, style);
        advanceClock(clock, style, t, true);
        for (const part of parts) {
          const pose = wingPose(style, part, clock);
          assert.ok(Object.values(pose).every(Number.isFinite));
          assert.equal(pose.x, part.side * .18 + .02);
          assert.equal(pose.y, -.08 + .23);
          assert.ok(0 < pose.alpha && pose.alpha <= 1);
        }
        if (t === 175) fingerprints.add(wingPose(style, parts[0], clock).rotation.toFixed(7));
      }
      assert.equal(wingPose(style, parts[0], null, 0).alpha, 0);
    }
  }
  assert.equal(fingerprints.size, 7 * WING_PRESETS.length);
});

test("dragonfly fore and hind wings share their hinge, static mode needs just one pair", () => {
  const style = normalizeAppearance({style: "dragonfly"});
  const [upper,, lower] = wingParts(style);
  const a = wingFrame(upper, 637, 482), b = wingFrame(lower, 637, 482);
  assert.equal(a.h, b.y);
  assert.equal(a.h + b.h, 482);
  assert.equal(a.scale, b.scale);
  assert.equal(wingAnchor(style, upper, a).y * a.h, wingAnchor(style, lower, b).y * b.h + b.y);
  assert.equal(wingParts(style, false).length, 2);
});

test("local hide, reduced motion, fallback, teardown and crop resource ownership", async () => {
  const handlers = {}, meshes = new Set();
  let ticks = 0, crops = 0, reduced = false, missing, style = {style: "dragonfly"};
  const ticker = {add() { ticks++; }, remove() { ticks--; }};
  const primary = {addChild(wing) { wing.parent = this; meshes.add(wing); }};
  const token = {id: "sample", document: {}, visible: true, w: 100, h: 100,
    mesh: {visible: true, renderable: true, parent: primary, position: {x: 50, y: 60},
      rotation: 0, alpha: 1, elevation: 5, zIndex: 1}};
  class Texture {
    constructor(baseTexture, frame) {
      this.baseTexture = baseTexture; this.frame = frame; this.width = frame.width; this.height = frame.height;
    }
    destroy(destroyBase) { assert.equal(destroyBase, false); crops++; }
  }
  class Rectangle { constructor(x,y,width,height) { Object.assign(this, {x,y,width,height}); } }
  class PrimarySpriteMesh {
    constructor({texture}) {
      this.texture = texture;
      this.anchor = this.position = this.scale = {set() {}};
    }
    destroy() { this.destroyed = true; meshes.delete(this); }
  }
  const globals = {
    canvas: {ready: true, primary, tokens: {placeables: [token]}, app: {ticker}},
    PIXI: {Texture, Rectangle, UPDATE_PRIORITY: {OBJECTS: 0}},
    foundry: {canvas: {primary: {PrimarySpriteMesh}, loadTexture: async path => {
      if (path === "invalid") return null;
      if (path === "deferred") return new Promise(resolve => { missing = resolve; });
      return new Texture({path}, new Rectangle(0,0,637,482));
    }}},
    Hooks: {on(key, cb) { handlers[key] = cb; }},
    game: {user: {isGM: false}, settings: {get() { return reduced; }}}
  };
  const old = Object.fromEntries(Object.keys(globals).map(k => [k, globalThis[k]]));
  const ready = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    Object.assign(globalThis, globals);
    installWings({isAirborne: () => true, getAppearance: () => style});
    await ready();
    assert.equal(meshes.size, 4);
    noteWingMotion(token, "bankRight");
    reduced = true;
    refreshWings();
    await ready();
    assert.equal(crops, 4);
    assert.equal(meshes.size, 2);
    assert.ok([...meshes].every(w => w.visible && w.eventMode === "none" && w.zIndex < 1));
    token.document.hidden = true;
    refreshWings();
    assert.ok([...meshes].every(w => !w.visible));
    token.document.hidden = false;
    style = {style: "image", imageLeft: "valid", imageRight: "invalid"};
    refreshWings();
    await ready();
    assert.equal(meshes.size, 2);
    assert.ok([...meshes].every(w => w.texture.baseTexture.path.endsWith("bird.webp")));
    style = {style: "image", imageLeft: "deferred", split: .5};
    refreshWings();
    await ready();
    handlers.canvasTearDown();
    missing(new Texture({}, new Rectangle(0,0,500,200)));
    await ready();
    assert.equal(meshes.size, 0);
    assert.equal(ticks, 0);
    assert.equal(crops, 4);
  } finally {
    for (const [k, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[k];
      else globalThis[k] = value;
    }
  }
});
