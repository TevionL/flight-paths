const COPY = {
  en: {
    title: "Flight Paths settings", open: "Configure Flight Paths",
    menuHint: "Configure movement, animation, wings, and local display.",
    tokenTitle: "Wings", movement: "Movement", motion: "Flight timing", wings: "Default wings", display: "Local display",
    groundElevation: "Default landing elevation", groundHint: "Uses the scene’s distance units.",
    timing: "Phase weights", timingHint: "The three weights are normalized to 100%.", accelerationShare: "Acceleration",
    cruiseShare: "Cruise", decelerationShare: "Braking",
    cruiseSpeed: "Cruise speed limit (grid spaces/s)", acceleration: "Acceleration limit (grid spaces/s²)",
    deceleration: "Braking limit (grid spaces/s²)",
    wingStyle: "Wing style", auto: "Automatic", none: "No wings", fey: "Fey", angel: "Angelic light", demon: "Demon",
    dragonfly: "Dragonfly", bird: "Bird", flame: "Flame", airflow: "Air currents", image: "Imported image",
    scale: "Size multiplier", angle: "Pair angle (°)", flutter: "Flutter multiplier",
    left: "Left wing image", right: "Right wing image", browse: "Browse images",
    imageHint: "Choose or upload a transparent image for one wing. The left image should point left with its root on the right. Leave the right image empty to mirror it.",
    rightHint: "Optional. Point the right image right, with its root on the left.",
    tokenHint: "Changes apply to this token. Restore defaults to use the world appearance.",
    displayMode: "Wings on this device", animate: "Animated", static: "Static", off: "Hidden",
    save: "Save", reset: "Restore defaults", chooseImage: "Choose a left wing image for the imported style.",
    invalidValue: "Enter a number within the indicated range.",
    saved: "Flight settings saved.", resetConfirmation: "Default wing appearance restored."
  },
  zh: {
    title: "飞行路径设置", open: "配置飞行路径",
    menuHint: "设置移动规则、飞行动画、翅膀与本机显示。",
    tokenTitle: "翅膀外观", movement: "移动规则", motion: "飞行动画", wings: "默认翼效", display: "本机显示",
    groundElevation: "默认降落标高", groundHint: "使用场景距离单位。",
    timing: "阶段时间权重", timingHint: "三项权重会按比例折算为 100%。", accelerationShare: "加速",
    cruiseShare: "巡航", decelerationShare: "减速",
    cruiseSpeed: "巡航速度上限（格/秒）", acceleration: "加速度上限（格/秒²）",
    deceleration: "减速度上限（格/秒²）",
    wingStyle: "翅膀类型", auto: "自动", none: "无翼", fey: "精类翼", angel: "天使光束翼", demon: "恶魔翼",
    dragonfly: "蜻蜓翼", bird: "鸟类羽翼", flame: "火焰翼", airflow: "气流翼", image: "导入图片",
    scale: "大小倍率", angle: "双翼角度（°）", flutter: "振动幅度倍率",
    left: "左翼图片", right: "右翼图片", browse: "浏览图片",
    imageHint: "可选择或上传透明背景的单翼图。左翼图的翼尖朝左、翼根靠右。仅填左翼时，右翼会自动镜像。",
    rightHint: "选填。单独导入右翼时，翼尖朝右、翼根靠左。",
    tokenHint: "修改只用于当前 Token。恢复默认后会随世界翼效设置更新。",
    displayMode: "在本机显示翅膀", animate: "动态", static: "静态", off: "隐藏",
    save: "保存", reset: "恢复默认", chooseImage: "导入图片翼型需要选择一张左翼图片。",
    invalidValue: "请输入范围内的数值。",
    saved: "已保存飞行设置。", resetConfirmation: "已恢复默认翼效。"
  }
};

function copy() {
  return /^(cn|zh|tw)(?:$|[-_])/i.test(game.i18n.lang) ? COPY.zh : COPY.en;
}

const TIMING_FIELDS = [
  ["motionAccelerationShare", "accelerationShare"],
  ["motionCruiseShare", "cruiseShare"],
  ["motionDecelerationShare", "decelerationShare"],
  ["motionCruiseSpeed", "cruiseSpeed"],
  ["motionAcceleration", "acceleration"],
  ["motionDeceleration", "deceleration"]
];

