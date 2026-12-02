#!/usr/bin/env node
// this generates the celestial selector json ui screens and protocol file
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// yasser, run this via regolith run
// everyone else (eg. zakhar) run it using node build.js (or npm run build)
function resolvePackRoot() {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "BP")) && fs.existsSync(path.join(cwd, "RP"))) {
    return cwd;
  }
  return path.resolve(__dirname, "../..");
}
function parseSettings() {
  const raw = process.argv[2];
  if (raw && raw.trim().startsWith("{")) {
    try { return JSON.parse(raw); } catch {}
  }
  return {};
}
const SETTINGS = parseSettings();
const ROOT = resolvePackRoot();
const CHECK = process.argv.includes("--check") || Boolean(SETTINGS.check);

// texture paths for the celestial map ui
const TEX = {
  gui0: "textures/ui/cosmos/celestial_selector/celestialselection",
  gui1: "textures/ui/cosmos/celestial_selector/celestialselection1",
  flipped: "textures/ui/cosmos/celestial_selector/celestialselection_flipped",
  spaceGrid: "textures/ui/cosmos/celestial_selector/space_grid",
  orbits: "textures/ui/cosmos/celestial_selector/solar_system_orbits",
  moonOrbit: "textures/ui/cosmos/celestial_selector/moon_orbit",
  stationOrbit: "textures/ui/cosmos/celestial_selector/station_orbit",
  sol: "textures/ui/cosmos/celestial_selector/sol",
  spinAsteroid: "textures/ui/cosmos/celestial_selector/spin_asteroid",
  white: "textures/white",
};

// color palette for buttons, borders, and text
const COL = {
  blue: [0.0, 0.6, 1.0],
  blueHover: [0.25, 0.85, 1.0],
  blueSelected: [0.6, 1.0, 1.0],
  blueZoomReticle: [0.4, 0.8, 1.0],
  green: [0.0, 1.0, 0.0],
  greenCreate: [0.0, 1.0, 0.1],
  greenHover: [0.35, 1.0, 0.35],
  greenFade: [0.0, 0.6, 0.0],
  greenFadeSel: [0.0, 0.8, 0.0],
  red: [1.0, 0.0, 0.0],
  redHover: [1.0, 0.3, 0.3],
  redFade: [0.6, 0.0, 0.0],
  redFadeSel: [0.8, 0.0, 0.0],
  yellow: [1.0, 1.0, 0.0],
  white: [1.0, 1.0, 1.0],
  rowText: [0.878, 0.878, 0.878], // row text grey
  grey0: [0.157, 0.157, 0.157],   // top/left inner bevel
  grey1: [0.314, 0.314, 0.314],   // bottom/right inner bevel
  grey2: [0.392, 0.392, 0.392],   // outer border frame
  grey3: [0.471, 0.471, 0.471],   // grandparent label text
  grey4: [0.549, 0.549, 0.549],   // unlocked tier badge text
  grey5: [0.588, 0.588, 0.588],   // zoom tooltip text
  red3: [1.0, 0.392, 0.392],      // locked tier badge text
  arrowDisabled: [0.65, 0.65, 0.65],
  black: [0.0, 0.0, 0.0],
};

// outer border and bevel sizes
const BORDER = 7;
const BEVEL = 2;
const MARGIN = BORDER + BEVEL;
const ORBIT_STEPS = 128;

