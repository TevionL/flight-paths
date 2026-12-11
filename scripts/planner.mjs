const COPY = {
  en: {
    title: "Flight plan", close: "Close flight plan", current: "Current elevation",
    target: "Destination elevation", rise: "Raise by one grid step", lower: "Lower by one grid step",
    elevation: "Elevation", targetPick: "Set/move destination", pickHint: "Set or move the current destination on the map.",
    picking: "Click or drag on the map to move the current destination.",
    add: "Add next destination", addHint: "Keep the current destination on the route, then set the next destination.",
    pickingNext: "The route now passes through the previous destination. Pick a new position or change the elevation.",
    remove: "Remove via point", waypoint: "Via point", land: "Land", landing: "Ground elevation selected.",
    ready: "Set the destination elevation or choose a location on the map.", cost: "This move", spent: "Used this turn",
    remaining: "After move", confirm: "Fly", moving: "Moving…", invalid: "Enter a valid elevation.",
    unavailable: "Flight is currently unavailable.", failed: "Movement was not completed.",
    replan: "Reset route", stale: "The token has moved. Reset the route to use its current position.",
    wings: "Wing appearance", wingsFailed: "Could not open wing appearance.", moveTitle: "Flight planning",
    dragScreen: "Drag the large ring on the map to move the current destination."
  },
  zh: {
    title: "飞行计划", close: "关闭飞行面板", current: "当前高度",
    target: "目的地高度", rise: "升高一格", lower: "下降一格",
    elevation: "高度", targetPick: "设置/调整目标地点", pickHint: "在地图上设置或移动当前目标地点。",
    picking: "在地图上点击或拖动，设置目标地点。",
    add: "添加下一个目的地", addHint: "飞行路线会经过当前目的地。接着设置下一个目的地。",
    pickingNext: "已保留上一目的地。请在地图上选下一目的地，或调整高度。",
    remove: "移除沿途位置", waypoint: "沿途位置", land: "降落", landing: "已选择场景地面高度。",
    ready: "设置目的地高度，或在地图上选择位置。", cost: "本次消耗", spent: "本回合已用",
    remaining: "移动后剩余", confirm: "飞行", moving: "移动中…", invalid: "请输入有效高度。",
    unavailable: "当前无法飞行。", failed: "本次移动未完成。",
    replan: "重置路线", stale: "Token 位置已变化。请重置路线，以当前位置为起点。",
    wings: "翅膀外观", wingsFailed: "无法打开翅膀外观设置。", moveTitle: "规划飞行",
    dragScreen: "拖动地图上的大圆圈可调整目标地点。"
  }
};

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function copy() {
  return /^(zh|cn|tw)(?:$|[-_])/i.test(game.i18n.lang) ? COPY.zh : COPY.en;
}

function position(token) {
  const { x, y, elevation } = token.document._source ?? token.document;
  return { x, y, elevation };
}

function samePoint(a, b) {
  return a.x === b.x && a.y === b.y && a.elevation === b.elevation;
}

function pathFrom(start, waypoints, destination, land) {
  const path = [];
  let previous = start;
  for (const point of [...waypoints, destination]) {
    if (samePoint(previous, point)) continue;
    path.push({ ...point });
    previous = point;
  }
  if (!path.length && land) path.push({ ...destination });
  return path;
}

function makeButton(key, label, className = "", icon = "") {
  const content = icon ? `<i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span>` : label;
  return `<button type="button" data-flight-action="${key}" class="${className}">${content}</button>`;
}

