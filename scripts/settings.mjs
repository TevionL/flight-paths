import {canConfigureWings, getSceneSurfaces, setLandingSurfaces} from "./flight.mjs";
import {buildRouteProfile} from "./motion-profile.mjs";
import {mountWingPreview} from "./wing-preview.mjs";

const COPY = {
  zh: {
    title:"飞行路径设置", open:"配置飞行路径", menuHint:"配置移动、动作、翼型、空中交战和本机显示。", tokenTitle:"翅膀外观", aerial:"空中交战",
    movement:"移动规则", motion:"飞行节奏", wings:"默认翼效", display:"本机显示",
    rules:"世界规则", distance:"飞行距离", euclidean:"真实斜距", native:"沿用场景测距", groundElevation:"默认地面标高",
    distanceHint:"真实斜距按每段的空间直线长度计算。例如水平 20 尺、上升 15 尺，斜飞消耗 25 尺。地形可能增加消耗。",
    allowOwnerWings:"允许玩家调整自己所控制 Token 的翅膀外观",
    surfaces:"本场景的降落面", surfaceHint:"仅填写额外的公开标高。每个降落面都可在整张地图选择，不会自动检查桥面或屋顶范围。",
    planeName:"名称，例如钟楼", planeHeight:"场景标高", addSurface:"添加降落面", surfaceError:"请填写降落面名称和不重复的有效标高，最多 32 项。",
    sceneChanged:"当前场景已切换，请重新打开设置。",
    mode:"飞行动作", rhythm:"节奏优先", force:"力度优先", classic:"经典模式",
    rhythmHint:"指定三阶段时间权重与巡航速度，自动计算起步和制动力度。零权重会跳过该阶段。",
    forceHint:"指定加速、制动力度和速度上限。短途会自动降低峰值，必要时取消巡航段。",
    classicHint:"按旧版方式，在各项力度和速度上限内分配时间。",
    timing:"阶段时间权重", accelerationShare:"加速", cruiseShare:"巡航", decelerationShare:"制动",
    cruiseSpeed:"巡航速度（格/秒）", acceleration:"加速度（格/秒²）", deceleration:"减速度（格/秒²）",
    sample:"试飞路线", straight:"直线 8 格", short:"短途 1 格", rise:"垂直上升 3 格", turn:"直角转弯 4 + 4 格",
    chart:"飞行速度随时间变化", replay:"试播", duration:"总时长", peak:"峰值（格/秒）", forceValues:"加速 / 制动（格/秒²）",
    times:"加速 / 巡航 / 制动", seconds:" 秒", instant:"瞬时", zeroShares:"三阶段权重不能全为零。",
    wingStyle:"翼型", auto:"自动", none:"无翼", fey:"精类翼", angel:"天使光束翼", demon:"恶魔翼", dragonfly:"蜻蜓翼", bird:"鸟类羽翼",
    flame:"火焰翼", airflow:"气流翼", image:"导入图片", preset:"动作气质", natural:"随翼型变化", light:"轻灵", heavy:"沉重", float:"悬浮",
    scale:"大小倍率", angle:"双翼角度（°）", flutter:"振幅倍率", anchor:"翼根与位置", rhythmWings:"翼拍与收翼",
    offsetX:"水平偏移", offsetY:"垂直偏移", rootX:"翼根横向位置", rootY:"翼根纵向位置",
    anchorHint:"偏移以 Token 宽高为单位。翼根横向从内缘向外计量，纵向从上向下计量。",
    frequency:"频率倍率", beat:"完整翼拍倍率", beatInterval:"翼拍间隔（秒）", phase:"左右相位差（°）", fold:"收翼比例",
    rhythmWingsHint:"间隔是平均值，待机时会略有变化。收翼比例的范围为 0 至 1。",
    left:"左翼图片", right:"右翼图片", pairImage:"双翼整图", splitImage:"用一张完整的双翼图片", split:"整图切分位置（0.05 至 0.95）",
    imageHint:"上传透明单翼图，左翼尖朝左、翼根在右。右翼留空即可镜像，也可以另选一张右翼图。",
    splitHint:"切分位置为整图宽度的比例。0.5 表示正中切开。", browse:"浏览图片", dragHint:"拖动预览可调整双翼位置",
    chooseImage:"请选择可以共享的翼图路径。", tokenHint:"保存到此 Token，恢复默认后沿用世界翼效。",
    myPresets:"我的外观预设", newPreset:"预设名称", saveAs:"另存预设", apply:"套用", remove:"移除", empty:"尚无预设",
    duplicate:"请填写新的预设名称。", presetsHint:"预设保存在本机，包含翼图路径。点击下方保存后生效。",
    batch:"批量应用给 NPC", batchHint:"同时应用到已选 NPC 数量", skipCustom:"跳过已设置独立翼效的 Token。", applied:"已应用外观的 NPC 数量",
    displayMode:"本机翼效", animate:"动态", static:"静态", off:"隐藏", reduce:"减少动态效果",
    controls:"地图操作", rangeOverlay:"规划时显示预计可达范围", quickFly:"单段拖动松手后直接飞行", quickHint:"仅适用于有效且落点明确的单段路线，其他情况仍需确认。",
    save:"保存", reset:"恢复默认", invalidValue:"请填写允许范围内的有效数值。", saved:"飞行设置已保存。", restored:"已恢复默认翼效。"
  },
  en: {
    title:"Flight Paths settings", open:"Configure Flight Paths", menuHint:"Adjust flight rules, motion, wings, aerial combat and local display.", tokenTitle:"Wings", aerial:"Aerial combat",
    movement:"Movement", motion:"Timing", wings:"Wings", display:"Display",
    rules:"World rules", distance:"Flight measurement", euclidean:"3D distance", native:"Scene measurement", groundElevation:"Default ground elevation",
    distanceHint:"3D distance follows the length of each segment. Flying 20 ft across and 15 ft up costs 25 ft before terrain adjustments.",
    allowOwnerWings:"Allow players to customize wings on tokens they own",
    surfaces:"Landing surfaces", surfaceHint:"Add extra public elevations for this scene. They are available everywhere without footprint checks for bridges or roofs.",
    planeName:"Name, e.g. Bell tower", planeHeight:"Elevation", addSurface:"Add landing surface", surfaceError:"Use a name and a unique, valid elevation for each surface. Up to 32 surfaces are supported.",
    sceneChanged:"The scene has changed. Reopen the settings.",
    mode:"Motion control", rhythm:"Timing", force:"Acceleration", classic:"Classic",
    rhythmHint:"Set phase weights and cruise speed. This determines acceleration and braking. Zero skips a phase.",
    forceHint:"Set acceleration, braking and top speed. Short flights may skip cruising and reach a lower peak.",
    classicHint:"Use the previous timing algorithm with speed, acceleration and braking limits.",
    timing:"Phase weights", accelerationShare:"Acceleration", cruiseShare:"Cruise", decelerationShare:"Braking",
    cruiseSpeed:"Speed (spaces/s)", acceleration:"Acceleration (spaces/s²)", deceleration:"Braking (spaces/s²)",
    sample:"Sample route", straight:"Straight, 8 spaces", short:"Short, 1 space", rise:"Climb, 3 spaces", turn:"Right turn, 4 + 4 spaces",
    chart:"Flight speed over time", replay:"Play", duration:"Duration", peak:"Peak (spaces/s)", forceValues:"Accel / brake (spaces/s²)",
    times:"Accel / cruise / brake", seconds:" s", instant:"Instant", zeroShares:"At least one phase weight must be positive.",
    wingStyle:"Wing style", auto:"Automatic", none:"No wings", fey:"Fey", angel:"Angelic light", demon:"Demon", dragonfly:"Dragonfly",
    bird:"Bird", flame:"Flame", airflow:"Air currents", image:"Imported image", preset:"Motion", natural:"Match wing type",
    light:"Light", heavy:"Heavy", float:"Floating", scale:"Scale", angle:"Pair angle (°)", flutter:"Flutter strength",
    anchor:"Anchors and offsets", rhythmWings:"Wing beats and folding", offsetX:"Horizontal offset", offsetY:"Vertical offset",
    rootX:"Root from inside", rootY:"Root from top", anchorHint:"Offsets use token dimensions. Root positions are fractions measured from the inner and upper edges.",
    frequency:"Frequency multiplier", beat:"Beat strength", beatInterval:"Beat interval (s)", phase:"Phase offset (°)", fold:"Fold ratio",
    rhythmWingsHint:"Beats vary slightly around the interval. Use a fold ratio from 0 to 1.",
    left:"Left image", right:"Right image", pairImage:"Wing pair", splitImage:"Split a single image containing both wings", split:"Split point (0.05 to 0.95)",
    imageHint:"Use a transparent left wing with its tip pointing left. Leave the right image blank to mirror it, or select a separate right wing.",
    splitHint:"The split point is a fraction of the image width. Use 0.5 to split down the middle.", browse:"Browse images",
    dragHint:"Drag in the preview to position the wings", chooseImage:"Choose a shared wing image.", tokenHint:"Applies to this token. Restore defaults to follow world settings.",
    myPresets:"My wing presets", newPreset:"Preset name", saveAs:"Save as", apply:"Apply", remove:"Remove", empty:"No presets yet",
    duplicate:"Choose a new name for this preset.", presetsHint:"Presets store image paths on this device. Press Save below to keep changes.",
    batch:"Apply to NPCs", batchHint:"Also apply to selected NPCs", skipCustom:"Tokens with custom wings are excluded.", applied:"NPCs updated",
    displayMode:"Wings on this device", animate:"Animated", static:"Static", off:"Hidden", reduce:"Reduce motion",
    controls:"Map controls", rangeOverlay:"Show estimated reach when planning", quickFly:"Fly on release for direct routes", quickHint:"Only valid single segments with an unambiguous destination can skip confirmation.",
    save:"Save", reset:"Restore defaults", invalidValue:"Enter a valid number within range.", saved:"Flight settings saved.", restored:"Default wings restored."
  }
};
const copy = () => /^(cn|zh|tw)(?:$|[-_])/i.test(game.i18n.lang) ? COPY.zh : COPY.en;
const MOTION = [
  ["motionAccelerationShare","accelerationShare"],["motionCruiseShare","cruiseShare"],["motionDecelerationShare","decelerationShare"],
  ["motionCruiseSpeed","cruiseSpeed"],["motionAcceleration","acceleration"],["motionDeceleration","deceleration"]
];
const FLIGHT_SAMPLES = {
  straight: [[0,0,0],[8,0,0]], short: [[0,0,0],[1,0,0]], rise: [[0,0,0],[0,0,3]], turn: [[0,0,0],[4,0,0],[4,4,0]]
};
const WING_FIELDS = [
  ["scale",0.25,3,0.01],["angle",-90,90,1],["flutter",0,2.5,0.05],
  ["offsetX",-1,1,0.01],["offsetY",-1,1,0.01],["rootX",0,0.5,0.01],["rootY",0,1,0.01],
  ["frequency",0.1,3,0.05],["beat",0,2.5,0.05],["beatInterval",1,20,0.25],["phase",0,180,1],["fold",0,1,0.01]
];
const WING_IMAGES = [["imageLeft","left"],["imageRight","right"]];
const ICONS = {movement:"fa-route", motion:"fa-gauge-high", wings:"fa-feather", aerial:"fa-dragon", display:"fa-eye"};
const choose = (options,value,t) => options.map(key => ({value:key, label:t[key] ?? key, selected:key===value}));
const number = value => Number(value.toFixed(3)).toString();
const safeSource = path => !!path && !/^(?:data|javascript|vbscript|file|[a-z]):|^\\\\/iu.test(path.trim());