// planets, moons, and orbit sizes
const PLANETS = [
  { id: "mercury",   code: "a", short: "mer", name: "Mercury",   tier: 0, reachable: false, rx: 55.05,  ry: 27.73, phase: 1.45,    period: 14,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/mercury" },
  { id: "venus",     code: "b", short: "ven", name: "Venus",     tier: 3, reachable: true,  rx: 77.55,  ry: 39.07, phase: 2.0,     period: 22,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/venus" },
  { id: "overworld", code: "c", short: "ovw", name: "Overworld", tier: 1, reachable: true,  rx: 96.95,  ry: 48.84, phase: 0.0,     period: 32,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/earth" },
  { id: "mars",      code: "d", short: "mar", name: "Mars",      tier: 2, reachable: true,  rx: 116.65, ry: 58.76, phase: 0.1667,  period: 46,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/mars" },
  { id: "asteroids", code: "e", short: "ast", name: "Asteroids", tier: 3, reachable: true,  rx: 129.05, ry: 65.01, phase: 0.7,     period: 64,  iconSize: [10, 10],selSize: [15, 15], zoomSize: [42, 42], hitSize: [20, 20], tex: TEX.spinAsteroid, flipBook: true },
  { id: "jupiter",   code: "f", short: "jup", name: "Jupiter",   tier: 0, reachable: false, rx: 140.95, ry: 71.00, phase: Math.PI, period: 86,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/jupiter" },
  { id: "saturn",    code: "g", short: "sat", name: "Saturn",    tier: 0, reachable: false, rx: 160.65, ry: 80.93, phase: 5.45,    period: 112, iconSize: [20, 8], selSize: [30, 12], zoomSize: [80, 32], hitSize: [28, 18], tex: "textures/ui/cosmos/celestial_selector/saturn" },
  { id: "uranus",    code: "h", short: "ura", name: "Uranus",    tier: 0, reachable: false, rx: 181.25, ry: 91.30, phase: 1.38,    period: 142, iconSize: [8, 20], selSize: [12, 30], zoomSize: [32, 80], hitSize: [18, 28], tex: "textures/ui/cosmos/celestial_selector/uranus" },
  { id: "neptune",   code: "i", short: "nep", name: "Neptune",   tier: 0, reachable: false, rx: 198.95, ry: 100.22,phase: 1.0,     period: 176, iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/neptune" },
];

const OVERWORLD_CHILDREN = [
  { id: "moon",    code: "m", short: "mon", name: "Moon",          tier: 1, reachable: true, rx: 153.45, ry: 77.65, phase: 0.4, period: 24, iconSize: [10, 10], selSize: [14, 14], hitSize: [20, 20], tex: "textures/ui/cosmos/celestial_selector/moon" },
  { id: "station", code: "s", short: "stn", name: "Space Station", tier: 1, reachable: true, rx: 93.65,  ry: 47.35, phase: 2.2, period: 16, iconSize: [12, 12], selSize: [16, 16], hitSize: [22, 22], tex: "textures/ui/cosmos/celestial_selector/space_station", isSatellite: true },
];

const ALL_BODIES = [...PLANETS, ...OVERWORLD_CHILDREN];
const UNREACHABLE_PLANETS = PLANETS.filter((p) => !p.reachable);

// y/n flags packed into #title_text while the form is open
const TITLE_PREFIX = "Celestial Panel ";
const STATION_PAGE_SIZE = 8;
const MAX_STATIONS = 16;

const FIELD_NAMES = [
  "tier2Ok",            // 'y' if tier >= 2
  "tier2No",            // 'y' if tier < 2
  "tier3Ok",            // 'y' if tier >= 3
  "tier3No",            // 'y' if tier < 3
  "mapMode",            // 'y' if mapMode
  "notMapMode",         // 'y' if !mapMode
  "canCreateOverworld", // 'y' if !playerHasStation && !mapMode && stationCount < MAX_STATIONS
  "hasAl",              // 'y' if aluminum >= 16 (or creative)
  "hasWf",              // 'y' if advanced_wafer >= 1 (or creative)
  "hasTn",              // 'y' if tin >= 32 (or creative)
  "hasIr",              // 'y' if iron >= 24 (or creative)
  "canAfford",          // 'y' if all 4 recipe materials satisfied
  "notAfford",          // 'y' if !canAfford
  "hasStations",        // 'y' if stationCount > 0
  "noStations",         // 'y' if stationCount is 0
  "singleStation",      // 'y' if stationCount is 1 (auto-select slot 0)
  "notSingleStation",   // 'y' if stationCount is not 1
  "hasPage2",           // 'y' if stationCount > 8
  "noPage2",            // 'y' if stationCount <= 8
  ...Array.from({ length: MAX_STATIONS }, (_, i) => `slotExists${i}`),
  ...Array.from({ length: MAX_STATIONS }, (_, i) => `slotOwned${i}`),
];

const FIELD_OFFSET = Object.fromEntries(FIELD_NAMES.map((n, i) => [n, TITLE_PREFIX.length + i]));

// server action button indices
const BTN = {
  launchOverworld: 0,
  launchMoon: 1,
  launchMars: 2,
  launchVenus: 3,
  launchAsteroids: 4,
  createStation: 5,
  exit: 6,
  launchStationBase: 7,  // 7..22 (station names)
  renameStationBase: 23, // 23..38 (owner names)
};
const TOTAL_BUTTONS = BTN.renameStationBase + MAX_STATIONS;

// client radio toggles so clicking around doesnt close the form
// cel_state toggle group
const CEL_STATE = {};
{
  let idx = 0;
  const reg = (name) => { CEL_STATE[name] = idx++; };
  reg("st_idle_empty"); // 0: empty-space click back to idle
  reg("st_idle_cat");   // 1: catalog header click back to idle
  reg("st_idle_back");  // 2: sol back button when zoomed
  for (const p of PLANETS) reg(`st_csel_${p.id}`);  // 3..11: catalog first click selects planet
  for (const p of PLANETS) reg(`st_msel_${p.id}`);  // 12..20: map first click selects planet
  for (const p of PLANETS) reg(`st_czoom_${p.id}`); // 21..29: catalog second click zooms planet
  for (const p of PLANETS) reg(`st_mzoom_${p.id}`); // 30..38: map second click zooms planet
  reg("st_pzoom_overworld");     // 39: parent overworld bar back to zoomed overworld
  reg("st_cmoon");               // 40: zoomed catalog moon row
  reg("st_mmoon");               // 41: zoomed map orbiting moon
  reg("st_cstation");            // 42: zoomed catalog space station row
  reg("st_mstation");            // 43: zoomed map orbiting space station
  reg("st_gmoon");               // 44: solar catalog grandchild moon row
  reg("st_gstation");            // 45: solar catalog grandchild space station row
  reg("st_pzoom_overworld_map"); // 46: center overworld hitbox while child selected
}

// cel_station toggle group
const CEL_STATION = { stn_none: 0 };
for (let i = 0; i < MAX_STATIONS; i++) CEL_STATION[`stn_slot_${i}`] = i + 1;

// cel_page toggle group
const CEL_PAGE = { stn_page_0: 0, stn_page_1: 1 };

const REGISTERED_TOGGLES = new Set([
  ...Object.keys(CEL_STATE),
  ...Object.keys(CEL_STATION),
  ...Object.keys(CEL_PAGE),
]);

// grouped toggle names used for visibility checks
const IDLE_TOGGLES = ["st_idle_empty", "st_idle_cat", "st_idle_back"];
const SOLAR_SEL_TOGGLES = [
  ...PLANETS.map((p) => `st_csel_${p.id}`),
  ...PLANETS.map((p) => `st_msel_${p.id}`),
];
const SOLAR_VIEW_TOGGLES = [...IDLE_TOGGLES, ...SOLAR_SEL_TOGGLES];
const MOON_TOGGLES = ["st_cmoon", "st_mmoon", "st_gmoon"];
const STATION_TOGGLES = ["st_cstation", "st_mstation", "st_gstation"];
const CHILD_SEL_TOGGLES = [...MOON_TOGGLES, ...STATION_TOGGLES];
const ZOOMED_VIEW_TOGGLES = [
  ...PLANETS.map((p) => `st_czoom_${p.id}`),
  ...PLANETS.map((p) => `st_mzoom_${p.id}`),
  "st_pzoom_overworld",
  "st_pzoom_overworld_map",
  ...CHILD_SEL_TOGGLES,
];
const IDLE_OR_STATION_TOGGLES = [...IDLE_TOGGLES, ...STATION_TOGGLES];

function solarSelTogglesFor(planetId) {
  return [`st_csel_${planetId}`, `st_msel_${planetId}`];
}
function zoomedPlanetTogglesFor(planetId) {
  if (planetId === "overworld") {
    return [
      "st_czoom_overworld",
      "st_mzoom_overworld",
      "st_pzoom_overworld",
      "st_pzoom_overworld_map",
      ...CHILD_SEL_TOGGLES,
    ];
  }
  return [`st_czoom_${planetId}`, `st_mzoom_${planetId}`];
}
function bodySelTogglesFor(bodyId) {
  if (bodyId === "moon") return MOON_TOGGLES;
  if (bodyId === "station") return STATION_TOGGLES;
  if (bodyId === "overworld") {
    return [
      "st_csel_overworld",
      "st_msel_overworld",
      "st_czoom_overworld",
      "st_mzoom_overworld",
      "st_pzoom_overworld",
      "st_pzoom_overworld_map",
    ];
  }
  return [
    `st_csel_${bodyId}`,
    `st_msel_${bodyId}`,
    `st_czoom_${bodyId}`,
    `st_mzoom_${bodyId}`,
  ];
}
const UNREACHABLE_SEL_TOGGLES = UNREACHABLE_PLANETS.flatMap((p) => bodySelTogglesFor(p.id));

// this builds flat boolean binding chains without nested parens
function flatOp(op, vars) {
  if (vars.length === 0) throw new Error(`flatOp(${op}): empty var list`);
  if (vars.length === 1) return vars[0];
  return `(${vars.join(` ${op} `)})`;
}

class BindingChain {
  constructor() {
    this.needTitle = false;
    this.steps = [];
    this.flagCache = new Map();
    this.toggleCache = new Map();
    this.nFlag = 0;
    this.nToggle = 0;
    this.nTmp = 0;
  }
  flag(fieldName, letter = "y") {
    if (!/^[a-z]$/.test(letter)) {
      throw new Error(`flag(${fieldName}, ${JSON.stringify(letter)}): value must be lowercase [a-z]`);
    }
    const k = FIELD_OFFSET[fieldName];
    if (k === undefined) throw new Error(`Unknown payload field: ${fieldName}`);
    const key = `${fieldName}:${letter}`;
    if (this.flagCache.has(key)) return this.flagCache.get(key);
    this.needTitle = true;
    const v = `#f${this.nFlag++}`;
    this.steps.push({
      binding_type: "view",
      source_property_name: `((('%.${k + 1}s' * #title_text) - ('%.${k}s' * #title_text)) = '${letter}')`,
      target_property_name: v,
    });
    this.flagCache.set(key, v);
    return v;
  }
  toggle(ctrlName) {
    if (!REGISTERED_TOGGLES.has(ctrlName)) {
      throw new Error(`Unknown toggle control referenced: ${ctrlName}`);
    }
    if (this.toggleCache.has(ctrlName)) return this.toggleCache.get(ctrlName);
    const v = `#t${this.nToggle++}`;
    this.steps.push({
      binding_type: "view",
      source_control_name: ctrlName,
      source_property_name: "#toggle_state",
      target_property_name: v,
    });
    this.toggleCache.set(ctrlName, v);
    return v;
  }
  orVars(vars) {
    if (vars.length === 1) return vars[0];
    const v = `#v${this.nTmp++}`;
    this.steps.push({
      binding_type: "view",
      source_property_name: flatOp("or", vars),
      target_property_name: v,
    });
    return v;
  }
  andVars(vars) {
    if (vars.length === 1) return vars[0];
    const v = `#v${this.nTmp++}`;
    this.steps.push({
      binding_type: "view",
      source_property_name: flatOp("and", vars),
      target_property_name: v,
    });
    return v;
  }
  orToggles(names) {
    return this.orVars(names.map((n) => this.toggle(n)));
  }
  notVar(varName) {
    if (!/^#[a-z0-9_]+$/.test(varName)) {
      throw new Error(`notVar requires a simple #var, got ${varName}`);
    }
    const v = `#v${this.nTmp++}`;
    this.steps.push({
      binding_type: "view",
      source_property_name: `(not ${varName})`,
      target_property_name: v,
    });
    return v;
  }
  // auto-selects slot 0 when there is only one station
  effStationSlot(k) {
    if (k === 0) {
      const auto0 = this.andVars([this.toggle("stn_none"), this.flag("singleStation")]);
      return this.orVars([this.toggle("stn_slot_0"), auto0]);
    }
    return this.toggle(`stn_slot_${k}`);
  }
  noSelectedStation() {
    return this.andVars([this.toggle("stn_none"), this.flag("notSingleStation")]);
  }
  hasSelectedStation() {
    return this.notVar(this.noSelectedStation());
  }
  finishVisible(finalVar) {
    const out = [];
    if (this.needTitle) out.push({ binding_name: "#title_text", binding_type: "global" });
    const last = this.steps[this.steps.length - 1];
    if (last && last.target_property_name === finalVar) {
      out.push(...this.steps.slice(0, -1), { ...last, target_property_name: "#visible" });
    } else {
      out.push(...this.steps, {
        binding_type: "view",
        source_property_name: finalVar,
        target_property_name: "#visible",
      });
    }
    return out;
  }
}

function vis(fn) {
  const b = new BindingChain();
  return b.finishVisible(fn(b));
}

const visFlag = (fieldName, letter = "y") => vis((b) => b.flag(fieldName, letter));
const visOrToggles = (names) => vis((b) => b.orToggles(names));
const visNotOrToggles = (names) => vis((b) => b.notVar(b.orToggles(names)));

// layout and control builders
const place = (size, offset = [0, 0], anchor = "top_left", anchorTo = anchor) => ({
  size,
  anchor_from: anchor,
  anchor_to: anchorTo,
  offset,
});

function sprite(texture, uv, uvSize, size, offset = [0, 0], opts = {}) {
  const { anchor = "top_left", anchorTo = anchor, color, layer, alpha, anims, bindings, fill, clips, keepRatio } = opts;
  const o = {
    type: "image",
    texture,
    ...place(size, offset, anchor, anchorTo),
  };
  if (uv !== undefined) o.uv = uv;
  if (uvSize !== undefined) o.uv_size = uvSize;
  if (keepRatio !== undefined) o.keep_ratio = keepRatio;
  if (color !== undefined) o.color = color;
  if (layer !== undefined) o.layer = layer;
  if (alpha !== undefined) o.alpha = alpha;
  if (anims !== undefined) o.anims = anims;
  if (bindings !== undefined) o.bindings = bindings;
  if (fill !== undefined) o.fill = fill;
  if (clips !== undefined) o.clips_children = clips;
  return o;
}

function label(text, size, offset = [0, 0], opts = {}) {
  const { anchor = "top_left", anchorTo = anchor, color = COL.white, align = "left", shadow = false, layer = 3, bindings, anims, fontScale } = opts;
  const o = {
    type: "label",
    text,
    color,
    shadow,
    text_alignment: align,
    ...place(size, offset, anchor, anchorTo),
    layer,
  };
  if (fontScale !== undefined) o.font_scale_factor = fontScale;
  if (bindings) o.bindings = bindings;
  if (anims) o.anims = anims;
  return o;
}

function emptyPanel(size, offset = [0, 0], anchor = "top_left") {
  return { type: "panel", ...place(size, offset, anchor, anchor) };
}

// this makes a clickable form button that sends an action back to script
function formButton(index, size, offset, controls, opts = {}) {
  const { anchor = "top_left", anchorTo = anchor, layer = 4, bindings, sound = "random.click", clips } = opts;
  const btn = {
    type: "button",
    ...place(size, [0, 0], "top_left", "top_left"),
    collection_index: index,
    focus_enabled: true,
    hover_enabled: true,
    default_control: "default",
    hover_control: "hover",
    pressed_control: "pressed",
    ...(sound ? { sound_name: sound } : {}),
    ...(clips ? { clips_children: true } : {}),
    button_mappings: [
      { from_button_id: "button.menu_select", to_button_id: "button.form_button_click", mapping_type: "pressed" },
      { from_button_id: "button.menu_ok", to_button_id: "button.form_button_click", mapping_type: "focused" },
    ],
    bindings: [
      { binding_type: "collection_details", binding_collection_name: "form_buttons" },
    ],
    controls,
  };
  const wrap = {
    type: "collection_panel",
    collection_name: "form_buttons",
    ...place(size, offset, anchor, anchorTo),
    layer,
    controls: [{ btn }],
  };
  if (bindings) wrap.bindings = bindings;
  return wrap;
}

// this makes a client-side radio toggle entry
function radioToggleEntry(name, group, forcedIndex, size, offset, states, opts = {}) {
  if (!REGISTERED_TOGGLES.has(name)) {
    throw new Error(`Unregistered toggle name: ${name}`);
  }
  const {
    anchor = "top_left",
    anchorTo = anchor,
    layer = 4,
    bindings,
    silent = false,
    defaultSelected = false,
    defaultGroupIndex = 0,
    clips = false,
  } = opts;
  const base = silent ? "@celestial.radio_toggle_silent" : "@celestial.radio_toggle";
  const body = {
    ...place(size, offset, anchor, anchorTo),
    layer,
    toggle_name: group,
    toggle_group_forced_index: forcedIndex,
    toggle_group_default_selected: defaultGroupIndex,
    toggle_default_state: defaultSelected,
    ...(clips ? { clips_children: true } : {}),
    controls: [
      { unchecked: states.unchecked },
      { unchecked_hover: states.unchecked_hover },
      { checked: states.checked },
      { checked_hover: states.checked_hover },
    ],
  };
  if (bindings) body.bindings = bindings;
  return { [`${name}${base}`]: body };
}

// this emits the 128-step orbit offset animation for a body
function addOrbitChain(out, body, steps = ORBIT_STEPS) {
  const dur = +(body.period / steps).toFixed(4);
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = body.phase + (2 * Math.PI * i) / steps;
    pts.push([+(body.rx * Math.cos(t)).toFixed(2), +(body.ry * Math.sin(t)).toFixed(2)]);
  }
  for (let i = 0; i < steps; i++) {
    out[`${body.short}_orb_s${i}`] = {
      anim_type: "offset",
      easing: "linear",
      duration: dur,
      from: pts[i],
      to: pts[(i + 1) % steps],
      next: `@celestial.${body.short}_orb_s${(i + 1) % steps}`,
    };
  }
  return pts[0];
}

function makeOrbitHoverStates(hitSize, hovSize) {
  const empty = emptyPanel(hitSize);
  const hoverRet = sprite(TEX.gui0, [266, 29], [100, 100], hovSize, [0, 0], {
    anchor: "center",
    color: COL.yellow,
    layer: 4,
  });
  return {
    unchecked: empty,
    checked: empty,
    unchecked_hover: hoverRet,
    checked_hover: hoverRet,
  };
}

function makeOrbitingPlanetControl(planet, startOffset) {
  const [ix, iy] = planet.iconSize;
  const [sx, sy] = planet.selSize;
  const [hx, hy] = planet.hitSize;
  const retSize = [Math.max(sx, sy) + 10, Math.max(sx, sy) + 10];
  const hovSize = [Math.max(ix, iy) + 10, Math.max(ix, iy) + 10];
  const boxSize = [Math.max(hx, retSize[0]) + 4, Math.max(hy, retSize[1]) + 4];
  const selPair = solarSelTogglesFor(planet.id);
  const visSel = visOrToggles(selPair);
  const visUnsel = visNotOrToggles(selPair);

  const iconProps = (w, h, vBind) => {
    if (planet.flipBook) {
      return sprite(TEX.spinAsteroid, "@celestial.asteroid_flip", [80, 80], [w, h], [0, 0], {
        anchor: "center",
        layer: 2,
        keepRatio: false,
        bindings: vBind,
      });
    }
    return sprite(planet.tex, undefined, undefined, [w, h], [0, 0], {
      anchor: "center",
      layer: 2,
      bindings: vBind,
    });
  };

  return {
    type: "panel",
    ...place(boxSize, startOffset, "center", "center"),
    layer: 4,
    anims: [`@celestial.${planet.short}_orb_s0`],
    controls: [
      { icon_normal: iconProps(ix, iy, visUnsel) },
      { icon_selected: iconProps(sx, sy, visSel) },
      {
        selected_reticle: sprite(TEX.gui0, [266, 29], [100, 100], retSize, [0, 0], {
          anchor: "center",
          color: COL.yellow,
          layer: 3,
          anims: ["@celestial.select_pulse_in"],
          bindings: visSel,
        }),
      },
      // first click on map selects the planet
      radioToggleEntry(
        `st_msel_${planet.id}`,
        "cel_state",
        CEL_STATE[`st_msel_${planet.id}`],
        [hx, hy],
        [0, 0],
        makeOrbitHoverStates([hx, hy], hovSize),
        { anchor: "center", layer: 5, bindings: visUnsel }
      ),
      // second click on map zooms into the planet
      radioToggleEntry(
        `st_mzoom_${planet.id}`,
        "cel_state",
        CEL_STATE[`st_mzoom_${planet.id}`],
        [hx, hy],
        [0, 0],
        makeOrbitHoverStates([hx, hy], hovSize),
        { anchor: "center", layer: 5, bindings: visSel }
      ),
    ],
  };
}

function makeOrbitingChildControl(child, mapToggleName, selToggles, startOffset, opts = {}) {
  const { extraVis, layer = 6 } = opts;
  const [ix, iy] = child.iconSize;
  const [sx, sy] = child.selSize;
  const [hx, hy] = child.hitSize;
  const retSize = [Math.max(sx, sy) + 10, Math.max(sx, sy) + 10];
  const hovSize = [Math.max(ix, iy) + 10, Math.max(ix, iy) + 10];
  const boxSize = [Math.max(hx, retSize[0]) + 4, Math.max(hy, retSize[1]) + 4];
  const visSel = visOrToggles(selToggles);
  const visUnsel = visNotOrToggles(selToggles);

  const panel = {
    type: "panel",
    ...place(boxSize, startOffset, "center", "center"),
    layer,
    anims: [`@celestial.${child.short}_orb_s0`],
    controls: [
      {
        icon_normal: sprite(child.tex, undefined, undefined, [ix, iy], [0, 0], {
          anchor: "center",
          layer: 2,
          bindings: visUnsel,
        }),
      },
      {
        icon_selected: sprite(child.tex, undefined, undefined, [sx, sy], [0, 0], {
          anchor: "center",
          layer: 2,
          bindings: visSel,
        }),
      },
      {
        selected_reticle: sprite(TEX.gui0, [266, 29], [100, 100], retSize, [0, 0], {
          anchor: "center",
          color: COL.blueZoomReticle,
          layer: 3,
          anims: ["@celestial.select_pulse_in"],
          bindings: visSel,
        }),
      },
      radioToggleEntry(
        mapToggleName,
        "cel_state",
        CEL_STATE[mapToggleName],
        [hx, hy],
        [0, 0],
        makeOrbitHoverStates([hx, hy], hovSize),
        { anchor: "center", layer: 5, bindings: visUnsel }
      ),
    ],
  };
  if (extraVis) panel.bindings = extraVis;
  return panel;
}

// this builds solar_system_map.json with all planet orbits
function buildSolarSystemMap() {
  const out = { namespace: "celestial" };

  // spinning asteroid flipbook animation
  out.asteroid_flip = {
    anim_type: "flip_book",
    initial_uv: [0, 0],
    frame_count: 12,
    frame_step: 80,
    fps: 4,
    easing: "linear",
    looping: true,
  };

  out.select_pulse_in = {
    anim_type: "alpha",
    duration: 0.45,
    from: 0.2,
    to: 1.0,
    next: "@celestial.select_pulse_out",
  };
  out.select_pulse_out = {
    anim_type: "alpha",
    duration: 0.45,
    from: 1.0,
    to: 0.2,
    next: "@celestial.select_pulse_in",
  };
  for (const dim of [50, 60, 98]) {
    out[`zoom_reticle_shrink_${dim}`] = {
      anim_type: "size",
      duration: 0.35,
      easing: "out_cubic",
      from: [120, 120],
      to: [dim, dim],
    };
  }
  out.tooltip_slide_up = {
    anim_type: "offset",
    duration: 0.35,
    easing: "out_cubic",
    from: [-108, 38],
    to: [-108, -9],
  };
  out.text_pulse_in = {
    anim_type: "alpha",
    duration: 0.75,
    from: 0.0,
    to: 1.0,
    next: "@celestial.text_pulse_out",
  };
  out.text_pulse_out = {
    anim_type: "alpha",
    duration: 0.75,
    from: 1.0,
    to: 0.0,
    next: "@celestial.text_pulse_in",
  };

  const controls = [
    {
      orbits_ring_img: sprite(TEX.orbits, undefined, undefined, [401, 202], [0, 0], {
        anchor: "center",
        layer: 1,
      }),
    },
    {
      sol_star: sprite(TEX.sol, undefined, undefined, [16, 16], [0, 0], {
        anchor: "center",
        layer: 2,
      }),
    },
  ];

  for (const p of PLANETS) {
    const startPt = addOrbitChain(out, p, ORBIT_STEPS);
    controls.push({
      [`orbit_${p.id}`]: makeOrbitingPlanetControl(p, startPt),
    });
  }

  out.solar_system_view = {
    type: "panel",
    ...place([401, 202], [0, 0], "center", "center"),
    layer: 2,
    bindings: visOrToggles(SOLAR_VIEW_TOGGLES),
    controls,
  };

  return out;
}

// this builds planet_views.json for zoomed planets and moons
function buildPlanetViews() {
  const out = { namespace: "celestial" };
  const moonStart = addOrbitChain(out, OVERWORLD_CHILDREN[0], ORBIT_STEPS);
  const stationStart = addOrbitChain(out, OVERWORLD_CHILDREN[1], ORBIT_STEPS);
  const controls = [];

  for (const p of PLANETS) {
    const [zw, zh] = p.zoomSize;
    const retDim = Math.max(zw, zh) + 18; // 50, 60, or 98

    const planetImg = p.flipBook
      ? sprite(TEX.spinAsteroid, "@celestial.asteroid_flip", [80, 80], [zw, zh], [0, 0], {
          anchor: "center",
          layer: 2,
          keepRatio: false,
        })
      : sprite(p.tex, undefined, undefined, [zw, zh], [0, 0], {
          anchor: "center",
          layer: 2,
        });

    const zoomReticleOpts = {
      anchor: "center",
      color: COL.blueZoomReticle,
      layer: 3,
      anims: [`@celestial.zoom_reticle_shrink_${retDim}`],
    };
    if (p.id === "overworld") {
      zoomReticleOpts.bindings = visNotOrToggles(CHILD_SEL_TOGGLES);
    }

    const viewChildren = [
      { planet_art: planetImg },
      { zoom_reticle: sprite(TEX.gui0, [266, 29], [100, 100], [retDim, retDim], [0, 0], zoomReticleOpts) },
    ];

    if (p.id === "overworld") {
      viewChildren.push(
        // clicking center overworld re-selects it while staying zoomed
        radioToggleEntry(
          "st_pzoom_overworld_map",
          "cel_state",
          CEL_STATE.st_pzoom_overworld_map,
          [zw + 8, zh + 8],
          [0, 0],
          makeOrbitHoverStates([zw + 8, zh + 8], [retDim, retDim]),
          { anchor: "center", layer: 5, bindings: visOrToggles(CHILD_SEL_TOGGLES) }
        ),
        {
          moon_orbit_ring: sprite(TEX.moonOrbit, undefined, undefined, [323, 163], [0, 0], {
            anchor: "center",
            layer: 1,
          }),
        },
        {
          orbit_moon: makeOrbitingChildControl(OVERWORLD_CHILDREN[0], "st_mmoon", MOON_TOGGLES, moonStart, {
            layer: 6,
          }),
        },
        {
          station_orbit_ring: sprite(TEX.stationOrbit, undefined, undefined, [196, 99], [0, 0], {
            anchor: "center",
            layer: 1,
            bindings: visFlag("hasStations"),
          }),
        },
        {
          orbit_station: makeOrbitingChildControl(OVERWORLD_CHILDREN[1], "st_mstation", STATION_TOGGLES, stationStart, {
            extraVis: visFlag("hasStations"),
            layer: 7,
          }),
        }
      );
    }

    controls.push({
      [`zoomed_${p.id}`]: {
        type: "panel",
        ...place(["100%", "100%"], [0, 0], "center", "center"),
        layer: 2,
        bindings: visOrToggles(zoomedPlanetTogglesFor(p.id)),
        controls: viewChildren,
      },
    });
  }

  out.zoomed_planet_views = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "center", "center"),
    layer: 2,
    bindings: visOrToggles(ZOOMED_VIEW_TOGGLES),
    controls,
  };

  return out;
}

// this builds station_recipe_panel.json for launch and station creation
function makeGreenLaunchButton(btnIdx, bindings) {
  return formButton(
    btnIdx,
    [74, 11],
    [0, 0],
    [
      { default: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.green, layer: 1 }) },
      { hover:   sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
      { pressed: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
      { lbl: label("LAUNCH", [66, 10], [1, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
    ],
    { anchor: "top_right", layer: 2, bindings }
  );
}

function makeRedLaunchStatic(bindings) {
  return {
    ...sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], {
      anchor: "top_right",
      color: COL.red,
      layer: 2,
      bindings,
    }),
    controls: [
      { lbl: label("LAUNCH", [66, 10], [1, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
    ],
  };
}

function makeRecipeMaterial(id, itemTex, displayName, countStr, flagField, xPos) {
  return {
    [`mat_${id}`]: {
      type: "panel",
      ...place([18, 27], [xPos, 160], "top_left", "top_left"),
      layer: 6,
      controls: [
        { icon: sprite(itemTex, undefined, undefined, [16, 16], [1, 0], { layer: 1 }) },
        {
          tooltip_btn: {
            type: "button",
            ...place([16, 16], [1, 0], "top_left", "top_left"),
            focus_enabled: false,
            hover_enabled: true,
            layer: 3,
            hover_control: "hover",
            default_control: "default",
            pressed_control: "hover",
            controls: [
              { default: emptyPanel([16, 16]) },
              {
                hover: {
                  type: "custom",
                  renderer: "hover_text_renderer",
                  allow_clipping: false,
                  ...place([16, 16], [0, 0], "top_left", "top_left"),
                  layer: 50,
                  property_bag: { "#hover_text": displayName },
                },
              },
            ],
          },
        },
        {
          qty_green: label(countStr, [18, 10], [0, 17], {
            color: COL.green,
            align: "center",
            fontScale: 0.9,
            layer: 4,
            bindings: visFlag(flagField, "y"),
          }),
        },
        {
          qty_red: label(countStr, [18, 10], [0, 17], {
            color: COL.red,
            align: "center",
            fontScale: 0.9,
            layer: 4,
            bindings: visFlag(flagField, "n"),
          }),
        },
      ],
    },
  };
}

function buildStationRecipePanel() {
  const out = { namespace: "celestial" };

  const planetLaunchWrap = {
    planet_launch_wrap: {
      type: "panel",
      ...place([74, 11], [0, 0], "top_right", "top_right"),
      layer: 14,
      controls: [
        {
          launch_overworld: makeGreenLaunchButton(
            BTN.launchOverworld,
            vis((b) => b.andVars([b.flag("notMapMode"), b.orToggles(bodySelTogglesFor("overworld"))]))
          ),
        },
        {
          launch_moon: makeGreenLaunchButton(
            BTN.launchMoon,
            vis((b) => b.andVars([b.flag("notMapMode"), b.orToggles(MOON_TOGGLES)]))
          ),
        },
        {
          launch_mars: makeGreenLaunchButton(
            BTN.launchMars,
            vis((b) => b.andVars([b.flag("notMapMode"), b.flag("tier2Ok"), b.orToggles(bodySelTogglesFor("mars"))]))
          ),
        },
        {
          launch_venus: makeGreenLaunchButton(
            BTN.launchVenus,
            vis((b) => b.andVars([b.flag("notMapMode"), b.flag("tier3Ok"), b.orToggles(bodySelTogglesFor("venus"))]))
          ),
        },
        {
          launch_asteroids: makeGreenLaunchButton(
            BTN.launchAsteroids,
            vis((b) => b.andVars([b.flag("notMapMode"), b.flag("tier3Ok"), b.orToggles(bodySelTogglesFor("asteroids"))]))
          ),
        },
        {
          launch_red: makeRedLaunchStatic(
            vis((b) => {
              const unreach = b.orToggles(UNREACHABLE_SEL_TOGGLES);
              const marsLock = b.andVars([b.orToggles(bodySelTogglesFor("mars")), b.flag("tier2No")]);
              const t3Sel = b.orToggles([...bodySelTogglesFor("venus"), ...bodySelTogglesFor("asteroids")]);
              const t3Lock = b.andVars([t3Sel, b.flag("tier3No")]);
              const blocked = b.orVars([unreach, marsLock, t3Lock]);
              return b.andVars([b.flag("notMapMode"), blocked]);
            })
          ),
        },
      ],
    },
  };

  out.right_planet_panel = {
    type: "panel",
    ...place([96, 206], [0, 0], "top_right", "top_right"),
    layer: 12,
    bindings: visNotOrToggles(IDLE_OR_STATION_TOGGLES),
    controls: [
      {
        info_frame: sprite(TEX.gui1, [63, 0], [96, 139], [96, 139], [0, 0], {
          color: COL.blue,
          layer: 1,
        }),
      },
      planetLaunchWrap,
      {
        create_station_box: {
          type: "panel",
          ...place([96, 206], [0, 0], "top_left", "top_left"),
          layer: 4,
          bindings: vis((b) => b.andVars([b.orToggles(bodySelTogglesFor("overworld")), b.flag("canCreateOverworld")])),
          controls: [
            { connector: sprite(TEX.gui1, [0, 170], [61, 4], [61, 4], [17, 129], { color: COL.blue, layer: 2 }) },
            { top_cap:   sprite(TEX.gui1, [159, 102], [93, 4], [93, 4], [1, 134], { color: COL.blue, layer: 2 }) },
            { body_bg:   sprite(TEX.gui1, [159, 106], [93, 43], [93, 52], [1, 138], { color: COL.blue, keepRatio: false, layer: 2 }) },
            {
              msg_white: label("A Space Station can be created here!", [89, 22], [3, 138], {
                color: COL.white,
                align: "center",
                fontScale: 0.8,
                layer: 3,
              }),
            },
            {
              msg_green_pulse: label("A Space Station can be created here!", [89, 22], [3, 138], {
                color: COL.green,
                align: "center",
                fontScale: 0.8,
                layer: 4,
                anims: ["@celestial.text_pulse_in"],
              }),
            },
            makeRecipeMaterial("al", "textures/items/aluminum_ingot", "Aluminum Ingot", "16", "hasAl", 5),
            makeRecipeMaterial("wf", "textures/items/advanced_wafer", "Advanced Wafer", "1", "hasWf", 28),
            makeRecipeMaterial("tn", "textures/items/tin_ingot", "Tin Ingot", "32", "hasTn", 51),
            makeRecipeMaterial("ir", "textures/items/iron_ingot", "Iron Ingot", "24", "hasIr", 74),
            {
              create_btn_green: formButton(
                BTN.createStation,
                [93, 12],
                [1, 191],
                [
                  { default: sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], { color: COL.greenCreate, layer: 1 }) },
                  { hover:   sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], { color: COL.greenHover, layer: 1 }) },
                  { pressed: sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], { color: COL.greenHover, layer: 1 }) },
                  { lbl: label("CREATE", [89, 10], [0, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
                ],
                { layer: 6, bindings: visFlag("canAfford") }
              ),
            },
            {
              create_btn_red: {
                ...sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [1, 191], {
                  color: COL.red,
                  layer: 6,
                  bindings: visFlag("notAfford"),
                }),
                controls: [
                  { lbl: label("CREATE", [89, 10], [0, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
                ],
              },
            },
          ],
        },
      },
    ],
  };

  return out;
}

// this builds station_list_panel.json for picking and launching to stations
function makeStationNameCollectionLabel(slotIdx) {
  return {
    station_name_col: {
      type: "collection_panel",
      collection_name: "form_buttons",
      ...place([82, 10], [7, 1], "top_left", "top_left"),
      layer: 3,
      controls: [
        {
          name_lbl: {
            type: "label",
            text: "#form_button_text",
            color: COL.white,
            shadow: false,
            text_alignment: "left",
            font_scale_factor: 0.9,
            ...place([82, 10], [0, 0], "top_left", "top_left"),
            collection_index: BTN.launchStationBase + slotIdx,
            layer: 3,
            bindings: [
              {
                binding_name: "#form_button_text",
                binding_type: "collection",
                binding_collection_name: "form_buttons",
              },
            ],
          },
        },
      ],
    },
  };
}

function makeStationRowSlot(slotIdx) {
  const isPage1 = slotIdx >= STATION_PAGE_SIZE;
  const visSlot = vis((b) => {
    const pageOk = isPage1 ? b.toggle("stn_page_1") : b.notVar(b.toggle("stn_page_1"));
    return b.andVars([pageOk, b.flag(`slotExists${slotIdx}`)]);
  });
  const visSelected = vis((b) => b.effStationSlot(slotIdx));
  const visUnselected = vis((b) => b.notVar(b.effStationSlot(slotIdx)));

  return {
    [`station_slot_${slotIdx}`]: {
      type: "panel",
      ...place([100, 14], [0, 0], "top_right", "top_right"),
      layer: 4,
      bindings: visSlot,
      controls: [
        {
          unselected: {
            type: "panel",
            ...place([93, 12], [-2, 0], "top_right", "top_right"),
            layer: 4,
            clips_children: true,
            bindings: visUnselected,
            controls: [
              radioToggleEntry(
                `stn_slot_${slotIdx}`,
                "cel_station",
                CEL_STATION[`stn_slot_${slotIdx}`],
                [93, 12],
                [0, 0],
                {
                  unchecked:       sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], { color: COL.blue, layer: 1 }),
                  unchecked_hover: sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], { color: COL.blueHover, layer: 1 }),
                  checked:         sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], { color: COL.blueSelected, layer: 1 }),
                  checked_hover:   sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], { color: COL.blueSelected, layer: 1 }),
                },
                { layer: 1 }
              ),
              makeStationNameCollectionLabel(slotIdx),
            ],
          },
        },
        {
          selected: {
            type: "panel",
            ...place([93, 12], [-7, 0], "top_right", "top_right"),
            layer: 4,
            clips_children: true,
            bindings: visSelected,
            controls: [
              { bg: sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], { color: COL.blueSelected, layer: 1 }) },
              makeStationNameCollectionLabel(slotIdx),
            ],
          },
        },
      ],
    },
  };
}

