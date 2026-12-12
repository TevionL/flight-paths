import {
  MODULE_ID, getLandingSurfaces, getSceneSurfaces, setLandingSurfaces, setFlightGrant, getFlightGrant,
  canConfigureWings, canOpen, commit, getGroundElevation, getTokenAppearance, getWings, installFlightRules, isAirborne,
  modeSpeed, positionOf, preview, setSceneGround, setTokenAppearance, setTurnBonus, setWings
} from "./flight.mjs";
import {installAerial} from "./aerial.mjs";
import {DEFAULT_APPEARANCE, normalizeAppearance, WING_STYLES} from "./appearance.mjs";
import {installFlightAnimation, registerMotionSettings} from "./motion.mjs";
import {installPlanner} from "./planner.mjs";
import {registerSettingsMenu} from "./settings.mjs";
import {installWings, noteWingMotion, refreshWings} from "./wings.mjs";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "groundElevation", {
    name: "FLIGHTPATHS.Ground", hint: "FLIGHTPATHS.GroundHint",
    scope: "world", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "wingMotion", {
    name: "FLIGHTPATHS.WingMode", hint: "FLIGHTPATHS.WingModeHint",
    scope: "client", config: false, type: String, default: "animate",
    choices: {animate: "FLIGHTPATHS.Animate", static: "FLIGHTPATHS.Static", off: "FLIGHTPATHS.Off"},
    onChange: refreshWings
  });
  game.settings.register(MODULE_ID, "wingDefaults", {
    scope: "world", config: false, type: Object, default: DEFAULT_APPEARANCE,
    onChange: refreshWings
  });
  registerMotionSettings(MODULE_ID);
  const aerial=installAerial({isAirborne,modeSpeed,getTokenAppearance});
  const {configureWings} = registerSettingsMenu({
    aerial, moduleId: MODULE_ID, styles: WING_STYLES, getTokenAppearance, setTokenAppearance, normalizeAppearance
  });
  installFlightRules();
  installWings({isAirborne, getAppearance: getTokenAppearance, getMotionMode: () => game.settings.get(MODULE_ID, "wingMotion")});
  const planner = installPlanner({
    aerial, canOpen, preview, commit, getGroundElevation, configureWings, canConfigureWings, isAirborne,
    getLandingSurfaces, getFlightGrant, setFlightGrant, setTurnBonus
  });
  game.modules.get(MODULE_ID).api = Object.freeze({
    aerial, openPlanner: planner.openPlanner, closePlanner: planner.close,
    getLandingSurfaces, getSceneSurfaces, setLandingSurfaces, getFlightGrant, setFlightGrant,
    canConfigureWings, preview, commit, positionOf, getGroundElevation, getWings, setWings,
    modeSpeed, setSceneGround, setTurnBonus, isAirborne, getTokenAppearance, setTokenAppearance, configureWings
  });
});

Hooks.once("setup", () => {
  installFlightAnimation({moduleId: MODULE_ID, onPhase: noteWingMotion, getGroundElevation, isAirborne});
});