function plannerMarkup(t, canConfigureWings) {
  return `
    <header class="flight-paths-heading">
      <div>
        <h2 id="flight-paths-planner-title">${t.title}</h2>
        <span class="flight-paths-token-name" data-token-name></span>
      </div>
      <button type="button" data-flight-action="close" class="flight-paths-icon-button" aria-label="${t.close}">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </header>
    <div class="flight-paths-elevations">
      <div><span>${t.current}</span><strong data-current></strong></div>
      <label for="flight-paths-elevation">${t.target}<span data-delta></span></label>
      <div class="flight-paths-height-input">
        <button type="button" data-flight-action="lower" aria-label="${t.lower}" title="${t.lower}">−</button>
        <input id="flight-paths-elevation" name="flight-elevation" type="number" step="any" inputmode="decimal">
        <button type="button" data-flight-action="rise" aria-label="${t.rise}" title="${t.rise}">+</button>
      </div>
    </div>
    <ol class="flight-paths-waypoints" data-waypoints hidden></ol>
    <div class="flight-paths-tools">
      ${makeButton("pick", t.targetPick, "flight-paths-route-button", "fa-location-crosshairs")}
      ${makeButton("waypoint", t.add, "flight-paths-route-button", "fa-circle-plus")}
    </div>
    <dl class="flight-paths-summary">
      <div><dt>${t.cost}</dt><dd data-cost></dd></div>
      <div><dt>${t.spent}</dt><dd data-spent></dd></div>
      <div><dt>${t.remaining}</dt><dd data-remaining></dd></div>
    </dl>
    <p class="flight-paths-status" data-status role="status" aria-live="polite"></p>
    <div class="flight-paths-utilities">
      ${canConfigureWings ? makeButton("wings", t.wings) : ""}
      ${makeButton("land", t.land, "flight-paths-land-button")}
    </div>
    <footer class="flight-paths-actions">
      ${makeButton("replan", t.replan, "flight-paths-quiet")}
      ${makeButton("confirm", t.confirm, "flight-paths-primary")}
    </footer>
  `;
}