function buildStationListPanel() {
  const out = { namespace: "celestial" };

  // launch buttons for each station slot plus disabled state
  const stationLaunchControls = [];
  for (let k = 0; k < MAX_STATIONS; k++) {
    stationLaunchControls.push({
      [`launch_stn_${k}`]: makeGreenLaunchButton(
        BTN.launchStationBase + k,
        vis((b) => b.andVars([b.flag("notMapMode"), b.effStationSlot(k)]))
      ),
    });
  }
  stationLaunchControls.push({
    launch_stn_red: makeRedLaunchStatic(
      vis((b) => b.andVars([b.flag("notMapMode"), b.noSelectedStation()]))
    ),
  });

  // owner name labels pulled from form buttons
  const ownerValControls = [];
  for (let k = 0; k < MAX_STATIONS; k++) {
    ownerValControls.push({
      [`owner_val_${k}`]: {
        type: "label",
        text: "#form_button_text",
        color: COL.white,
        shadow: false,
        text_alignment: "center",
        font_scale_factor: 0.9,
        ...place([89, 10], [0, 0], "top_left", "top_left"),
        collection_index: BTN.renameStationBase + k,
        layer: 3,
        bindings: [
          {
            binding_name: "#form_button_text",
            binding_type: "collection",
            binding_collection_name: "form_buttons",
          },
          ...vis((b) => b.effStationSlot(k)),
        ],
      },
    });
  }

  // station list rows across two pages plus scroll down
  const listControls = [];
  for (let k = 0; k < MAX_STATIONS; k++) {
    listControls.push(makeStationRowSlot(k));
  }
  listControls.push({
    scroll_down_row: {
      type: "panel",
      ...place([100, 6], [0, 0], "top_right", "top_right"),
      layer: 5,
      controls: [
        radioToggleEntry(
          "stn_page_1",
          "cel_page",
          CEL_PAGE.stn_page_1,
          [61, 4],
          [-24, -1],
          {
            unchecked:       sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blue, layer: 1 }),
            unchecked_hover: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blueHover, layer: 1 }),
            checked:         sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }),
            checked_hover:   sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }),
          },
          {
            anchor: "top_right",
            layer: 5,
            bindings: vis((b) => b.andVars([b.notVar(b.toggle("stn_page_1")), b.flag("hasPage2")])),
          }
        ),
        {
          scroll_down_disabled: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [-24, -1], {
            anchor: "top_right",
            color: COL.arrowDisabled,
            layer: 5,
            bindings: vis((b) => b.orVars([b.toggle("stn_page_1"), b.flag("noPage2")])),
          }),
        },
      ],
    },
  });

  out.right_station_panel = {
    type: "panel",
    ...place([100, 175], [0, 0], "top_right", "top_right"),
    layer: 12,
    bindings: visOrToggles(STATION_TOGGLES),
    controls: [
      {
        station_launch_wrap: {
          type: "panel",
          ...place([74, 11], [0, 0], "top_right", "top_right"),
          layer: 14,
          controls: stationLaunchControls,
        },
      },
      {
        owner_empty: {
          ...sprite(TEX.gui1, [95, 186], [95, 53], [95, 53], [0, 0], {
            anchor: "top_right",
            color: COL.blue,
            layer: 2,
            bindings: vis((b) => b.noSelectedStation()),
          }),
          controls: [
            {
              prompt_lbl: label("Select a Space Station", [89, 20], [3, 19], {
                align: "center",
                fontScale: 0.9,
                layer: 3,
              }),
            },
          ],
        },
      },
      {
        owner_filled: {
          ...sprite(TEX.gui1, [0, 186], [95, 53], [95, 53], [0, 0], {
            anchor: "top_right",
            color: COL.blue,
            layer: 2,
            bindings: vis((b) => b.hasSelectedStation()),
          }),
          controls: [
            { owner_hdr: label("Owner:", [80, 10], [10, 17], { align: "left", fontScale: 0.9, layer: 3 }) },
            {
              owner_slot: {
                type: "collection_panel",
                collection_name: "form_buttons",
                ...place([89, 11], [3, 29], "top_left", "top_left"),
                layer: 3,
                controls: ownerValControls,
              },
            },
          ],
        },
      },
      // scroll up arrow back to page 0
      radioToggleEntry(
        "stn_page_0",
        "cel_page",
        CEL_PAGE.stn_page_0,
        [61, 4],
        [-24, 45],
        {
          unchecked:       sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blue, layer: 1 }),
          unchecked_hover: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blueHover, layer: 1 }),
          checked:         sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }),
          checked_hover:   sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }),
        },
        {
          anchor: "top_right",
          layer: 5,
          defaultSelected: true,
          bindings: vis((b) => b.toggle("stn_page_1")),
        }
      ),
      {
        scroll_up_disabled: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [-24, 45], {
          anchor: "top_right",
          color: COL.arrowDisabled,
          layer: 5,
          bindings: vis((b) => b.notVar(b.toggle("stn_page_1"))),
        }),
      },
      {
        station_list_stack: {
          type: "stack_panel",
          orientation: "vertical",
          ...place([100, 118], [0, 50], "top_right", "top_right"),
          layer: 6,
          controls: listControls,
        },
      },
    ],
  };

  return out;
}