const APPEARANCE_FIELDS = [
  ["scale", 0.25, 3, 0.01],
  ["angle", -90, 90, 1],
  ["flutter", 0, 2.5, 0.05]
];

const TAB_ICONS = {
  movement: "fa-solid fa-route",
  motion: "fa-solid fa-gauge-high",
  wings: "fa-solid fa-feather",
  display: "fa-solid fa-display"
};

const IMAGE_FIELDS = [["imageLeft", "left"], ["imageRight", "right"]];

function tabOrder(worldAccess) {
  return worldAccess ? ["movement", "motion", "wings", "display"] : ["display"];
}

function numericValue(value, {min, max} = {}, errorMessage) {
  const number = Number(value);
  if (value == null || value === "" || !Number.isFinite(number)
    || (min != null && number < min) || (max != null && number > max)) throw new Error(errorMessage);
  return number;
}

export function registerSettingsMenu({moduleId, styles, getTokenAppearance, setTokenAppearance, normalizeAppearance}) {
  const {ApplicationV2, HandlebarsApplicationMixin} = foundry.applications.api;
  const setting = key => game.settings.get(moduleId, key);
  const range = key => game.settings.settings.get(`${moduleId}.${key}`)?.range ?? {};
  let appearanceEditor;

  class FlightSettings extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "flight-paths-settings",
      tag: "form",
      classes: ["flight-paths-settings"],
      window: {icon: "fa-solid fa-feather", contentClasses: ["standard-form"]},
      position: {width: 560, height: "auto"},
      form: {
        handler: async function(event, form, data) {
          await this._save(data.object);
        },
        submitOnChange: false,
        closeOnSubmit: false
      },
      actions: {
        browse: function(event, target) { this._browse(target.dataset.imageField); },
        restore: async function() { await this._restoreAppearance(); }
      }
    };

    static PARTS = {settings: {template: `modules/${moduleId}/templates/settings.hbs`}};

    constructor({token, ...options} = {}) {
      super(options);
      this.token = token;
    }

    get title() {
      const t = copy();
      return this.token ? `${t.tokenTitle} · ${this.token.name}` : t.title;
    }

    async _prepareContext() {
      const t = copy();
      const tokenEditor = Boolean(this.token);
      const worldAccess = game.user.isGM && !tokenEditor;
      const wingsVisible = worldAccess || tokenEditor;
      const tab = this.tabGroups.flight ?? (worldAccess ? "movement" : "display");
      this.tabGroups.flight = tab;
      const tabs = tokenEditor ? [] : tabOrder(worldAccess).map(id => ({id, label: t[id], icon: TAB_ICONS[id], active: tab === id}));
      const active = Object.fromEntries(tabOrder(worldAccess).map(id => [id, tab === id]));
      const motion = worldAccess ? TIMING_FIELDS.map(([key, label]) => ({key, label: t[label], value: setting(key), ...range(key)})) : [];
      const appearance = wingsVisible ? normalizeAppearance(tokenEditor ? getTokenAppearance(this.token) : setting("wingDefaults")) : null;
      const wingFields = appearance ? APPEARANCE_FIELDS.map(([key, min, max, step]) => (
        {key, label: t[key], min, max, step, value: appearance[key]}
      )) : [];
      return {
        t, tokenEditor, worldAccess, wingsVisible, tabs, active,
        ground: worldAccess ? setting("groundElevation") : 0, phaseFields: motion.slice(0, 3), speedFields: motion.slice(3),
        wingFields, images: appearance ? IMAGE_FIELDS.map(([key, label]) => (
          {key, id: `${this.id}-${key}`, label: t[label], value: appearance[key]}
        )) : [],
        styles: appearance ? styles.map(value => ({value, label: t[value] ?? value, selected: value === appearance.style})) : [],
        imported: appearance?.style === "image",
        displayModes: tokenEditor ? [] : ["animate", "static", "off"].map(value => ({value, label: t[value], selected: setting("wingMotion") === value}))
      };
    }

    _onRender(context, options) {
      super._onRender(context, options);
      const form = this.element;
      form.noValidate = true;
      const inputs = form.querySelector("[data-wing-fields]");
      if (!inputs || inputs.dataset.active) return;
      inputs.dataset.active = "true";
      inputs.addEventListener("change", event => {
        if (event.target.name === "style") this._refreshImages();
        const key = event.target.name;
        if (IMAGE_FIELDS.some(([imageKey]) => imageKey === key)) this._refreshImages();
      });
      this._refreshImages();
    }

    _refreshImages() {
      const form = this.element;
      const panel = form.querySelector("[data-wing-images]");
      if (!panel) return;
      const imported = form.elements.namedItem("style").value === "image";
      panel.hidden = !imported;
      for (const [key] of IMAGE_FIELDS) {
        const sample = panel.querySelector(`[data-image-preview="${key}"]`);
        const value = form.elements.namedItem(key).value.trim();
        const canPreview = imported && Boolean(value)
          && !/^(?:data|javascript|vbscript|file):/iu.test(value);
        if (canPreview) sample.setAttribute("src", value);
        else sample.removeAttribute("src");
        sample.hidden = !canPreview;
      }
    }

    _browse(key) {
      if (!IMAGE_FIELDS.some(([imageKey]) => imageKey === key)) return;
      const field = this.element.elements.namedItem(key);
      const FilePicker = foundry.applications.apps.FilePicker.implementation;
      new FilePicker({type: "image", current: field.value, field}).render({force: true});
    }

    _appearance(data) {
      const t = copy();
      const old = this.token ? getTokenAppearance(this.token) : setting("wingDefaults");
      const appearance = {...old, style: data.style};
      for (const [key, min, max] of APPEARANCE_FIELDS) {
        appearance[key] = this._number(data, key, {min, max}, "wings");
      }
      for (const [key] of IMAGE_FIELDS) appearance[key] = String(data[key] ?? "").trim();
      const clean = normalizeAppearance(appearance);
      if (clean.style === "image" && !clean.imageLeft) {
        this._focusField("imageLeft", "wings");
        throw new Error(t.chooseImage);
      }
      return clean;
    }

    _focusField(key, tab) {
      if (!this.token) this.changeTab(tab, "flight");
      this.element.elements.namedItem(key)?.focus();
    }

    _number(data, key, limits, tab) {
      try {
        return numericValue(data[key], limits, copy().invalidValue);
      } catch (error) {
        this._focusField(key, tab);
        throw error;
      }
    }

    async _save(data) {
      const t = copy();
      if (this.token) {
        await setTokenAppearance(this.token, this._appearance(data));
      } else {
        const updates = new Map();
        if (game.user.isGM) {
          updates.set("groundElevation", this._number(data, "groundElevation", {}, "movement"));
          for (const [key] of TIMING_FIELDS) updates.set(key, this._number(data, key, range(key), "motion"));
          updates.set("wingDefaults", this._appearance(data));
        }
        if (["animate", "static", "off"].includes(data.wingMotion)) updates.set("wingMotion", data.wingMotion);
        for (const [key, value] of updates) {
          if (JSON.stringify(setting(key)) !== JSON.stringify(value)) await game.settings.set(moduleId, key, value);
        }
      }
      ui.notifications.info(t.saved);
      await this.close({submitted: true});
    }

    async _restoreAppearance() {
      if (!this.token || !game.user.isGM) return;
      try {
        await setTokenAppearance(this.token, null);
        ui.notifications.info(copy().resetConfirmation);
        await this.close({submitted: true});
      } catch (error) {
        ui.notifications.error(error.message);
      }
    }
  }

  const t = copy();
  game.settings.registerMenu(moduleId, "configuration", {
    name: t.title, label: t.open, hint: t.menuHint, icon: "fa-solid fa-feather",
    type: FlightSettings, restricted: false
  });

  return {
    configureWings(token) {
      if (!game.user.isGM || !token?.document) return false;
      if (appearanceEditor?.rendered) appearanceEditor.close();
      appearanceEditor = new FlightSettings({id: "flight-paths-token-wings", token});
      return appearanceEditor.render({force: true});
    }
  };
}