export function installPlanner({
  canOpen, preview, commit, getGroundElevation = () => 0, configureWings
}) {
  let planner;

  function close() {
    if (!planner) return;
    const state = planner;
    planner = undefined;
    state.abort.abort();
    if (state.refreshFrame) cancelAnimationFrame(state.refreshFrame);
    state.board?.classList.remove("flight-paths-picking");
    if (!state.graphics.destroyed) state.graphics.destroy();
    state.panel.remove();
  }

  function open(token) {
    if (!token?.document || !canOpen(token) || canvas.tokens.controlled.length > 1) return false;
    if (planner?.busy) return false;
    close();
    const t = copy();
    const start = position(token);
    const panel = document.createElement("section");
    panel.className = "flight-paths-planner";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-labelledby", "flight-paths-planner-title");
    const canConfigureWings = game.user.isGM && typeof configureWings === "function";
    panel.innerHTML = plannerMarkup(t, canConfigureWings);
    document.body.append(panel);

    const board = document.getElementById("board");
    const graphics = new PIXI.Graphics();
    graphics.eventMode = "none";
    canvas.interface.addChild(graphics);
    const state = {
      token, start, panel, board, graphics, t, destination: { ...start }, waypoints: [],
      land: false, abort: new AbortController(), dragId: null, picking: null, busy: false,
      unit: canvas.scene.grid.units, elevationStep: Number(canvas.scene.grid.distance) || 1
    };
    planner = state;
    const find = (selector) => panel.querySelector(selector);
    const action = (id) => find('[data-flight-action="' + id + '"]');
    const heightInput = find("#flight-paths-elevation");
    const waypointsList = find("[data-waypoints]");
    const status = find("[data-status]");
    const interactive = [...panel.querySelectorAll("button, input")];
    const signal = state.abort.signal;

    find("[data-token-name]").textContent = token.document.name;
    action("pick").title = t.pickHint;
    action("pick").setAttribute("aria-pressed", "false");
    action("waypoint").title = t.addHint;
    heightInput.value = state.destination.elevation;

    function measure(value) {
      if (!Number.isFinite(value)) return "—";
      const valueText = numberFormat.format(value);
      return state.unit ? valueText + " " + state.unit : valueText;
    }

    function centerOf(point) {
      return token.document.getCenterPoint(point);
    }

    function formatSummary(result) {
      find("[data-current]").textContent = measure(position(token).elevation);
      const delta = state.destination.elevation - state.start.elevation;
      find("[data-delta]").textContent = delta > 0 ? "+" + measure(delta) : delta < 0 ? measure(delta) : "";
      find("[data-cost]").textContent = measure(result.cost ?? result.distance ?? 0);
      find("[data-spent]").textContent = measure(result.spent);
      find("[data-remaining]").textContent = measure(result.remaining ?? result.available);
    }

    function positionPanel() {
      const { x, y } = canvas.clientCoordinatesFromCanvas(centerOf(state.start));
      const { width, height } = panel.getBoundingClientRect();
      const margin = 12;
      const right = Math.min(
        window.innerWidth - margin,
        document.getElementById("sidebar")?.getBoundingClientRect().left || window.innerWidth
      );
      const tryRight = x + 48;
      const desiredX = tryRight + width <= right ? tryRight : x - width - 48;
      panel.style.left = Math.round(Math.max(margin, Math.min(desiredX, window.innerWidth - width - margin))) + "px";
      panel.style.top = Math.round(Math.max(margin, Math.min(y - 40, window.innerHeight - height - margin))) + "px";
    }

    function drawRoute(path, blocked) {
      graphics.clear();
      if (!path.length) return;
      const color = blocked ? 0xef8579 : 0x6ee5d1;
      const zoom = canvas.stage.scale.x || 1;
      const scale = Math.max(0.3, zoom);
      const centers = [state.start, ...path].map(centerOf);
      const [startCenter, ...destinations] = centers;
      graphics.lineStyle(3 / scale, color, 0.84);
      graphics.moveTo(startCenter.x, startCenter.y);
      for (const center of destinations) graphics.lineTo(center.x, center.y);
      for (let index = 0; index < destinations.length; index += 1) {
        const center = destinations[index];
        const isLast = index === destinations.length - 1;
        graphics.lineStyle((isLast ? 2.5 : 1.5) / scale, color, 0.97);
        graphics.beginFill(color, isLast ? 0.20 : 0.48);
        graphics.drawCircle(center.x, center.y, (isLast ? 12 : 6) / scale);
        graphics.endFill();
      }
    }

    function renderWaypoints() {
      waypointsList.replaceChildren();
      waypointsList.hidden = !state.waypoints.length;
      state.waypoints.forEach((point, index) => {
        const row = document.createElement("li");
        const label = document.createElement("label");
        label.textContent = t.waypoint + " " + (index + 1);
        const number = document.createElement("input");
        number.type = "number";
        number.step = "any";
        number.inputMode = "decimal";
        number.value = point.elevation;
        number.setAttribute("aria-label", label.textContent + " · " + t.elevation);
        number.disabled = state.busy;
        number.addEventListener("input", () => {
          if (!Number.isFinite(number.valueAsNumber)) {
            queueRefresh();
            return;
          }
          point.elevation = number.valueAsNumber;
          state.failure = undefined;
          queueRefresh();
        });
        number.addEventListener("blur", () => {
          if (!Number.isFinite(number.valueAsNumber)) {
            number.value = point.elevation;
            queueRefresh();
          }
        });
        label.append(number);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "flight-paths-icon-button";
        remove.setAttribute("aria-label", t.remove + " " + (index + 1));
        remove.title = t.remove;
        remove.textContent = "×";
        remove.disabled = state.busy;
        remove.addEventListener("click", () => {
          state.waypoints.splice(index, 1);
          state.failure = undefined;
          renderWaypoints();
          queueRefresh();
        });
        row.append(label, remove);
        waypointsList.append(row);
      });
    }

    function setPicking(mode) {
      state.picking = mode;
      board?.classList.toggle("flight-paths-picking", Boolean(mode));
      action("pick").setAttribute("aria-pressed", String(mode === "adjust"));
    }

    function finishPicking() {
      const last = state.waypoints.at(-1);
      if (state.picking === "next" && last && samePoint(last, state.destination)) {
        state.waypoints.pop();
        renderWaypoints();
      }
      setPicking(null);
    }

    function queueRefresh() {
      if (planner !== state || state.refreshFrame) return;
      state.refreshFrame = requestAnimationFrame(refresh);
    }

    function refresh() {
      state.refreshFrame = undefined;
      if (planner !== state) return;
      const path = pathFrom(state.start, state.waypoints, state.destination, state.land);
      const stale = !samePoint(state.start, position(token));
      const badHeight = !Number.isFinite(heightInput.valueAsNumber)
        || [...waypointsList.querySelectorAll("input")].some((input) => !Number.isFinite(input.valueAsNumber));
      const eligible = canOpen(token);
      let result = state.busy ? state.lastResult || {} : {};
      if (!stale && !badHeight && !state.busy && eligible) {
        try {
          result = preview(token, path, { start: state.start, land: state.land }) || {};
        } catch (error) {
          console.warn("flight-paths | Planner could not measure flight", error);
          result = { blocked: true, reason: t.unavailable };
        }
      }
      state.lastResult = result;
      const reason = stale ? t.stale : badHeight ? t.invalid
        : state.failure || (eligible ? (path.length ? result.reason : "") : t.unavailable);
      const blocked = stale || badHeight || result.blocked || !eligible;
      formatSummary(result);
      drawRoute(path, blocked);
      status.textContent = state.busy ? t.moving : reason
        || (state.picking === "next" ? t.pickingNext : state.picking ? t.picking
          : state.land ? t.landing : path.length ? t.dragScreen : t.ready);
      status.dataset.state = reason || (blocked && path.length) ? "blocked" : "";
      for (const control of interactive) control.disabled = state.busy;
      for (const control of waypointsList.querySelectorAll("input, button")) control.disabled = state.busy;
      action("pick").disabled ||= !board || state.picking === "next";
      action("waypoint").disabled ||= !board || badHeight || state.waypoints.length >= 24
        || samePoint(state.waypoints.at(-1) || state.start, state.destination);
      action("confirm").disabled ||= blocked || !path.length || state.picking;
      action("confirm").textContent = state.busy ? t.moving : t.confirm;
      panel.setAttribute("aria-busy", String(state.busy));
      positionPanel();
    }

    function setElevation(elevation, { land = false, syncInput = true } = {}) {
      state.destination.elevation = elevation;
      if (syncInput) heightInput.value = elevation;
      state.land = land;
      state.failure = undefined;
      const last = state.waypoints.at(-1);
      if (state.picking === "next" && (!last || !samePoint(last, state.destination))) finishPicking();
      queueRefresh();
    }

    function setDestinationFromPointer(event) {
      const { x, y } = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
      const startCenter = centerOf(state.start);
      const snapped = token.document.getSnappedPosition({
        x: x - (startCenter.x - state.start.x),
        y: y - (startCenter.y - state.start.y),
        elevation: state.destination.elevation
      });
      state.destination.x = Math.round(snapped.x);
      state.destination.y = Math.round(snapped.y);
      state.failure = undefined;
      queueRefresh();
    }

    function pointerDown(event) {
      if (state.busy || !event.isPrimary || event.button !== 0 || event.target !== board) return;
      const hasDestination = !samePoint(state.start, state.destination) || state.waypoints.length;
      const marker = canvas.clientCoordinatesFromCanvas(centerOf(state.destination));
      const hitMarker = hasDestination && Math.hypot(marker.x - event.clientX, marker.y - event.clientY) <= 17;
      if (!state.picking && !hitMarker) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      state.dragId = event.pointerId;
      state.dragOffset = state.picking ? { x: 0, y: 0 } : {
        x: marker.x - event.clientX, y: marker.y - event.clientY
      };
      if (state.picking) setDestinationFromPointer(event);
    }

    function updatePointer(event) {
      if (event.pointerId !== state.dragId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target !== board) return;
      setDestinationFromPointer({
        clientX: event.clientX + state.dragOffset.x,
        clientY: event.clientY + state.dragOffset.y
      });
    }

    function endPointer(event) {
      if (event.pointerId !== state.dragId) return;
      if (event.type === "pointerup") updatePointer(event);
      state.dragId = null;
      finishPicking();
      queueRefresh();
    }

    async function confirm() {
      if (state.busy || action("confirm").disabled) return;
      const path = pathFrom(state.start, state.waypoints, state.destination, state.land);
      state.busy = true;
      state.failure = undefined;
      queueRefresh();
      try {
        const result = await commit(token, path, { start: { ...state.start }, land: state.land });
        if (planner !== state) return;
        if (result === true || result?.ok) {
          close();
          return;
        }
        state.failure = result?.reason || t.failed;
      } catch (error) {
        console.warn("flight-paths | Flight commit failed", error);
        state.failure = t.failed;
      } finally {
        state.busy = false;
        queueRefresh();
      }
    }

    const actions = {
      close,
      pick: () => {
        if (state.picking === "adjust") finishPicking();
        else setPicking("adjust");
        queueRefresh();
      },
      waypoint: () => {
        state.waypoints.push({ ...state.destination });
        renderWaypoints();
        setPicking("next");
        queueRefresh();
      },
      land: () => setElevation(Number(getGroundElevation(token)) || 0, { land: true }),
      lower: () => setElevation(state.destination.elevation - state.elevationStep),
      rise: () => setElevation(state.destination.elevation + state.elevationStep),
      replan: () => {
        state.start = position(token);
        state.destination = { ...state.start };
        state.waypoints = [];
        state.land = false;
        state.failure = undefined;
        heightInput.value = state.destination.elevation;
        setPicking(null);
        renderWaypoints();
        queueRefresh();
      },
      wings: async () => {
        finishPicking();
        queueRefresh();
        try {
          await configureWings(token);
        } catch (error) {
          console.warn("flight-paths | Wing appearance could not be opened", error);
          state.failure = t.wingsFailed;
          queueRefresh();
        }
      },
      confirm
    };
    panel.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-flight-action]");
      if (!button || button.disabled) return;
      actions[button.dataset.flightAction]?.();
    }, { signal });
    heightInput.addEventListener("input", () => {
      if (Number.isFinite(heightInput.valueAsNumber)) setElevation(heightInput.valueAsNumber, { syncInput: false });
      else queueRefresh();
    }, { signal });
    heightInput.addEventListener("blur", () => {
      if (!Number.isFinite(heightInput.valueAsNumber)) {
        heightInput.value = state.destination.elevation;
        queueRefresh();
      }
    }, { signal });
    document.addEventListener("pointerdown", pointerDown, { capture: true, signal });
    document.addEventListener("pointermove", updatePointer, { capture: true, signal });
    document.addEventListener("pointerup", endPointer, { capture: true, signal });
    document.addEventListener("pointercancel", endPointer, { capture: true, signal });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || state.busy) return;
      if (event.target instanceof Element && event.target.closest(".application, dialog")
        && !panel.contains(event.target)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (state.picking) {
        state.dragId = null;
        finishPicking();
        queueRefresh();
      } else close();
    }, { capture: true, signal });
    window.addEventListener("resize", positionPanel, { signal });
    state.queueRefresh = queueRefresh;
    refresh();
    heightInput.focus({ preventScroll: true });
    return true;
  }

  Hooks.on("renderTokenHUD", (hud, host) => {
    const token = hud.object;
    const html = host instanceof HTMLElement ? host : host?.[0];
    if (!token?.document || !html || canvas.tokens.controlled.length > 1 || !canOpen(token)) return;
    const column = html.querySelector(".col.right") || html.querySelector(".col.left");
    if (!column || column.querySelector(".flight-paths-hud-button")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "control-icon flight-paths-hud-button";
    button.dataset.tooltip = copy().moveTitle;
    button.setAttribute("aria-label", copy().moveTitle);
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-feather-pointed";
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (open(token)) void hud.close?.();
    });
    column.append(button);
  });

  const refreshPlan = () => planner?.queueRefresh();
  for (const hook of ["canvasPan", "updateToken", "updateCombat", "updateActor",
    "createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "pauseGame"]) {
    Hooks.on(hook, refreshPlan);
  }
  Hooks.on("canvasTearDown", close);
  Hooks.on("controlToken", (token, controlled) => {
    if (!planner || planner.busy) return;
    if ((!controlled && planner.token === token) || (controlled && planner.token !== token)) close();
  });
  Hooks.on("deleteToken", (document) => {
    if (planner?.token.document === document) close();
  });

  return { openPlanner: open, close };
}