// this builds celestial_base.json with the main screen shell and catalog
function makeFadeControls(body, selected) {
  const gCol = selected ? COL.greenFadeSel : COL.greenFade;
  const rCol = selected ? COL.redFadeSel : COL.redFade;
  if (!body.reachable) {
    return [{ fade_red: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: rCol, layer: 1 }) }];
  }
  if (body.tier <= 1) {
    return [{ fade_green: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: gCol, layer: 1 }) }];
  }
  const okField = body.tier === 2 ? "tier2Ok" : "tier3Ok";
  const noField = body.tier === 2 ? "tier2No" : "tier3No";
  return [
    { fade_green: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: gCol, layer: 1, bindings: visFlag(okField) }) },
    { fade_red:   sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: rCol, layer: 1, bindings: visFlag(noField) }) },
  ];
}

function makeCatalogVisualState(body, frameColor, brightFade) {
  return {
    type: "panel",
    ...place([93, 12], [0, 0], "top_left", "top_left"),
    controls: [
      ...makeFadeControls(body, brightFade),
      { frame: sprite(TEX.gui0, [95, 464], [93, 12], [93, 12], [0, 0], { color: frameColor, layer: 2 }) },
    ],
  };
}

function makeCatalogToggleBox(body, toggleName, xOff, frameColor, hoverColor, brightFade, vBind) {
  const box = {
    type: "panel",
    ...place([93, 12], [2 + xOff, 0], "top_left", "top_left"),
    layer: 4,
    controls: [
      radioToggleEntry(
        toggleName,
        "cel_state",
        CEL_STATE[toggleName],
        [93, 12],
        [0, 0],
        {
          unchecked:       makeCatalogVisualState(body, frameColor, brightFade),
          unchecked_hover: makeCatalogVisualState(body, hoverColor, true),
          checked:         makeCatalogVisualState(body, COL.blueSelected, true),
          checked_hover:   makeCatalogVisualState(body, COL.blueSelected, true),
        },
        { layer: 1 }
      ),
      {
        lbl: label(body.name, [84, 10], [5, 1], {
          color: COL.rowText,
          align: "left",
          fontScale: 0.9,
          layer: 4,
        }),
      },
    ],
  };
  if (vBind) box.bindings = vBind;
  return box;
}