function eligibleNpc(token, scene, moduleId) {
  const d = token?.document;
  return d && d.parent === scene && scene.tokens.get(d.id) === d && token.actor?.type === "npc"
    && !d.getFlag(moduleId,"appearance") && !d.getFlag(moduleId,"wings");
}

export function registerSettingsMenu({moduleId, styles, getTokenAppearance, setTokenAppearance, normalizeAppearance, aerial}) {
  const {ApplicationV2, HandlebarsApplicationMixin} = foundry.applications.api;
  const setting = key => game.settings.get(moduleId,key);
  const range = key => game.settings.settings.get(moduleId+"."+key)?.range ?? {};
  let appearanceEditor;
  for (const [key,scope,type,fallback] of [
    ["rangeOverlay","client",Boolean,true],["quickFly","client",Boolean,false],
    ["allowOwnerWings","world",Boolean,false],["appearanceLibrary","client",Array,[]]
  ]) game.settings.register(moduleId,key,{scope,type,default:fallback,config:false});

  class FlightSettings extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id:"flight-paths-settings", tag:"form", classes:["flight-paths-settings"],
      window:{icon:"fa-solid fa-feather",contentClasses:["standard-form"]},
      position:{width:608,height:"auto"},
      form:{
        handler:async function() { await this._save(); },
        submitOnChange:false, closeOnSubmit:false
      },
      actions:{
        browse:function(event, target) { this._browse(target.dataset.imageField); },
        restore:async function() { await this._restoreAppearance(); },
        addSurface:function() { this._addSurface(); },
        removeSurface:function(event,target) { target.closest("[data-surface]")?.remove(); },
        addLook:function() { this._addLook(); },
        applyLook:function() { this._applyLook(); },
        removeLook:function() { this._removeLook(); },
        playCurve:function() { this._curve(true); }
      }
    };

    static PARTS = {settings:{template:"modules/"+moduleId+"/templates/settings.hbs"}};

    constructor({token,...options}={}) {
      super(options);
      this.token = token;
      this.scene = canvas.scene;
      this._npcs = game.user.isGM ? (canvas.tokens?.controlled ?? []).filter(other =>
        other !== token && eligibleNpc(other,this.scene,moduleId)) : [];
      this._library = foundry.utils.deepClone(setting("appearanceLibrary"));
    }

    get title() {
      return this.token ? copy().tokenTitle+" · "+this.token.name : copy().title;
    }

    async _prepareContext() {
      const t = copy();
      const tokenEditor = Boolean(this.token);
      const worldAccess = game.user.isGM && !tokenEditor;
      const wingsVisible = worldAccess || tokenEditor;
      const tab = this.tabGroups.flight ?? (worldAccess ? "movement" : "display");
      this.tabGroups.flight = tab;
      const hasAerial = !tokenEditor && !!aerial?.mountSettings;
      const tabs = Object.entries(ICONS)
        .filter(([id])=>id==="aerial" ? hasAerial : worldAccess || id==="display")
        .map(([id,icon])=>({id,icon:"fa-solid "+icon,label:t[id],active:id===tab}));
      const motion = worldAccess ? MOTION.map(([key,label])=>({key,label:t[label],value:setting(key),...range(key)})) : [];
      const a = wingsVisible ? normalizeAppearance(tokenEditor ? getTokenAppearance(this.token) : setting("wingDefaults")) : null;
      const fields = a ? WING_FIELDS.map(([key,min,max,step])=>({key,min,max,step,label:t[key],value:a[key]})) : [];
      return {
        t, tokenEditor, worldAccess, wingsVisible, tabs, hasAerial, showTabs:!tokenEditor && tabs.length>1, active:{[tab]:true},
        hasScene:!!this.scene, sceneName:this.scene?.name, batchCount:this._npcs.length,
        batchNames:this._npcs.map(n=>n.name).join(", "),
        ground:worldAccess ? setting("groundElevation") : 0,
        distanceModes:worldAccess ? choose(["euclidean","native"],setting("distanceMode"),t) : [],
        allowOwnerWings:worldAccess && setting("allowOwnerWings"),
        modes:worldAccess ? choose(["rhythm","force","classic"],setting("motionMode"),t) : [],
        phaseFields:motion.slice(0,3),speedFields:motion.slice(3),
        styles:a ? choose(styles,a.style,t) : [],
        presets:a ? choose(["natural","light","heavy","float"],a.preset,t) : [],
        wingFields:fields.slice(0,3),
        extraFields:[
          {label:t.anchor,fields:fields.slice(3,7),hint:t.anchorHint},
          {label:t.rhythmWings,fields:fields.slice(7),hint:t.rhythmWingsHint}
        ],
        imported:a?.style==="image", split:!!a?.split, splitValue:a?.split || 0.5,
        images:a ? WING_IMAGES.map(([key,label])=>({key,id:this.id+"-"+key,label:t[label],value:a[key]})) : [],
        displayModes:choose(["animate","static","off"],setting("wingMotion"),t),
        reduceMotion:setting("reduceMotion"), quickFly:setting("quickFly"), rangeOverlay:setting("rangeOverlay")
      };
    }

    _dispose() {
      this._observer?.disconnect();
      this._preview?.destroy();
      this._preview = null;
      this._aerial?.destroy();
      this._aerial = null;
      cancelAnimationFrame(this._animation);
      clearTimeout(this._delay);
    }

    async _onClose(options) {
      this._dispose();
      return super._onClose(options);
    }

    _onRender(context,options) {
      super._onRender(context,options);
      this._dispose();
      this.element.noValidate = true;
      const body = this._q(".flight-settings-body");
      const aerialPanel = this._q("[data-aerial-settings]");
      if (aerialPanel) this._aerial = aerial.mountSettings(aerialPanel,
        (input,message)=>this._invalid("aerial",input,message));
      if (this._q("[data-surface-list]")) for (const surface of getSceneSurfaces(this.scene)) this._addSurface(surface);
      const wingFields = this._q("[data-wing-fields]");
      if (wingFields) {
        this._refreshLibrary();
        this._q("[data-wing-stage]").addEventListener("wing-offset",event => {
          for (const key of ["offsetX","offsetY"]) this._field(key).value = number(event.detail[key]);
          this._updateWings();
        });
        // A freshly opened world settings window starts on the movement tab.
        // Do not allocate a preview canvas until the wings tab is actually visible.
        this._observer = new MutationObserver(()=>this._updateWings());
        this._observer.observe(wingFields,{attributes:true,attributeFilter:["class"]});
        this._updateWings();
      }
      if (this._q("[data-curve]")) this._curve(false);
      const refresh = event => {
        if (event.target.closest("[data-wing-fields]") && (event.target.name || event.target.matches("[data-pair]"))) {
          clearTimeout(this._delay);
          if (WING_IMAGES.some(([key])=>key===event.target.name) && event.type==="input") {
            this._delay = setTimeout(()=>this._updateWings(),300);
          } else this._updateWings();
        }
        if (event.target.closest('section[data-tab="motion"]')) this._curve(false);
      };
      body.addEventListener("input",refresh);
      body.addEventListener("change",refresh);
      body.addEventListener("click",event=>{
        if (event.target.closest('button[data-action="tab"]')) this._q(".flight-settings-scroll").scrollTop=0;
      });
    }

    _field(key) { return this.element.elements.namedItem(key==="style" ? "wingStyle" : key); }
    _q(selector) { return this.element.querySelector(selector); }

    _invalid(tab,input,error) {
      if (!this.token) this.changeTab(tab,"flight");
      const detail = input?.closest("details");
      if (detail) detail.open = true;
      input?.focus();
      throw new Error(error ?? copy().invalidValue);
    }

    _number(key,{min,max},tab,strict=true) {
      const field = this._field(key);
      const value = field.valueAsNumber;
      if (strict && (!Number.isFinite(value) || value<min || value>max)) this._invalid(tab,field);
      return value;
    }

    _addSurface(surface) {
      const list = this._q("[data-surface-list]");
      if (list.childElementCount >= 32) return ui.notifications.warn(copy().surfaceError);
      const row = this._q("template[data-plane]").content.firstElementChild.cloneNode(true);
      if (surface) {
        row.querySelector("[data-name]").value=surface.name;
        row.querySelector("[data-elevation]").value=surface.elevation;
      }
      list.append(row);
      if (!surface) row.querySelector("[data-name]").focus();
    }

    _readSurfaces(ground) {
      if (canvas.scene!==this.scene) throw new Error(copy().sceneChanged);
      const sceneGround = this.scene.getFlag(moduleId,"groundElevation");
      const heights = [Number.isFinite(sceneGround) ? sceneGround : ground];
      return Array.from(this.element.querySelectorAll("[data-surface]"),row=>{
        const nameField = row.querySelector("[data-name]");
        const heightField = row.querySelector("[data-elevation]");
        const name = nameField.value.trim();
        const elevation = heightField.valueAsNumber;
        if (!name || !Number.isFinite(elevation) || heights.some(h=>Math.abs(h-elevation)<1e-6)) {
          this._invalid("movement",!name?nameField:heightField,copy().surfaceError);
        }
        heights.push(elevation);
        return {name,elevation};
      });
    }

    _motion(strict) {
      const mode = this._field("motionMode").value;
      const values = MOTION.map(([key],index)=>{
        const active = index===3 || (index<3 ? mode!=="force" : mode!=="rhythm");
        const field = this._field(key);
        const inRange = this._number(key,range(key),"motion",strict && active);
        if (index>=4) field.closest("label").hidden = !active;
        return active ? inRange : setting(key);
      });
      this._q("[data-shares]").hidden = mode==="force";
      this._q("[data-mode-hint]").textContent = copy()[mode+"Hint"];
      const shares = values.slice(0,3);
      const total = shares.reduce((sum,value)=>sum+value,0);
      this.element.querySelectorAll("[data-percent]").forEach((label,i)=>{
        label.textContent = total ? Math.round(shares[i]/total*1000)/10+"%" : "–";
      });
      if (strict && mode!=="force" && !total) this._invalid("motion",this._field(MOTION[0][0]),copy().zeroShares);
      return {mode,shares,cruiseSpeed:values[3],acceleration:values[4],deceleration:values[5]};
    }

    _curve(play) {
      cancelAnimationFrame(this._animation);
      const settings = this._motion(false);
      const t = copy();
      const cursor = this._q("[data-cursor]");
      cursor.setAttribute("visibility","hidden");
      const s = settings.shares;
      const points = FLIGHT_SAMPLES[this._q("[data-sample]").value];
      const empty = settings.mode!=="force" && s.every(x=>x===0);
      if (empty || ![...s,settings.cruiseSpeed,settings.acceleration,settings.deceleration].every(Number.isFinite)
        || s.some(x=>x<0) || Math.min(settings.cruiseSpeed,settings.acceleration,settings.deceleration)<=0) {
        this._q("[data-times]").textContent = empty ? t.zeroShares : t.invalidValue;
        this._q("[data-curve]").setAttribute("d","");
        this._q("[data-area]").setAttribute("d","");
        for (const key of ["duration","force","peak"]) this._q("[data-"+key+"]").textContent="–";
        return;
      }
      const p = buildRouteProfile(points,settings);
      const y = fraction => 89 - 78*p.speedAt(fraction*p.duration)/Math.max(p.peakSpeed,0.0001);
      const d = Array.from({length:181},(_,i)=>{
        const f = i/180;
        return (i?"L":"M")+(5+470*f).toFixed(2)+" "+y(f).toFixed(2);
      }).join(" ");
      this._q("[data-curve]").setAttribute("d",d);
      this._q("[data-area]").setAttribute("d",d+" L475 89 H5 Z");
      this._q("[data-duration]").textContent = number(p.duration)+t.seconds;
      this._q("[data-peak]").textContent = number(p.peakSpeed);
      this._q("[data-force]").textContent = [p.acceleration,p.deceleration].map(x=>x?number(x):t.instant).join(" / ");
      this._q("[data-times]").textContent = t.times+"　"+p.phaseTimes.map(number).join(" / ")+t.seconds;
      if (!play) return;
      const begin = performance.now();
      cursor.setAttribute("visibility","visible");
      const tick = now => {
        const f = Math.min(1,Math.max(0,(now-begin)/(p.duration*1000)));
        cursor.setAttribute("cx",5+470*f);
        cursor.setAttribute("cy",y(f));
        if (f<1) this._animation = requestAnimationFrame(tick);
      };
      tick(begin);
    }

    _appearance(strict=true) {
      const a = {style:this._field("style").value,preset:this._field("preset").value};
      for (const [key,min,max] of WING_FIELDS) a[key] = this._number(key,{min,max},"wings",strict);
      const pair = this._q("[data-pair]").checked;
      a.split = pair ? this._number("split",{min:0.05,max:0.95},"wings",strict && a.style==="image") : 0;
      for (const [key] of WING_IMAGES) {
        const path = key==="imageRight" && pair ? "" : this._field(key).value.trim();
        if (strict && a.style==="image" && ((path && !safeSource(path)) || (!path && key==="imageLeft"))) {
          this._invalid("wings",this._field(key),copy().chooseImage);
        }
        a[key] = safeSource(path) ? path : "";
      }
      return normalizeAppearance(a);
    }

    _updateWings() {
      const stage = this._q("[data-wing-stage]");
      if (!stage) return;
      const visible = this.token || this._q("[data-wing-fields]").classList.contains("active");
      if (!visible) {
        this._preview?.destroy();
        this._preview = null;
        return;
      }
      const t = copy();
      const a = this._appearance(false);
      const pair = this._q("[data-pair]").checked;
      this._q("[data-wing-images]").hidden = a.style!=="image";
      this._q("[data-split]").hidden = !pair;
      this._q('[data-source="imageRight"]').hidden = pair;
      this._q('[data-source="imageLeft"] label').textContent = pair ? t.pairImage : t.left;
      this._q("[data-image-hint]").textContent = pair ? t.splitHint : t.imageHint;
      for (const [key] of WING_IMAGES) {
        const img = this._q('[data-image-preview="'+key+'"]');
        const source = a.style==="image" && safeSource(a[key]) ? a[key] : "";
        if (source && img.getAttribute("src")!==source) img.setAttribute("src",source);
        else if (!source) img.removeAttribute("src");
        img.hidden = !source;
      }
      if (this._preview) this._preview.update(a);
      else this._preview = mountWingPreview(stage,a,this.token ?? canvas.tokens?.controlled?.[0]);
    }

    _browse(key) {
      if (!WING_IMAGES.some(([imageKey])=>imageKey===key)) return;
      const field = this._field(key);
      const FilePicker = foundry.applications.apps.FilePicker.implementation;
      new FilePicker({type:"image",current:field.value,field}).render({force:true});
    }

    _refreshLibrary(index=0) {
      const field = this._q("[data-library]");
      const empty = !this._library.length;
      field.replaceChildren(...(empty ? [new Option(copy().empty,"")] : this._library.map((item,i)=>new Option(item.name,String(i)))));
      field.disabled = empty;
      field.selectedIndex = Math.max(0,Math.min(index,field.options.length-1));
      this._q('[data-action="applyLook"]').disabled = empty;
      this._q('[data-action="removeLook"]').disabled = empty;
    }

    _addLook() {
      const input = this._q("[data-look-name]");
      const name = input.value.trim();
      if (!name || this._library.some(p=>p.name===name)) {
        input.focus();
        return ui.notifications.warn(copy().duplicate);
      }
      try {
        this._library.push({name,appearance:this._appearance()});
        this._libraryDirty = true;
        input.value = "";
        this._refreshLibrary(this._library.length-1);
      } catch(error) { ui.notifications.warn(error.message); }
    }

    _removeLook() {
      const index = this._q("[data-library]").selectedIndex;
      if (!this._library[index]) return;
      this._library.splice(index,1);
      this._libraryDirty = true;
      this._refreshLibrary(index);
    }

    _applyLook() {
      const record = this._library[this._q("[data-library]").selectedIndex];
      if (!record) return;
      const a = normalizeAppearance(record.appearance);
      for (const [key,value] of Object.entries(a)) {
        const field = this._field(key);
        if (field) field.value = key==="split" ? value || 0.5 : value;
      }
      this._q("[data-pair]").checked = !!a.split;
      this._updateWings();
    }

    async _save() {
      if (this._saving) return;
      this._saving = true;
      const t = copy();
      const updates = new Map();
      const batch = this._q("[data-batch]")?.checked;
      let a, surfaces;
      try {
        if (this._libraryDirty) updates.set("appearanceLibrary",this._library);
        if (this.token) {
          if (!canConfigureWings(this.token) || canvas.scene!==this.scene) throw new Error(t.sceneChanged);
          a = this._appearance();
        } else {
          if (game.user.isGM) {
            const ground = this._number("groundElevation",{},"movement");
            updates.set("groundElevation",ground);
            updates.set("distanceMode",this._field("distanceMode").value);
            updates.set("allowOwnerWings",this._field("allowOwnerWings").checked);
            if (this.scene) surfaces = this._readSurfaces(ground);
            const motion = this._motion(true);
            updates.set("motionMode",motion.mode);
            const values = [...motion.shares,motion.cruiseSpeed,motion.acceleration,motion.deceleration];
            MOTION.forEach(([key],i)=>updates.set(key,values[i]));
            a = this._appearance();
            updates.set("wingDefaults",a);
          }
          updates.set("wingMotion",this._field("wingMotion").value);
          for (const key of ["rangeOverlay","quickFly","reduceMotion"]) updates.set(key,this._field(key).checked);
        }
        // Validate all tabs before writing anything. Only edited aerial fields are saved.
        const saveAerial = this._aerial?.prepareSave();
        if (this.token) await setTokenAppearance(this.token,a);
        for (const [key,value] of updates) {
          if (JSON.stringify(setting(key))!==JSON.stringify(value)) await game.settings.set(moduleId,key,value);
        }
        if (surfaces && JSON.stringify(getSceneSurfaces(this.scene))!==JSON.stringify(surfaces)) {
          await setLandingSurfaces(surfaces,this.scene);
        }
        await saveAerial?.();
        if (batch && game.user.isGM && a) {
          const targets = this._npcs.filter(token=>eligibleNpc(token,this.scene,moduleId));
          if (targets.length) await this.scene.updateEmbeddedDocuments("Token",targets.map(token=>({
            _id:token.document.id, ["flags."+moduleId+".appearance"]:a
          })));
          ui.notifications.info(t.applied+" · "+targets.length);
        }
        ui.notifications.info(t.saved);
        await this.close({submitted:true});
      } catch(error) {
        ui.notifications.error(error.message);
      } finally {
        this._saving = false;
      }
    }

    async _restoreAppearance() {
      if (!this.token || !canConfigureWings(this.token)) return;
      try {
        await setTokenAppearance(this.token,null);
        ui.notifications.info(copy().restored);
        await this.close({submitted:true});
      } catch(error) { ui.notifications.error(error.message); }
    }
  }

  const t = copy();
  game.settings.registerMenu(moduleId,"configuration",{
    name:t.title,label:t.open,hint:t.menuHint,icon:"fa-solid fa-feather",type:FlightSettings,restricted:false
  });
  if (aerial) aerial.openSettings = async () => {
    const open = foundry.applications.instances?.get?.("flight-paths-settings");
    if (open instanceof FlightSettings && open.rendered) {
      open.changeTab("aerial","flight");
      open.bringToFront();
      return;
    }
    const app = new FlightSettings();
    app.tabGroups.flight = "aerial";
    await app.render({force:true});
  };

  return {
    async configureWings(token) {
      if (!token?.document || !canConfigureWings(token)) return false;
      if (appearanceEditor?.rendered) await appearanceEditor.close();
      appearanceEditor = new FlightSettings({id:"flight-paths-token-wings",token});
      return appearanceEditor.render({force:true});
    }
  };
}