function makeCatalogStaticSelectedBox(body, xOff, vBind) {
  return {
    type: "panel",
    ...place([93, 12], [2 + xOff, 0], "top_left", "top_left"),
    layer: 4,
    bindings: vBind,
    controls: [
      ...makeFadeControls(body, true),
      { frame: sprite(TEX.gui0, [95, 464], [93, 12], [93, 12], [0, 0], { color: COL.blueSelected, layer: 2 }) },
      {
        lbl: label(body.name, [84, 10], [5, 1], {
          color: COL.rowText,
          align: "left",
          fontScale: 0.9,
          layer: 4,
        }),
      },
    ],
  };
}

function makeSolarPlanetRow(planet) {
  const selPair = solarSelTogglesFor(planet.id);
  const visUnsel = visNotOrToggles(selPair);
  const visSel = visOrToggles(selPair);
  return {
    type: "panel",
    ...place([110, 14], [0, 0], "top_left", "top_left"),
    layer: 4,
    controls: [
      {
        unselected: makeCatalogToggleBox(
          planet,
          `st_csel_${planet.id}`,
          0,
          COL.blue,
          COL.blueHover,
          false,
          visUnsel
        ),
      },
      {
        selected: makeCatalogToggleBox(
          planet,
          `st_czoom_${planet.id}`,
          5,
          COL.blueSelected,
          COL.blueSelected,
          true,
          visSel
        ),
      },
    ],
  };
}

function makeGrandchildRow(child, toggleName, rowVis) {
  return {
    type: "panel",
    ...place([110, 14], [0, 0], "top_left", "top_left"),
    layer: 4,
    bindings: rowVis,
    controls: [
      {
        unselected: makeCatalogToggleBox(
          child,
          toggleName,
          10,
          COL.blue,
          COL.blueHover,
          false,
          undefined
        ),
      },
    ],
  };
}

function makeZoomedChildRow(child, toggleName, selToggles, rowVis) {
  const row = {
    type: "panel",
    ...place([110, 14], [0, 0], "top_left", "top_left"),
    layer: 4,
    controls: [
      {
        unselected: makeCatalogToggleBox(
          child,
          toggleName,
          0,
          COL.blue,
          COL.blueHover,
          false,
          visNotOrToggles(selToggles)
        ),
      },
      {
        selected: makeCatalogStaticSelectedBox(child, 5, visOrToggles(selToggles)),
      },
    ],
  };
  if (rowVis) row.bindings = rowVis;
  return row;
}

function buildCelestialBase() {
  const out = { namespace: "celestial" };

  // base radio toggle templates
  out.radio_toggle_base = {
    type: "toggle",
    focus_enabled: true,
    radio_toggle_group: true,
    toggle_default_state: false,
    checked_control: "checked",
    checked_hover_control: "checked_hover",
    unchecked_control: "unchecked",
    unchecked_hover_control: "unchecked_hover",
    toggle_on_button: "toggle.toggle_on",
    toggle_off_button: "toggle.toggle_off",
  };
  out["radio_toggle@celestial.radio_toggle_base"] = {
    sound_name: "random.click",
    button_mappings: [
      { from_button_id: "button.menu_select", to_button_id: "button.menu_select", mapping_type: "pressed" },
      { from_button_id: "button.menu_ok", to_button_id: "button.menu_ok", mapping_type: "focused" },
    ],
  };
  // silent radio toggle with no click sound
  out["radio_toggle_silent@celestial.radio_toggle_base"] = {
    button_mappings: [
      { from_button_id: "button.menu_select", to_button_id: "button.menu_select", mapping_type: "pressed" },
      { from_button_id: "button.menu_ok", to_button_id: "button.menu_ok", mapping_type: "focused" },
    ],
  };

  // screen routing wrappers for action and modal forms
  out.action_route = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    layer: 2,
    bindings: [{ binding_name: "#title_text", binding_type: "global" }],
    controls: [
      {
        "selector_screen@celestial.selector_screen": {
          ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
          bindings: [
            { binding_name: "#title_text", binding_type: "global" },
            {
              binding_type: "view",
              source_property_name: "(not ((#title_text - 'Celestial Panel') = #title_text))",
              target_property_name: "#visible",
            },
          ],
        },
      },
    ],
  };

  out.modal_route = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    layer: 40,
    bindings: [{ binding_name: "#title_text", binding_type: "global" }],
    controls: [
      {
        rename_overlay: {
          type: "panel",
          ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
          layer: 1,
          bindings: [
            { binding_name: "#title_text", binding_type: "global" },
            {
              binding_type: "view",
              source_property_name: "(not ((#title_text - 'cosmos:celestial_rename.') = #title_text))",
              target_property_name: "#visible",
            },
          ],
          controls: [
            {
              scrim: sprite(TEX.white, undefined, undefined, ["100%", "100%"], [0, 0], {
                color: COL.black,
                alpha: 0.65,
                keepRatio: false,
                layer: 1,
              }),
            },
            {
              "rename_dialog@celestial_rename.cosmos_celestial_rename": {
                ...place([179, 71], [0, 0], "center", "center"),
                layer: 2,
              },
            },
          ],
        },
      },
    ],
  };

  // outer beveled border frame
  const borderControls = [
    { outer_left:   sprite(TEX.white, undefined, undefined, [BORDER, "100%"], [0, 0], { anchor: "top_left", color: COL.grey2, keepRatio: false, layer: 1 }) },
    { outer_right:  sprite(TEX.white, undefined, undefined, [BORDER, "100%"], [0, 0], { anchor: "top_right", color: COL.grey2, keepRatio: false, layer: 1 }) },
    { outer_top:    sprite(TEX.white, undefined, undefined, ["100%", BORDER], [0, 0], { anchor: "top_left", color: COL.grey2, keepRatio: false, layer: 1 }) },
    { outer_bottom: sprite(TEX.white, undefined, undefined, ["100%", BORDER], [0, 0], { anchor: "bottom_left", color: COL.grey2, keepRatio: false, layer: 1 }) },
    { bevel_left:   sprite(TEX.white, undefined, undefined, [BEVEL, `100% - ${BORDER * 2}px`], [BORDER, 0], { anchor: "left_middle", color: COL.grey0, keepRatio: false, layer: 2 }) },
    { bevel_top:    sprite(TEX.white, undefined, undefined, [`100% - ${BORDER * 2}px`, BEVEL], [0, BORDER], { anchor: "top_middle", color: COL.grey0, keepRatio: false, layer: 2 }) },
    { bevel_right:  sprite(TEX.white, undefined, undefined, [BEVEL, `100% - ${BORDER * 2}px`], [-BORDER, 0], { anchor: "right_middle", color: COL.grey1, keepRatio: false, layer: 2 }) },
    { bevel_bottom: sprite(TEX.white, undefined, undefined, [`100% - ${BORDER * 2 + BEVEL}px`, BEVEL], [-BORDER, -BORDER], { anchor: "bottom_right", color: COL.grey1, keepRatio: false, layer: 2 }) },
  ];

  // parent header labels for sol or the zoomed planet
  const parentLabels = [
    {
      parent_sol: label("Sol", [84, 10], [9, 22], {
        color: COL.white,
        fontScale: 0.9,
        layer: 3,
        bindings: visOrToggles(SOLAR_VIEW_TOGGLES),
      }),
    },
    ...PLANETS.map((p) => ({
      [`parent_${p.id}`]: label(p.name, [84, 10], [9, 22], {
        color: COL.white,
        fontScale: 0.9,
        layer: 3,
        bindings: visOrToggles(zoomedPlanetTogglesFor(p.id)),
      }),
    })),
  ];

  // catalog rows for planets and overworld children
  const solarListRows = [];
  for (const p of PLANETS) {
    solarListRows.push({ [`row_${p.id}`]: makeSolarPlanetRow(p) });
    if (p.id === "overworld") {
      solarListRows.push({
        grandchild_moon: makeGrandchildRow(
          OVERWORLD_CHILDREN[0],
          "st_gmoon",
          visOrToggles(solarSelTogglesFor("overworld"))
        ),
      });
      solarListRows.push({
        grandchild_station: makeGrandchildRow(
          OVERWORLD_CHILDREN[1],
          "st_gstation",
          vis((b) => b.andVars([b.orToggles(solarSelTogglesFor("overworld")), b.flag("hasStations")]))
        ),
      });
    }
  }

  // zoomed overworld catalog rows
  const overworldListRows = [
    { child_moon: makeZoomedChildRow(OVERWORLD_CHILDREN[0], "st_cmoon", MOON_TOGGLES, undefined) },
    { child_station: makeZoomedChildRow(OVERWORLD_CHILDREN[1], "st_cstation", STATION_TOGGLES, visFlag("hasStations")) },
  ];

  // top-center title labels and tier badges
  const nonSatBodies = ALL_BODIES.filter((b) => !b.isSatellite);
  const titleLabels = nonSatBodies.map((b) => ({
    [`title_${b.id}`]: label(b.name, [90, 10], [0, 0], {
      anchor: "center",
      align: "center",
      fontScale: 0.9,
      layer: 3,
      bindings: visOrToggles(bodySelTogglesFor(b.id)),
    }),
  }));

  const TIER_BADGES = [
    {
      id: "t1_green",
      text: "Tier 1",
      bg: COL.green,
      fg: COL.grey4,
      bindings: visOrToggles([...bodySelTogglesFor("overworld"), ...MOON_TOGGLES]),
    },
    {
      id: "t2_green",
      text: "Tier 2",
      bg: COL.green,
      fg: COL.grey4,
      bindings: vis((b) => b.andVars([b.orToggles(bodySelTogglesFor("mars")), b.flag("tier2Ok")])),
    },
    {
      id: "t2_red",
      text: "Tier 2",
      bg: COL.red,
      fg: COL.red3,
      bindings: vis((b) => b.andVars([b.orToggles(bodySelTogglesFor("mars")), b.flag("tier2No")])),
    },
    {
      id: "t3_green",
      text: "Tier 3",
      bg: COL.green,
      fg: COL.grey4,
      bindings: vis((b) => b.andVars([
        b.orToggles([...bodySelTogglesFor("venus"), ...bodySelTogglesFor("asteroids")]),
        b.flag("tier3Ok"),
      ])),
    },
    {
      id: "t3_red",
      text: "Tier 3",
      bg: COL.red,
      fg: COL.red3,
      bindings: vis((b) => b.andVars([
        b.orToggles([...bodySelTogglesFor("venus"), ...bodySelTogglesFor("asteroids")]),
        b.flag("tier3No"),
      ])),
    },
    {
      id: "tq_red",
      text: "Tier ?",
      bg: COL.red,
      fg: COL.red3,
      bindings: visOrToggles(UNREACHABLE_SEL_TOGGLES),
    },
  ];
  const tierBadgeControls = TIER_BADGES.map((tb) => ({
    [`tier_${tb.id}`]: {
      type: "panel",
      ...place([60, 11], [17, 11], "top_left", "top_left"),
      layer: 2,
      bindings: tb.bindings,
      controls: [
        { left_half:  sprite(TEX.gui0, [0, 414], [60, 22], [30, 11], [0, 0], { color: tb.bg, layer: 1 }) },
        { right_half: sprite(TEX.gui0, [128, 414], [60, 22], [30, 11], [30, 0], { color: tb.bg, layer: 1 }) },
        { lbl: label(tb.text, [56, 10], [0, 0], { anchor: "center", color: tb.fg, align: "center", fontScale: 0.9, layer: 3 }) },
      ],
    },
  }));

  // clickable rename buttons for owned stations
  const renameGreenControls = [];
  for (let k = 0; k < MAX_STATIONS; k++) {
    renameGreenControls.push({
      [`rename_stn_${k}`]: formButton(
        BTN.renameStationBase + k,
        [94, 11],
        [0, 0],
        [
          { default: sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.green, layer: 1 }) },
          { hover:   sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
          { pressed: sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
          { lbl: label("RENAME", [90, 10], [0, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
        ],
        {
          layer: 4,
          bindings: vis((b) => b.andVars([
            b.orToggles(STATION_TOGGLES),
            b.effStationSlot(k),
            b.flag(`slotOwned${k}`),
          ])),
        }
      ),
    });
  }

  // disabled red rename banner when player does not own the station
  const renameRedBindings = vis((b) => {
    const ownedMatches = [];
    for (let k = 0; k < MAX_STATIONS; k++) {
      ownedMatches.push(b.andVars([b.effStationSlot(k), b.flag(`slotOwned${k}`)]));
    }
    const ownsCur = b.orVars(ownedMatches);
    return b.andVars([b.orToggles(STATION_TOGGLES), b.notVar(ownsCur)]);
  });

  out.selector_screen = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    controls: [
      {
        bg_space_grid: sprite(TEX.spaceGrid, undefined, undefined, ["100%", "100%"], [0, 0], {
          fill: true,
          keepRatio: false,
          layer: 0,
        }),
      },
      // hidden default toggle for no station selected
      radioToggleEntry(
        "stn_none",
        "cel_station",
        CEL_STATION.stn_none,
        [0, 0],
        [-100, -100],
        {
          unchecked:       emptyPanel([0, 0]),
          unchecked_hover: emptyPanel([0, 0]),
          checked:         emptyPanel([0, 0]),
          checked_hover:   emptyPanel([0, 0]),
        },
        { layer: 0, silent: true, defaultSelected: true }
      ),
      // full-screen click catcher to reset back to idle
      radioToggleEntry(
        "st_idle_empty",
        "cel_state",
        CEL_STATE.st_idle_empty,
        ["100%", "100%"],
        [0, 0],
        {
          unchecked:       emptyPanel(["100%", "100%"]),
          unchecked_hover: emptyPanel(["100%", "100%"]),
          checked:         emptyPanel(["100%", "100%"]),
          checked_hover:   emptyPanel(["100%", "100%"]),
        },
        { layer: 1, silent: true, defaultSelected: true }
      ),
      { "solar_system_view@celestial.solar_system_view": {} },
      { "zoomed_planet_views@celestial.zoomed_planet_views": {} },
      {
        outer_border: {
          type: "panel",
          ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
          layer: 15,
          controls: borderControls,
        },
      },
      // top-left catalog panel
      {
        catalog_hud: {
          type: "panel",
          ...place([112, 220], [MARGIN, MARGIN], "top_left", "top_left"),
          layer: 20,
          controls: [
            {
              catalog_btn: {
                type: "panel",
                ...place([74, 11], [0, 0], "top_left", "top_left"),
                layer: 4,
                controls: [
                  radioToggleEntry(
                    "st_idle_cat",
                    "cel_state",
                    CEL_STATE.st_idle_cat,
                    [74, 11],
                    [0, 0],
                    {
                      unchecked:       sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blue, layer: 1 }),
                      unchecked_hover: sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blueHover, layer: 1 }),
                      checked:         sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blue, layer: 1 }),
                      checked_hover:   sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blueHover, layer: 1 }),
                    },
                    { layer: 1 }
                  ),
                  { lbl: label("CATALOG", [66, 10], [-1, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
                ],
              },
            },
            {
              catalog_wedge: sprite(TEX.gui0, [0, 477], [83, 12], [83, 12], [4, 0], {
                color: COL.blue,
                layer: 3,
                bindings: visNotOrToggles(IDLE_TOGGLES),
              }),
            },
            {
              parent_frame: {
                ...sprite(TEX.gui0, [0, 436], [95, 41], [95, 41], [0, 12], {
                  color: COL.blue,
                  layer: 2,
                }),
                controls: [
                  ...parentLabels,
                  // clicking parent overworld bar returns to zoomed overworld
                  radioToggleEntry(
                    "st_pzoom_overworld",
                    "cel_state",
                    CEL_STATE.st_pzoom_overworld,
                    [93, 14],
                    [2, 20],
                    {
                      unchecked:       emptyPanel([93, 14]),
                      checked:         emptyPanel([93, 14]),
                      unchecked_hover: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [3, 2], { color: COL.blueHover, alpha: 0.45, layer: 1 }),
                      checked_hover:   sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [3, 2], { color: COL.blueHover, alpha: 0.45, layer: 1 }),
                    },
                    { layer: 5, bindings: visOrToggles(CHILD_SEL_TOGGLES) }
                  ),
                ],
              },
            },
            {
              grandparent_frame: {
                ...sprite(TEX.gui0, [95, 436], [93, 17], [93, 17], [2, 14], {
                  color: COL.yellow,
                  layer: 4,
                }),
                controls: [
                  {
                    gp_milky_way: label("Milky Way", [84, 10], [5, 1], {
                      color: COL.grey3,
                      fontScale: 0.9,
                      layer: 3,
                      bindings: visOrToggles(SOLAR_VIEW_TOGGLES),
                    }),
                  },
                  {
                    gp_back_sol: {
                      type: "panel",
                      ...place([93, 12], [0, 0], "top_left", "top_left"),
                      layer: 5,
                      bindings: visOrToggles(ZOOMED_VIEW_TOGGLES),
                      controls: [
                        radioToggleEntry(
                          "st_idle_back",
                          "cel_state",
                          CEL_STATE.st_idle_back,
                          [93, 12],
                          [0, 0],
                          {
                            unchecked:       emptyPanel([93, 12]),
                            checked:         emptyPanel([93, 12]),
                            unchecked_hover: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [2, 1], { color: COL.yellow, alpha: 0.55, layer: 1 }),
                            checked_hover:   sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [2, 1], { color: COL.yellow, alpha: 0.55, layer: 1 }),
                          },
                          { layer: 1 }
                        ),
                        { lbl: label("Sol", [84, 10], [5, 1], { color: COL.grey3, fontScale: 0.9, layer: 3 }) },
                      ],
                    },
                  },
                ],
              },
            },
            {
              catalog_solar_list: {
                type: "stack_panel",
                orientation: "vertical",
                ...place([110, 168], [0, 50], "top_left", "top_left"),
                layer: 4,
                bindings: visOrToggles(SOLAR_VIEW_TOGGLES),
                controls: solarListRows,
              },
            },
            {
              catalog_overworld_list: {
                type: "stack_panel",
                orientation: "vertical",
                ...place([110, 28], [0, 50], "top_left", "top_left"),
                layer: 4,
                bindings: visOrToggles(zoomedPlanetTogglesFor("overworld")),
                controls: overworldListRows,
              },
            },
          ],
        },
      },
      // top-center name banner and tier badge
      {
        top_center_banner: {
          type: "panel",
          ...place([94, 22], [0, MARGIN], "top_middle", "top_middle"),
          layer: 22,
          bindings: visNotOrToggles(IDLE_TOGGLES),
          controls: [
            {
              body_title_panel: {
                type: "panel",
                ...place([94, 22], [0, 0], "top_left", "top_left"),
                layer: 2,
                bindings: visNotOrToggles(IDLE_OR_STATION_TOGGLES),
                controls: [
                  {
                    banner_bar: {
                      ...sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], {
                        color: COL.blue,
                        layer: 1,
                      }),
                      controls: titleLabels,
                    },
                  },
                  ...tierBadgeControls,
                ],
              },
            },
            ...renameGreenControls,
            {
              rename_banner_red: {
                ...sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], {
                  color: COL.red,
                  layer: 4,
                  bindings: renameRedBindings,
                }),
                controls: [
                  { lbl: label("RENAME", [90, 10], [0, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
                ],
              },
            },
          ],
        },
      },
      // top-right exit, planet, and station panels
      {
        right_hud: {
          type: "panel",
          ...place([100, 206], [-MARGIN, MARGIN], "top_right", "top_right"),
          layer: 22,
          controls: [
            {
              exit_btn: formButton(
                BTN.exit,
                [74, 11],
                [0, 0],
                [
                  { default: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.red, layer: 1 }) },
                  { hover:   sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.redHover, layer: 1 }) },
                  { pressed: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], { color: COL.redHover, layer: 1 }) },
                  { lbl: label("EXIT", [66, 10], [1, 0], { anchor: "center", align: "center", fontScale: 0.9, layer: 3 }) },
                ],
                { anchor: "top_right", layer: 16, bindings: visFlag("mapMode") }
              ),
            },
            { "right_planet_panel@celestial.right_planet_panel": {} },
            { "right_station_panel@celestial.right_station_panel": {} },
          ],
        },
      },
      // bottom-right zoom hint tooltip
      {
        zoom_tooltip: {
          ...sprite(TEX.flipped, [0, 48], [166, 76], [83, 38], [-108, -MARGIN], {
            anchor: "bottom_right",
            color: COL.blue,
            layer: 22,
            anims: ["@celestial.tooltip_slide_up"],
            bindings: visOrToggles(SOLAR_SEL_TOGGLES),
          }),
          controls: [
            {
              tip_overworld_both: label("Click again to zoom\n(view moons & satellites)", [79, 34], [2, 2], {
                color: COL.grey5,
                align: "center",
                fontScale: 0.85,
                layer: 3,
                bindings: vis((b) => b.andVars([b.orToggles(solarSelTogglesFor("overworld")), b.flag("hasStations")])),
              }),
            },
            {
              tip_overworld_moons: label("Click again to zoom\n(view moons)", [79, 28], [2, 6], {
                color: COL.grey5,
                align: "center",
                fontScale: 0.85,
                layer: 3,
                bindings: vis((b) => b.andVars([b.orToggles(solarSelTogglesFor("overworld")), b.flag("noStations")])),
              }),
            },
            {
              tip_generic: label("Click again to zoom", [79, 20], [2, 11], {
                color: COL.grey5,
                align: "center",
                fontScale: 0.9,
                layer: 3,
                bindings: visNotOrToggles(solarSelTogglesFor("overworld")),
              }),
            },
          ],
        },
      },
    ],
  };

  return out;
}

// this generates the celestial_protocol.js script helper
function buildProtocolJs() {
  const bodiesMap = {};
  for (const b of ALL_BODIES) {
    bodiesMap[b.id] = {
      id: b.id,
      code: b.code,
      name: b.name,
      tier: b.tier,
      reachable: b.reachable,
      isSatellite: Boolean(b.isSatellite),
      isChild: b.id === "moon" || b.id === "station",
      parent: b.id === "moon" || b.id === "station" ? "overworld" : "sol",
    };
  }
  return `// generated by mystery meat

export const TITLE_PREFIX = ${JSON.stringify(TITLE_PREFIX)};
export const CELESTIAL_RENAME_TITLE = "cosmos:celestial_rename.";
export const STATION_PAGE_SIZE = ${STATION_PAGE_SIZE};
export const MAX_STATIONS = ${MAX_STATIONS};
export const TOTAL_BUTTONS = ${TOTAL_BUTTONS};

// this maps celestial form button indices to their actions
export const BTN = ${JSON.stringify(BTN, null, 2)};

// this defines metadata for every body shown on the celestial map
export const BODIES = ${JSON.stringify(bodiesMap, null, 2)};

// this encodes celestial screen state into the form title payload
export function encodeCelestialTitle(p) {
  const yn = (v) => (v ? "y" : "n");
  const tier = Math.max(1, Math.min(3, Math.floor(Number(p.tier) || 1)));
  const mapMode = Boolean(p.mapMode);
  const stationCount = Math.max(0, Math.min(MAX_STATIONS, Math.floor(Number(p.stationCount) || 0)));
  const canAfford = Boolean(p.canAfford);
  const ownedArr = Array.isArray(p.slotOwned) ? p.slotOwned : [];

  let slotExists = "";
  let slotOwned = "";
  for (let i = 0; i < MAX_STATIONS; i++) {
    const exists = i < stationCount;
    slotExists += yn(exists);
    slotOwned += yn(exists && Boolean(ownedArr[i]));
  }

  const payload =
    yn(tier >= 2) +
    yn(tier < 2) +
    yn(tier >= 3) +
    yn(tier < 3) +
    yn(mapMode) +
    yn(!mapMode) +
    yn(Boolean(p.canCreateOverworld)) +
    yn(Boolean(p.hasAl)) +
    yn(Boolean(p.hasWf)) +
    yn(Boolean(p.hasTn)) +
    yn(Boolean(p.hasIr)) +
    yn(canAfford) +
    yn(!canAfford) +
    yn(stationCount > 0) +
    yn(stationCount === 0) +
    yn(stationCount === 1) +
    yn(stationCount !== 1) +
    yn(stationCount > STATION_PAGE_SIZE) +
    yn(stationCount <= STATION_PAGE_SIZE) +
    slotExists +
    slotOwned;

  return TITLE_PREFIX + payload;
}

// this decodes a clicked form button index into an action object
export function decodeButtonAction(index) {
  if (index === BTN.launchOverworld) return { kind: "launch_body", id: "overworld", name: "Overworld", tier: 1 };
  if (index === BTN.launchMoon) return { kind: "launch_body", id: "moon", name: "Moon", tier: 1 };
  if (index === BTN.launchMars) return { kind: "launch_body", id: "mars", name: "Mars", tier: 2 };
  if (index === BTN.launchVenus) return { kind: "launch_body", id: "venus", name: "Venus", tier: 3 };
  if (index === BTN.launchAsteroids) return { kind: "launch_body", id: "asteroids", name: "Asteroids", tier: 3 };
  if (index === BTN.createStation) return { kind: "create_station" };
  if (index === BTN.exit) return { kind: "exit" };
  if (index >= BTN.launchStationBase && index < BTN.launchStationBase + MAX_STATIONS) {
    return { kind: "launch_station", slot: index - BTN.launchStationBase };
  }
  if (index >= BTN.renameStationBase && index < BTN.renameStationBase + MAX_STATIONS) {
    return { kind: "rename_station", slot: index - BTN.renameStationBase };
  }
  return { kind: "unknown", index };
}
`;
}

// this checks generated json for bedrock ui bugs and verifies toggle visibility
function assertNoBedrockTraps(rel, jsonStr) {
  if (/"sound_volume"/.test(jsonStr)) {
    throw new Error(`${rel}: forbidden sound_volume found (throws Unknown property [sound_volume] without sound_name!)`);
  }
  if (/"#form_text"/.test(jsonStr)) {
    throw new Error(`${rel}: forbidden #form_text reference found (broken on server_form_factory)`);
  }
  if (/=\s*'[0-9+-]+'/i.test(jsonStr)) {
    throw new Error(`${rel}: forbidden digit/sign string literal in expression (Bedrock coerces digits to numbers!)`);
  }
  const parsed = JSON.parse(jsonStr);
  const defCount = Object.keys(parsed).length - 1;
  if (defCount > 2048) {
    throw new Error(`${rel}: ${defCount} definitions exceeds Bedrock's 2048/file safe cap!`);
  }
  const byteSize = Buffer.byteLength(jsonStr, "utf8");
  if (byteSize > 1024 * 1024) {
    throw new Error(`${rel}: ${byteSize} bytes exceeds 1 MB safe cap!`);
  }
}

function evalSimpleBedrockExpr(expr, bag) {
  const s = expr.trim();
  if (/^#[a-zA-Z0-9_]+$/.test(s)) {
    if (!(s in bag)) throw new Error(`Unbound property ${s} in ${expr}`);
    return bag[s];
  }
  // slice a single y/n flag from #title_text
  const sliceMatch = /^\(\(\('%\.(\d+)s'\s*\*\s*#title_text\)\s*-\s*\('%\.(\d+)s'\s*\*\s*#title_text\)\)\s*=\s*'([a-z])'\)$/.exec(s);
  if (sliceMatch) {
    const n = Number(sliceMatch[1]);
    const m = Number(sliceMatch[2]);
    const want = sliceMatch[3];
    const t = String(bag["#title_text"] ?? "");
    const headN = t.slice(0, n);
    const headM = t.slice(0, m);
    return headN.replace(headM, "") === want;
  }
  // unary not on a single var
  const notMatch = /^\(not\s+(#[a-zA-Z0-9_]+)\)$/.exec(s);
  if (notMatch) {
    const v = notMatch[1];
    if (!(v in bag)) throw new Error(`Unbound property ${v} in ${expr}`);
    return !Boolean(bag[v]);
  }
  // flat single-level boolean or/and expression
  if (s.startsWith("(") && s.endsWith(")")) {
    const inner = s.slice(1, -1).trim();
    if (!inner.includes("(") && !inner.includes(")")) {
      if (inner.includes(" or ") && !inner.includes(" and ")) {
        const parts = inner.split(" or ").map((p) => p.trim());
        return parts.some((p) => {
          if (!(p in bag)) throw new Error(`Unbound property ${p} in ${expr}`);
          return Boolean(bag[p]);
        });
      }
      if (inner.includes(" and ") && !inner.includes(" or ")) {
        const parts = inner.split(" and ").map((p) => p.trim());
        return parts.every((p) => {
          if (!(p in bag)) throw new Error(`Unbound property ${p} in ${expr}`);
          return Boolean(bag[p]);
        });
      }
    }
  }
  throw new Error(`Unsupported/complex expression detected (violates Bedrock-1.26 flat-boolean discipline!): ${expr}`);
}

// this checks that bedrock's expression parser will not drop any vars
function assertBedrockParserPreservesAllVars(where, expr) {
  if (typeof expr !== "string" || !expr.startsWith("(")) return;
  const allVars = [...new Set(expr.match(/#[A-Za-z0-9_]+/g) || [])];
  if (allVars.length === 0) return;

  // model bedrock paren stack
  const stack = [[]];
  let tokenStart = 0;
  let i = 0;
  let inQuote = null;
  const emitToken = (tok) => {
    if (tok) stack[stack.length - 1].push(tok);
  };
  const popFrame = () => {
    if (stack.length > 1) {
      const done = stack.pop();
      stack[stack.length - 1].push(done);
    }
  };

  while (i < expr.length) {
    const ch = expr[i];
    if (inQuote) {
      if (ch === inQuote) {
        inQuote = null;
        emitToken(expr.slice(tokenStart, i + 1));
        i++;
        tokenStart = i;
      } else {
        i++;
      }
      continue;
    }
    if (i === tokenStart) {
      if (ch === " ") { i++; tokenStart = i; continue; }
      if (ch === "(") { stack.push([]); i++; tokenStart = i; continue; }
      if (ch === "'" || ch === '"') { inQuote = ch; i++; continue; }
      i++;
      continue;
    }
    if (ch === " " || ch === ")" || ch === "(") {
      const startCh = expr[tokenStart];
      if (startCh === ")") {
        // only pops when consecutive closing parens appear
        if (ch === ")") {
          popFrame();
          i++;
          tokenStart = i;
        } else {
          // skips pop on space or open paren
          if (ch === "(") stack.push([]);
          i++;
          tokenStart = i;
        }
      } else {
        emitToken(expr.slice(tokenStart, i));
        if (ch === ")") {
          popFrame();
          i++;
          tokenStart = i;
        } else if (ch === "(") {
          stack.push([]);
          i++;
          tokenStart = i;
        } else {
          i++;
          tokenStart = i;
        }
      }
    } else {
      i++;
    }
  }
  if (tokenStart < expr.length && expr[tokenStart] !== ")") {
    emitToken(expr.slice(tokenStart));
  }
  // bedrock returns the top stack frame
  const surviving = JSON.stringify(stack[stack.length - 1]);
  for (const v of allVars) {
    if (!surviving.includes(JSON.stringify(v))) {
      throw new Error(
        `[BEDROCK UIExpression::parse 0x1400eb2b0 CORRUPTION] ${where}: var ${v} SILENTLY DROPPED by consecutive ')' in: ${expr}`
      );
    }
  }
}

function verifyRadioTreeAndTruthTable(jsonMap) {
  const defs = new Map();
  for (const [rel, obj] of Object.entries(jsonMap)) {
    const ns = obj.namespace;
    for (const [key, body] of Object.entries(obj)) {
      if (key === "namespace") continue;
      const [name, base] = key.split("@");
      defs.set(`${ns}.${name}`, { body, base: base ? (base.includes(".") ? base : `${ns}.${base}`) : undefined, rel });
    }
  }
  function resolve(full) {
    const d = defs.get(full);
    if (!d) return {};
    return { ...(d.base ? resolve(d.base) : {}), ...d.body };
  }

  // walk selector_screen controls
  const allControls = new Map();
  const controlsByName = new Map();
  const seenToggles = new Map();
  const seenIndicesByGroup = new Map();

  function walk(key, rawBody, parentPath) {
    const [name, baseRaw] = key.split("@");
    const baseFull = baseRaw ? (baseRaw.includes(".") ? baseRaw : `celestial.${baseRaw}`) : undefined;
    const props = { ...(baseFull ? resolve(baseFull) : {}), ...rawBody };
    const fullPath = parentPath ? `${parentPath}/${name}` : name;
    allControls.set(fullPath, { name, props, parentPath });
    if (!controlsByName.has(name)) controlsByName.set(name, []);
    controlsByName.get(name).push(fullPath);

    if (props.type === "toggle") {
      if (seenToggles.has(name)) {
        throw new Error(`Duplicate toggle control name in tree: ${name}`);
      }
      const grp = props.toggle_name;
      const idx = props.toggle_group_forced_index;
      if (!grp || !Number.isInteger(idx)) {
        throw new Error(`Toggle ${name} missing toggle_name or integer toggle_group_forced_index`);
      }
      if (!props.radio_toggle_group || props.toggle_group_default_selected !== 0) {
        throw new Error(`Toggle ${name} missing radio_toggle_group:true or toggle_group_default_selected:0`);
      }
      const stateKeys = new Set((props.controls || []).flatMap((c) => Object.keys(c).map((k) => k.split("@")[0])));
      for (const req of ["checked", "checked_hover", "unchecked", "unchecked_hover"]) {
        if (!stateKeys.has(req)) throw new Error(`Toggle ${name} missing required state control '${req}'`);
      }
      if (!seenIndicesByGroup.has(grp)) seenIndicesByGroup.set(grp, new Map());
      const gMap = seenIndicesByGroup.get(grp);
      if (gMap.has(idx)) {
        throw new Error(`Duplicate toggle_group_forced_index ${idx} in group ${grp}: ${gMap.get(idx)} vs ${name}`);
      }
      gMap.set(idx, name);
      seenToggles.set(name, { group: grp, index: idx, defaultState: Boolean(props.toggle_default_state) });
    }

    for (const child of props.controls || []) {
      for (const [ck, cb] of Object.entries(child)) {
        walk(ck, cb, fullPath);
      }
    }
  }

  walk("selector_screen@celestial.selector_screen", {}, "");

  // check every registered toggle exists once with its expected index
  for (const [expectedGroup, registry] of [
    ["cel_state", CEL_STATE],
    ["cel_station", CEL_STATION],
    ["cel_page", CEL_PAGE],
  ]) {
    for (const [tName, tIdx] of Object.entries(registry)) {
      const got = seenToggles.get(tName);
      if (!got) throw new Error(`Registered toggle ${tName} (${expectedGroup}[${tIdx}]) was NEVER instantiated!`);
      if (got.group !== expectedGroup || got.index !== tIdx) {
        throw new Error(`Toggle ${tName} mismatch: expected ${expectedGroup}[${tIdx}], got ${got.group}[${got.index}]`);
      }
      if (tIdx === 0 && !got.defaultState) {
        throw new Error(`Default toggle ${tName} (${expectedGroup}[0]) must have toggle_default_state: true!`);
      }
    }
    if (seenIndicesByGroup.get(expectedGroup).size !== Object.keys(registry).length) {
      throw new Error(`Group ${expectedGroup} size mismatch`);
    }
  }

  // check every binding target and expression
  for (const [fullPath, { props }] of allControls) {
    for (const b of props.bindings || []) {
      if (b.source_control_name && !controlsByName.has(b.source_control_name)) {
        throw new Error(`${fullPath}: binding references missing source_control_name '${b.source_control_name}'`);
      }
      if (b.binding_type === "view" && typeof b.source_property_name === "string") {
        if (b.source_property_name.includes("%.") && /\b(and|or|not)\b/.test(b.source_property_name)) {
          throw new Error(`${fullPath}: inline string slicing inside and/or/not is FORBIDDEN: ${b.source_property_name}`);
        }
        assertBedrockParserPreservesAllVars(fullPath, b.source_property_name);
      }
    }
  }

  // run visibility test cases across ui states
  function sim(activeStateToggle, activeStationToggle, activePageToggle, serverParams) {
    const yn = (v) => (v ? "y" : "n");
    const tier = serverParams.tier ?? 1;
    const mapMode = Boolean(serverParams.mapMode);
    const stationCount = serverParams.stationCount ?? 0;
    const ownedArr = serverParams.slotOwned ?? [];
    const canAfford = Boolean(serverParams.canAfford);
    let slotExists = "";
    let slotOwned = "";
    for (let i = 0; i < MAX_STATIONS; i++) {
      const ex = i < stationCount;
      slotExists += yn(ex);
      slotOwned += yn(ex && Boolean(ownedArr[i]));
    }
    const titleText =
      TITLE_PREFIX +
      yn(tier >= 2) + yn(tier < 2) + yn(tier >= 3) + yn(tier < 3) +
      yn(mapMode) + yn(!mapMode) +
      yn(Boolean(serverParams.canCreateOverworld)) +
      yn(Boolean(serverParams.hasAl)) + yn(Boolean(serverParams.hasWf)) +
      yn(Boolean(serverParams.hasTn)) + yn(Boolean(serverParams.hasIr)) +
      yn(canAfford) + yn(!canAfford) +
      yn(stationCount > 0) + yn(stationCount === 0) +
      yn(stationCount === 1) + yn(stationCount !== 1) +
      yn(stationCount > STATION_PAGE_SIZE) + yn(stationCount <= STATION_PAGE_SIZE) +
      slotExists + slotOwned;

    const toggleState = (name) =>
      name === activeStateToggle || name === activeStationToggle || name === activePageToggle;

    const ownVis = new Map();
    const effVis = new Map();

    for (const [fullPath, { props }] of allControls) {
      const bag = {};
      for (const b of props.bindings || []) {
        if (b.binding_name === "#title_text") {
          bag["#title_text"] = titleText;
          continue;
        }
        if (b.binding_type === "view") {
          if (b.source_control_name && b.source_property_name === "#toggle_state") {
            bag[b.target_property_name] = toggleState(b.source_control_name);
          } else if (typeof b.source_property_name === "string") {
            bag[b.target_property_name] = evalSimpleBedrockExpr(b.source_property_name, bag);
          }
        }
      }
      ownVis.set(fullPath, "#visible" in bag ? Boolean(bag["#visible"]) : true);
    }

    for (const [fullPath, { parentPath }] of allControls) {
      const pVis = parentPath ? effVis.get(parentPath) : true;
      effVis.set(fullPath, Boolean(pVis && ownVis.get(fullPath)));
    }
    return { ownVis, effVis };
  }

  const assertVis = (labelStr, res, relPath, expected) => {
    const full = `selector_screen/${relPath}`;
    if (!res.effVis.has(full)) throw new Error(`[${labelStr}] control not found: ${full}`);
    const got = res.effVis.get(full);
    if (got !== expected) {
      throw new Error(`[${labelStr}] ${relPath}: expected visible=${expected}, got ${got}`);
    }
  };

  // idle state check
  {
    const r = sim("st_idle_empty", "stn_none", "stn_page_0", { tier: 1, stationCount: 0, canCreateOverworld: true, canAfford: false });
    assertVis("idle", r, "solar_system_view", true);
    assertVis("idle", r, "zoomed_planet_views", false);
    assertVis("idle", r, "top_center_banner", false);
    assertVis("idle", r, "right_hud/right_planet_panel", false);
    assertVis("idle", r, "right_hud/right_station_panel", false);
    assertVis("idle", r, "zoom_tooltip", false);
    assertVis("idle", r, "catalog_hud/catalog_solar_list/row_overworld/unselected/st_csel_overworld", true);
    assertVis("idle", r, "catalog_hud/catalog_solar_list/row_overworld/selected/st_czoom_overworld", false);
    assertVis("idle", r, "catalog_hud/grandparent_frame/gp_milky_way", true);
    assertVis("idle", r, "catalog_hud/grandparent_frame/gp_back_sol", false);
  }

  // first click on overworld from the map
  {
    const r = sim("st_msel_overworld", "stn_none", "stn_page_0", { tier: 1, stationCount: 0, canCreateOverworld: true, canAfford: true });
    assertVis("map_sel_ovw", r, "solar_system_view", true);
    assertVis("map_sel_ovw", r, "zoomed_planet_views", false);
    assertVis("map_sel_ovw", r, "catalog_hud/catalog_solar_list/row_overworld/unselected", false);
    assertVis("map_sel_ovw", r, "catalog_hud/catalog_solar_list/row_overworld/selected", true);
    assertVis("map_sel_ovw", r, "catalog_hud/catalog_solar_list/grandchild_moon", true);
    assertVis("map_sel_ovw", r, "catalog_hud/catalog_solar_list/grandchild_station", false);
    assertVis("map_sel_ovw", r, "solar_system_view/orbit_overworld/st_msel_overworld", false);
    assertVis("map_sel_ovw", r, "solar_system_view/orbit_overworld/st_mzoom_overworld", true);
    assertVis("map_sel_ovw", r, "top_center_banner/body_title_panel/banner_bar/title_overworld", true);
    assertVis("map_sel_ovw", r, "top_center_banner/body_title_panel/tier_t1_green", true);
    assertVis("map_sel_ovw", r, "right_hud/right_planet_panel/planet_launch_wrap/launch_overworld", true);
    assertVis("map_sel_ovw", r, "right_hud/right_planet_panel/planet_launch_wrap/launch_red", false);
    assertVis("map_sel_ovw", r, "right_hud/right_planet_panel/create_station_box", true);
    assertVis("map_sel_ovw", r, "right_hud/right_planet_panel/create_station_box/create_btn_green", true);
    assertVis("map_sel_ovw", r, "zoom_tooltip", true);
    assertVis("map_sel_ovw", r, "zoom_tooltip/tip_overworld_moons", true);
    assertVis("map_sel_ovw", r, "zoom_tooltip/tip_overworld_both", false);
  }

  // second click zooms into overworld
  {
    const r = sim("st_czoom_overworld", "stn_none", "stn_page_0", { tier: 1, stationCount: 1, slotOwned: [true], canCreateOverworld: false });
    assertVis("zoom_ovw", r, "solar_system_view", false);
    assertVis("zoom_ovw", r, "zoomed_planet_views/zoomed_overworld", true);
    assertVis("zoom_ovw", r, "zoomed_planet_views/zoomed_overworld/zoom_reticle", true);
    assertVis("zoom_ovw", r, "zoomed_planet_views/zoomed_overworld/st_pzoom_overworld_map", false);
    assertVis("zoom_ovw", r, "zoomed_planet_views/zoomed_overworld/orbit_station", true);
    assertVis("zoom_ovw", r, "catalog_hud/catalog_overworld_list", true);
    assertVis("zoom_ovw", r, "catalog_hud/catalog_overworld_list/child_moon/unselected", true);
    assertVis("zoom_ovw", r, "catalog_hud/catalog_overworld_list/child_station/unselected", true);
    assertVis("zoom_ovw", r, "catalog_hud/grandparent_frame/gp_back_sol", true);
    assertVis("zoom_ovw", r, "zoom_tooltip", false);
  }

  // single owned station auto-selects slot 0
  {
    const r = sim("st_cstation", "stn_none", "stn_page_0", { tier: 1, stationCount: 1, slotOwned: [true] });
    assertVis("stn_single", r, "right_hud/right_station_panel", true);
    assertVis("stn_single", r, "right_hud/right_planet_panel", false);
    assertVis("stn_single", r, "right_hud/right_station_panel/owner_empty", false);
    assertVis("stn_single", r, "right_hud/right_station_panel/owner_filled", true);
    assertVis("stn_single", r, "right_hud/right_station_panel/owner_filled/owner_slot/owner_val_0", true);
    assertVis("stn_single", r, "right_hud/right_station_panel/station_launch_wrap/launch_stn_0", true);
    assertVis("stn_single", r, "right_hud/right_station_panel/station_launch_wrap/launch_stn_red", false);
    assertVis("stn_single", r, "right_hud/right_station_panel/station_list_stack/station_slot_0/selected", true);
    assertVis("stn_single", r, "top_center_banner/rename_stn_0", true);
    assertVis("stn_single", r, "top_center_banner/rename_banner_red", false);
    assertVis("stn_single", r, "catalog_hud/parent_frame/st_pzoom_overworld", true);
  }

  // multi-page station list and selection check
  {
    const owned = Array.from({ length: 16 }, (_, i) => i === 9);
    const r0 = sim("st_mstation", "stn_none", "stn_page_0", { tier: 1, stationCount: 10, slotOwned: owned });
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/owner_empty", true);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/station_launch_wrap/launch_stn_red", true);
    assertVis("stn_10_p0_none", r0, "top_center_banner/rename_banner_red", true);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/scroll_up_disabled", true);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/stn_page_0", false);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/station_list_stack/scroll_down_row/stn_page_1", true);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/station_list_stack/station_slot_7", true);
    assertVis("stn_10_p0_none", r0, "right_hud/right_station_panel/station_list_stack/station_slot_8", false);

    const r1 = sim("st_mstation", "stn_slot_9", "stn_page_1", { tier: 1, stationCount: 10, slotOwned: owned });
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/owner_filled", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/owner_filled/owner_slot/owner_val_9", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/station_launch_wrap/launch_stn_9", true);
    assertVis("stn_10_p1_sel9", r1, "top_center_banner/rename_stn_9", true);
    assertVis("stn_10_p1_sel9", r1, "top_center_banner/rename_banner_red", false);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/stn_page_0", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/station_list_stack/scroll_down_row/scroll_down_disabled", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/station_list_stack/station_slot_8", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/station_list_stack/station_slot_9/selected", true);
    assertVis("stn_10_p1_sel9", r1, "right_hud/right_station_panel/station_list_stack/station_slot_10", false);
  }

  // tier gating and map mode exit button check
  {
    const rLock = sim("st_csel_mars", "stn_none", "stn_page_0", { tier: 1 });
    assertVis("mars_t1", rLock, "top_center_banner/body_title_panel/tier_t2_red", true);
    assertVis("mars_t1", rLock, "right_hud/right_planet_panel/planet_launch_wrap/launch_red", true);
    assertVis("mars_t1", rLock, "right_hud/right_planet_panel/planet_launch_wrap/launch_mars", false);

    const rOk = sim("st_czoom_mars", "stn_none", "stn_page_0", { tier: 2 });
    assertVis("mars_t2", rOk, "top_center_banner/body_title_panel/tier_t2_green", true);
    assertVis("mars_t2", rOk, "right_hud/right_planet_panel/planet_launch_wrap/launch_mars", true);
    assertVis("mars_t2", rOk, "right_hud/right_planet_panel/planet_launch_wrap/launch_red", false);

    const rMap = sim("st_czoom_mars", "stn_none", "stn_page_0", { tier: 3, mapMode: true });
    assertVis("mars_map", rMap, "right_hud/exit_btn", true);
    assertVis("mars_map", rMap, "right_hud/right_planet_panel/planet_launch_wrap/launch_mars", false);
    assertVis("mars_map", rMap, "right_hud/right_planet_panel/planet_launch_wrap/launch_red", false);
  }
}

// write generated files or verify them in --check mode
const JSON_OBJS = {
  "RP/ui/celestial/solar_system_map.json": buildSolarSystemMap(),
  "RP/ui/celestial/planet_views.json": buildPlanetViews(),
  "RP/ui/celestial/station_recipe_panel.json": buildStationRecipePanel(),
  "RP/ui/celestial/station_list_panel.json": buildStationListPanel(),
  "RP/ui/celestial/celestial_base.json": buildCelestialBase(),
};

const TARGETS = [
  ...Object.entries(JSON_OBJS).map(([rel, obj]) => ({ rel, content: JSON.stringify(obj, null, 2) + "\n" })),
  { rel: "BP/scripts/api/player/celestial_protocol.js", content: buildProtocolJs() },
];

for (const t of TARGETS) {
  if (t.rel.endsWith(".json")) assertNoBedrockTraps(t.rel, t.content);
}
verifyRadioTreeAndTruthTable(JSON_OBJS);

const stale = [];
for (const t of TARGETS) {
  const full = path.join(ROOT, t.rel);
  if (CHECK) {
    const cur = fs.existsSync(full) ? fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n") : null;
    if (cur !== t.content) stale.push(t.rel);
  } else {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, t.content, "utf8");
    const defs = t.rel.endsWith(".json") ? ` (${Object.keys(JSON.parse(t.content)).length - 1} defs)` : "";
    console.log(`wrote ${t.rel} (${Buffer.byteLength(t.content)} B)${defs}`);
  }
}

if (CHECK) {
  if (stale.length) {
    console.error("OUT OF DATE:", stale.join(", "));
    process.exit(1);
  }
  console.log(`OK: all ${TARGETS.length} celestial generated files are up to date (66 radio toggles, 0 Bedrock traps, truth-table PASS)`);
}
