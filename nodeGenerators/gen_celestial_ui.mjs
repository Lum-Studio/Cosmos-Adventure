#!/usr/bin/env node
/**
 * Deterministic build-time generator for the 1:1 Galacticraft Legacy 1.12.2 Celestial Selector GUI.
 *
 * Single source of truth for:
 *   - RP/ui/celestial/celestial_base.json
 *   - RP/ui/celestial/solar_system_map.json  (1 shared 256-step orbit chain -> ~275 defs total)
 *   - RP/ui/celestial/planet_views.json
 *   - RP/ui/celestial/station_recipe_panel.json
 *   - RP/ui/celestial/station_list_panel.json
 *   - BP/scripts/api/player/celestial_protocol.js (shared payload + button index encoder/decoder)
 *
 * All pixel coordinates, UV rects, colors, orbit constants, and hierarchy rules come directly from:
 *   java_mod/Galacticraft-Legacy-master-1.12/.../GuiCelestialSelection.java
 *   RP/textures/ui/cosmos/celestial_selector/{celestialselection,celestialselection1,solar_system_orbits,moon_orbit,station_orbit}.png
 *
 * Usage:
 *   node nodeGenerators/gen_celestial_ui.mjs
 *   node nodeGenerators/gen_celestial_ui.mjs --check
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CHECK = process.argv.includes("--check");

// ---------------------------------------------------------------------------
// Texture paths
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Exact Java GuiCelestialSelection.java palette
// ---------------------------------------------------------------------------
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
  rowText: [0.878, 0.878, 0.878], // Java 14737632 (#E0E0E0)
  grey0: [0.157, 0.157, 0.157],   // #282828 top/left inner border bevel
  grey1: [0.314, 0.314, 0.314],   // #505050 bottom/right inner border bevel
  grey2: [0.392, 0.392, 0.392],   // #646464 outer border frame
  grey3: [0.471, 0.471, 0.471],   // #787878 grandparent text
  grey4: [0.549, 0.549, 0.549],   // #8C8C8C reachable tier badge text
  grey5: [0.588, 0.588, 0.588],   // #969696 zoom tooltip text
  red3: [1.0, 0.392, 0.392],      // #FF6464 locked tier badge text
  arrowDisabled: [0.65, 0.65, 0.65],
  black: [0.0, 0.0, 0.0],
};

// Border metrics matching Java BORDER_SIZE = width/65 (~7), BORDER_EDGE_SIZE = BORDER_SIZE/4 (~2)
const BORDER = 7;
const BEVEL = 2;
const MARGIN = BORDER + BEVEL; // LHS = TOP = 9

// ---------------------------------------------------------------------------
// Exact Java Celestial Bodies & measured orbit geometry
// ---------------------------------------------------------------------------
// Radii measured from solar_system_orbits.png (4010x2020 -> 401x202 UI),
// moon_orbit.png (3230x1630 -> 323x163 UI), station_orbit.png (1960x990 -> 196x99 UI).
const PLANETS = [
  { id: "mercury",   code: "1", name: "Mercury",   tier: 0, reachable: false, tierLabel: "Tier ?", rx: 55.05,  ry: 27.73, phase: 1.45,        period: 14,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/mercury" },
  { id: "venus",     code: "2", name: "Venus",     tier: 3, reachable: true,  tierLabel: "Tier 3", rx: 77.55,  ry: 39.07, phase: 2.0,         period: 22,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/venus" },
  { id: "overworld", code: "3", name: "Overworld", tier: 1, reachable: true,  tierLabel: "Tier 1", rx: 96.95,  ry: 48.84, phase: 0.0,         period: 32,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/earth" },
  { id: "mars",      code: "4", name: "Mars",      tier: 2, reachable: true,  tierLabel: "Tier 2", rx: 116.65, ry: 58.76, phase: 0.1667,      period: 46,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/mars" },
  { id: "asteroids", code: "5", name: "Asteroids", tier: 3, reachable: true,  tierLabel: "Tier 3", rx: 129.05, ry: 65.01, phase: 0.7,         period: 64,  iconSize: [10, 10],selSize: [15, 15], zoomSize: [42, 42], hitSize: [20, 20], tex: TEX.spinAsteroid, flipBook: true },
  { id: "jupiter",   code: "6", name: "Jupiter",   tier: 0, reachable: false, tierLabel: "Tier ?", rx: 140.95, ry: 71.00, phase: Math.PI,     period: 86,  iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/jupiter" },
  { id: "saturn",    code: "7", name: "Saturn",    tier: 0, reachable: false, tierLabel: "Tier ?", rx: 160.65, ry: 80.93, phase: 5.45,        period: 112, iconSize: [20, 8], selSize: [30, 12], zoomSize: [80, 32], hitSize: [28, 18], tex: "textures/ui/cosmos/celestial_selector/saturn" },
  { id: "uranus",    code: "8", name: "Uranus",    tier: 0, reachable: false, tierLabel: "Tier ?", rx: 181.25, ry: 91.30, phase: 1.38,        period: 142, iconSize: [8, 20], selSize: [12, 30], zoomSize: [32, 80], hitSize: [18, 28], tex: "textures/ui/cosmos/celestial_selector/uranus" },
  { id: "neptune",   code: "9", name: "Neptune",   tier: 0, reachable: false, tierLabel: "Tier ?", rx: 198.95, ry: 100.22,phase: 1.0,         period: 176, iconSize: [8, 8],  selSize: [12, 12], zoomSize: [32, 32], hitSize: [18, 18], tex: "textures/ui/cosmos/celestial_selector/neptune" },
];

const OVERWORLD_CHILDREN = [
  { id: "moon",    code: "a", name: "Moon",          tier: 1, reachable: true, tierLabel: "Tier 1", rx: 153.45, ry: 77.65, phase: 0.4, period: 24, iconSize: [10, 10], selSize: [14, 14], hitSize: [20, 20], tex: "textures/ui/cosmos/celestial_selector/moon" },
  { id: "station", code: "b", name: "Space Station", tier: 1, reachable: true, tierLabel: "Tier 1", rx: 93.65,  ry: 47.35, phase: 2.2, period: 16, iconSize: [12, 12], selSize: [16, 16], hitSize: [22, 22], tex: "textures/ui/cosmos/celestial_selector/space_station", isSatellite: true },
];

const ALL_BODIES = [...PLANETS, ...OVERWORLD_CHILDREN];

// ---------------------------------------------------------------------------
// Fixed-width ASCII payload schema in #form_text (ActionFormData.body)
// Sentinel prefix "CS:" guarantees head(k) never matches twice inside head(k+1).
// ---------------------------------------------------------------------------
const PAYLOAD_PREFIX = "CS:";
const FIELD_NAMES = [
  "tier",             // 3: '1' | '2' | '3'
  "sel",              // 4: '0'=none, '1'..'9'=planets, 'a'=moon, 'b'=station
  "state",            // 5: '0'=UNSELECTED, '1'=SELECTED, '2'=ZOOMED
  "zoom",             // 6: '0'=sol, '1'..'9'=zoomed planet
  "mapMode",          // 7: '0'=launch mode, '1'=view-only map mode (EXIT)
  "canLaunch",        // 8: '0' | '1'
  "canCreate",        // 9: '0' | '1'
  "hasAl",            // 10: '0' | '1'
  "hasWf",            // 11: '0' | '1'
  "hasTn",            // 12: '0' | '1'
  "hasIr",            // 13: '0' | '1'
  "canAfford",        // 14: '0' | '1'
  "hasStations",      // 15: '0' | '1'
  "stationSel",       // 16: '0' | '1'
  "ownsStation",      // 17: '0' | '1'
  "canScrollUp",      // 18: '0' | '1'
  "canScrollDown",    // 19: '0' | '1'
  "stationPageCount", // 20: '0'..'8'
  "stationSelSlot",   // 21: '-' or '0'..'7'
];
const FIELD_OFFSET = Object.fromEntries(FIELD_NAMES.map((n, i) => [n, PAYLOAD_PREFIX.length + i]));
const OWNER_OFFSET = PAYLOAD_PREFIX.length + FIELD_NAMES.length; // 22
const STATION_PAGE_SIZE = 8;

// ---------------------------------------------------------------------------
// Fixed ActionFormData button indices (unique per interactive control)
// ---------------------------------------------------------------------------
const BTN = {
  catalogUnselect: 0,
  grandparentBack: 1,
  parentSelect: 2,
  catMercury: 3,
  catVenus: 4,
  catOverworld: 5,
  catMars: 6,
  catAsteroids: 7,
  catJupiter: 8,
  catSaturn: 9,
  catUranus: 10,
  catNeptune: 11,
  catMoon: 12,
  catStation: 13,
  mapMercury: 14,
  mapVenus: 15,
  mapOverworld: 16,
  mapMars: 17,
  mapAsteroids: 18,
  mapJupiter: 19,
  mapSaturn: 20,
  mapUranus: 21,
  mapNeptune: 22,
  mapMoon: 23,
  mapStation: 24,
  launch: 25,
  exit: 26,
  createStation: 27,
  renameStation: 28,
  scrollUp: 29,
  scrollDown: 30,
  stationSlotBase: 31, // 31..38
};
const TOTAL_BUTTONS = BTN.stationSlotBase + STATION_PAGE_SIZE; // 39

const CAT_BTN = {
  mercury: BTN.catMercury, venus: BTN.catVenus, overworld: BTN.catOverworld,
  mars: BTN.catMars, asteroids: BTN.catAsteroids, jupiter: BTN.catJupiter,
  saturn: BTN.catSaturn, uranus: BTN.catUranus, neptune: BTN.catNeptune,
  moon: BTN.catMoon, station: BTN.catStation,
};
const MAP_BTN = {
  mercury: BTN.mapMercury, venus: BTN.mapVenus, overworld: BTN.mapOverworld,
  mars: BTN.mapMars, asteroids: BTN.mapAsteroids, jupiter: BTN.mapJupiter,
  saturn: BTN.mapSaturn, uranus: BTN.mapUranus, neptune: BTN.mapNeptune,
  moon: BTN.mapMoon, station: BTN.mapStation,
};

// ---------------------------------------------------------------------------
// Expression builders (100% strictly parenthesized for uiexpr.mjs & Bedrock)
// ---------------------------------------------------------------------------
const fieldExpr = (name) => {
  const k = FIELD_OFFSET[name];
  return `(('%.${k + 1}s' * #form_text) - ('%.${k}s' * #form_text))`;
};
const eq = (name, val) => `(${fieldExpr(name)} = '${val}')`;
const ne = (name, val) => `(not (${fieldExpr(name)} = '${val}'))`;
const andAll = (...conds) => conds.reduce((a, b) => `(${a} and ${b})`);
const orAll = (...conds) => conds.reduce((a, b) => `(${a} or ${b})`);
const visBindings = (cond) => [
  { binding_name: "#form_text" },
  { binding_type: "view", source_property_name: cond, target_property_name: "#visible" },
];
const ownerTextBindings = () => [
  { binding_name: "#form_text" },
  { binding_type: "view", source_property_name: `(#form_text - ('%.${OWNER_OFFSET}s' * #form_text))`, target_property_name: "#text" },
];

// Reachability predicate for catalog row green/red fade
function rowReachableCond(body) {
  if (!body.reachable) return null; // always red
  if (body.tier <= 1) return "always"; // always green (tier is 1..3)
  if (body.tier === 2) return orAll(eq("tier", "2"), eq("tier", "3"));
  return eq("tier", "3");
}

// ---------------------------------------------------------------------------
// Strict-placement helpers (every control states size, anchor_from, anchor_to, offset)
// ---------------------------------------------------------------------------
const place = (size, offset = [0, 0], anchor = "top_left", anchorTo = anchor) => ({
  size,
  anchor_from: anchor,
  anchor_to: anchorTo,
  offset,
});

function sprite(texture, uv, uvSize, size, offset = [0, 0], opts = {}) {
  const { anchor = "top_left", anchorTo = anchor, color, layer, alpha, anims, bindings, fill, clips } = opts;
  const o = {
    type: "image",
    texture,
    ...place(size, offset, anchor, anchorTo),
  };
  if (uv !== undefined) o.uv = uv;
  if (uvSize !== undefined) o.uv_size = uvSize;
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
  const { anchor = "top_left", anchorTo = anchor, color = COL.white, align = "left", shadow = false, layer = 3, bindings, anims } = opts;
  const o = {
    type: "label",
    text,
    color,
    shadow,
    text_alignment: align,
    ...place(size, offset, anchor, anchorTo),
    layer,
  };
  if (bindings) o.bindings = bindings;
  if (anims) o.anims = anims;
  return o;
}

/**
 * Form button wrapped in its own collection_panel (collection_name: "form_buttons") so
 * collection_index is ALWAYS directly under a collection_panel (zero ContentLog warnings!).
 */
function formButton(index, size, offset, controls, opts = {}) {
  const { anchor = "top_left", anchorTo = anchor, layer = 4, bindings, sound = "random.click" } = opts;
  const btn = {
    type: "button",
    ...place(size, [0, 0], "top_left", "top_left"),
    collection_index: index,
    focus_enabled: true,
    default_control: "default",
    hover_control: "hover",
    pressed_control: "pressed",
    sound_name: sound,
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

// ---------------------------------------------------------------------------
// 1. solar_system_map.json (1 shared 256-step orbit chain -> ~275 defs!)
// ---------------------------------------------------------------------------
function orbitVars(rx, ry, phase, period, steps = 256) {
  const out = {};
  out.$path_step = +(period / steps).toFixed(4);
  for (let i = 0; i < steps; i++) {
    // Java L1313: x = sin(t)*r, y = cos(t)*r -> clockwise in Y-down screen space
    const t = phase + (2 * Math.PI * i) / steps;
    out[`$p${i}`] = [+(rx * Math.cos(t)).toFixed(2), +(ry * Math.sin(t)).toFixed(2)];
  }
  return out;
}

function makeOrbitingBodyControl(body, btnIdx, opts = {}) {
  const { reticleColor, reticleAnims, extraCond, layer = 4 } = opts;
  const ov = orbitVars(body.rx, body.ry, body.phase, body.period, 256);
  const [ix, iy] = body.iconSize;
  const [sx, sy] = body.selSize;
  const [hx, hy] = body.hitSize;
  const retSize = [Math.max(sx, sy) + 10, Math.max(sx, sy) + 10];
  const hovSize = [Math.max(ix, iy) + 10, Math.max(ix, iy) + 10];
  const boxSize = [Math.max(hx, retSize[0]) + 4, Math.max(hy, retSize[1]) + 4];
  const isSel = eq("sel", body.code);
  const isNotSel = ne("sel", body.code);

  const iconProps = (w, h, cond) => {
    if (body.flipBook) {
      return sprite(TEX.spinAsteroid, [0, 0], [80, 80], [w, h], [0, 0], {
        anchor: "center",
        layer: 2,
        anims: ["@celestial.asteroid_flip"],
        bindings: visBindings(cond),
      });
    }
    return sprite(body.tex, undefined, undefined, [w, h], [0, 0], {
      anchor: "center",
      layer: 2,
      bindings: visBindings(cond),
    });
  };

  const panel = {
    type: "panel",
    ...place(boxSize, ov.$p0, "center", "center"),
    layer,
    anims: ["@celestial.orbit_256_s0"],
    ...ov,
    controls: [
      { icon_normal: iconProps(ix, iy, isNotSel) },
      { icon_selected: iconProps(sx, sy, isSel) },
      {
        selected_reticle: sprite(TEX.gui0, [266, 29], [100, 100], retSize, [0, 0], {
          anchor: "center",
          color: reticleColor,
          layer: 3,
          anims: reticleAnims,
          bindings: visBindings(isSel),
        }),
      },
      {
        hit: formButton(
          btnIdx,
          [hx, hy],
          [0, 0],
          [
            { default: { type: "panel", ...place([hx, hy], [0, 0], "top_left", "top_left") } },
            {
              hover: sprite(TEX.gui0, [266, 29], [100, 100], hovSize, [0, 0], {
                anchor: "center",
                color: COL.yellow,
                layer: 4,
              }),
            },
            {
              pressed: sprite(TEX.gui0, [266, 29], [100, 100], hovSize, [0, 0], {
                anchor: "center",
                color: COL.blueZoomReticle,
                layer: 4,
              }),
            },
          ],
          { anchor: "center", layer: 5 }
        ),
      },
    ],
  };
  if (extraCond) panel.bindings = visBindings(extraCond);
  return panel;
}

function buildSolarSystemMap() {
  const out = { namespace: "celestial" };

  // ONE shared 256-step linear offset chain (256 defs total for ALL 11 orbiting bodies!)
  for (let i = 0; i < 256; i++) {
    out[`orbit_256_s${i}`] = {
      anim_type: "offset",
      easing: "linear",
      duration: "$path_step",
      from: `$p${i}`,
      to: `$p${(i + 1) % 256}`,
      next: `@celestial.orbit_256_s${(i + 1) % 256}`,
    };
  }

  // Shared helper animations
  out.asteroid_flip = {
    anim_type: "flip_book",
    initial_uv: [0, 0],
    frame_count: 12,
    frame_step: 80,
    fps: 4,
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
  out.zoom_reticle_shrink = {
    anim_type: "size",
    duration: 0.35,
    easing: "out_cubic",
    from: [120, 120],
    to: "$reticle_to",
  };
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

  // Solar system map root (centered 401x202, visible when zoom == '0')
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
    controls.push({
      [`orbit_${p.id}`]: makeOrbitingBodyControl(p, MAP_BTN[p.id], {
        reticleColor: COL.yellow,
        reticleAnims: ["@celestial.select_pulse_in"],
        layer: 4,
      }),
    });
  }

  out.solar_system_view = {
    type: "panel",
    ...place([401, 202], [0, 0], "center", "center"),
    layer: 2,
    bindings: visBindings(eq("zoom", "0")),
    controls,
  };

  return out;
}

// ---------------------------------------------------------------------------
// 2. planet_views.json (Zoomed planet views + Overworld Moon & Space Station)
// ---------------------------------------------------------------------------
function buildPlanetViews() {
  const out = { namespace: "celestial" };
  const controls = [];

  for (const p of PLANETS) {
    const [zw, zh] = p.zoomSize;
    const retDim = Math.max(zw, zh) + 18;
    const isZoomedHere = eq("zoom", p.code);
    const isSelHere = eq("sel", p.code);

    const planetImg = p.flipBook
      ? sprite(TEX.spinAsteroid, [0, 0], [80, 80], [zw, zh], [0, 0], {
          anchor: "center",
          layer: 2,
          anims: ["@celestial.asteroid_flip"],
        })
      : sprite(p.tex, undefined, undefined, [zw, zh], [0, 0], {
          anchor: "center",
          layer: 2,
        });

    const viewChildren = [
      { planet_art: planetImg },
      {
        zoom_reticle: {
          ...sprite(TEX.gui0, [266, 29], [100, 100], [retDim, retDim], [0, 0], {
            anchor: "center",
            color: COL.blueZoomReticle,
            layer: 3,
            anims: ["@celestial.zoom_reticle_shrink"],
            bindings: visBindings(isSelHere),
          }),
          $reticle_to: [retDim, retDim],
        },
      },
      {
        planet_click: formButton(
          MAP_BTN[p.id],
          [zw + 8, zh + 8],
          [0, 0],
          [
            { default: { type: "panel", ...place([zw + 8, zh + 8], [0, 0], "top_left", "top_left") } },
            {
              hover: sprite(TEX.gui0, [266, 29], [100, 100], [retDim, retDim], [0, 0], {
                anchor: "center",
                color: COL.yellow,
                layer: 4,
              }),
            },
            {
              pressed: sprite(TEX.gui0, [266, 29], [100, 100], [retDim, retDim], [0, 0], {
                anchor: "center",
                color: COL.blueZoomReticle,
                layer: 4,
              }),
            },
          ],
          { anchor: "center", layer: 5 }
        ),
      },
    ];

    if (p.id === "overworld") {
      const moon = OVERWORLD_CHILDREN[0];
      const station = OVERWORLD_CHILDREN[1];
      viewChildren.push(
        {
          moon_orbit_ring: sprite(TEX.moonOrbit, undefined, undefined, [323, 163], [0, 0], {
            anchor: "center",
            layer: 1,
          }),
        },
        {
          orbit_moon: makeOrbitingBodyControl(moon, MAP_BTN.moon, {
            reticleColor: COL.blueZoomReticle,
            reticleAnims: ["@celestial.select_pulse_in"],
            layer: 6,
          }),
        },
        {
          station_orbit_ring: sprite(TEX.stationOrbit, undefined, undefined, [196, 99], [0, 0], {
            anchor: "center",
            layer: 1,
            bindings: visBindings(eq("hasStations", "1")),
          }),
        },
        {
          orbit_station: makeOrbitingBodyControl(station, MAP_BTN.station, {
            reticleColor: COL.blueZoomReticle,
            reticleAnims: ["@celestial.select_pulse_in"],
            extraCond: eq("hasStations", "1"),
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
        bindings: visBindings(isZoomedHere),
        controls: viewChildren,
      },
    });
  }

  out.zoomed_planet_views = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "center", "center"),
    layer: 2,
    bindings: visBindings(ne("zoom", "0")),
    controls,
  };

  return out;
}

// ---------------------------------------------------------------------------
// 3. station_recipe_panel.json (Right-hand Info Box + LAUNCH + Create Space Station)
// ---------------------------------------------------------------------------
function makeLaunchButton(idPrefix) {
  const showLaunch = eq("mapMode", "0");
  const isGreen = andAll(showLaunch, eq("canLaunch", "1"));
  const isRed = andAll(showLaunch, eq("canLaunch", "0"));

  return {
    [`${idPrefix}_launch_wrap`]: {
      type: "panel",
      ...place([74, 11], [0, 0], "top_right", "top_right"),
      layer: 14,
      controls: [
        {
          launch_green: formButton(
            BTN.launch,
            [74, 11],
            [0, 0],
            [
              {
                default: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], {
                  color: COL.green,
                  layer: 1,
                }),
              },
              {
                hover: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], {
                  color: COL.greenHover,
                  layer: 1,
                }),
              },
              {
                pressed: sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], {
                  color: COL.greenHover,
                  layer: 1,
                }),
              },
              {
                lbl: label("LAUNCH", [74, 9], [-3, 2], { align: "center", layer: 3 }),
              },
            ],
            { anchor: "top_right", layer: 2, bindings: visBindings(isGreen) }
          ),
        },
        {
          launch_red: {
            ...sprite(TEX.flipped, [0, 0], [148, 22], [74, 11], [0, 0], {
              anchor: "top_right",
              color: COL.red,
              layer: 2,
              bindings: visBindings(isRed),
            }),
            controls: [
              { lbl: label("LAUNCH", [74, 9], [-3, 2], { align: "center", layer: 3 }) },
            ],
          },
        },
      ],
    },
  };
}

function makeRecipeMaterial(id, itemTex, displayName, countStr, flagField, xPos) {
  return {
    [`mat_${id}`]: {
      type: "panel",
      ...place([18, 27], [xPos, 159], "top_left", "top_left"),
      layer: 6,
      controls: [
        {
          icon: sprite(itemTex, undefined, undefined, [16, 16], [1, 0], { layer: 1 }),
        },
        {
          tooltip_btn: {
            type: "button",
            ...place([16, 16], [1, 0], "top_left", "top_left"),
            layer: 3,
            hover_control: "hover",
            default_control: "default",
            pressed_control: "hover",
            controls: [
              { default: { type: "panel", ...place([16, 16], [0, 0], "top_left", "top_left") } },
              {
                hover: {
                  type: "custom",
                  renderer: "hover_text_renderer",
                  ...place([16, 16], [0, 0], "top_left", "top_left"),
                  layer: 50,
                  property_bag: { "#hover_text": displayName },
                },
              },
            ],
          },
        },
        {
          qty_green: label(countStr, [18, 9], [0, 17], {
            color: COL.green,
            align: "center",
            layer: 4,
            bindings: visBindings(eq(flagField, "1")),
          }),
        },
        {
          qty_red: label(countStr, [18, 9], [0, 17], {
            color: COL.red,
            align: "center",
            layer: 4,
            bindings: visBindings(eq(flagField, "0")),
          }),
        },
      ],
    },
  };
}

function buildStationRecipePanel() {
  const out = { namespace: "celestial" };

  // Right panel width 96px anchored top_right at [0, 0] inside right_hud (which is at [-9, 9] = RHS, TOP).
  // Inside a 96px box: x = 0 corresponds to RHS - 96!
  // Java L1647: info frame (RHS - 96, TOP) 96x139 -> x = 0, y = 0
  // Java L1663: connector (RHS - 79, TOP + 129) 61x4 -> x = 17, y = 129
  // Java L1657: top cap (RHS - 95, TOP + 134) 93x4 -> x = 1, y = 134
  // Java L1662: body (RHS - 95, TOP + 138) 93x52 -> x = 1, y = 138 (stretched 43->52 for 3-line text)
  // Java L1675: 4 items at RHS - 95 + i*93/4 + 5 = x = 6, 29, 52, 75 (panel width 18 -> 5, 28, 51, 74)
  // Java L1843: CREATE button (RHS - 95, TOP + 191) 93x12 -> x = 1, y = 191
  out.right_planet_panel = {
    type: "panel",
    ...place([96, 206], [0, 0], "top_right", "top_right"),
    layer: 12,
    bindings: visBindings(andAll(ne("sel", "0"), ne("sel", "b"))),
    controls: [
      {
        info_frame: sprite(TEX.gui1, [63, 0], [96, 139], [96, 139], [0, 0], {
          color: COL.blue,
          layer: 1,
        }),
      },
      makeLaunchButton("planet"),
      {
        create_station_box: {
          type: "panel",
          ...place([96, 206], [0, 0], "top_left", "top_left"),
          layer: 4,
          bindings: visBindings(eq("canCreate", "1")),
          controls: [
            {
              connector: sprite(TEX.gui1, [0, 170], [61, 4], [61, 4], [17, 129], {
                color: COL.blue,
                layer: 2,
              }),
            },
            {
              top_cap: sprite(TEX.gui1, [159, 102], [93, 4], [93, 4], [1, 134], {
                color: COL.blue,
                layer: 2,
              }),
            },
            {
              body_bg: sprite(TEX.gui1, [159, 106], [93, 43], [93, 52], [1, 138], {
                color: COL.blue,
                layer: 2,
              }),
            },
            {
              msg_white: label("A Space Station can be created here!", [89, 24], [3, 137], {
                color: COL.white,
                align: "center",
                layer: 3,
              }),
            },
            {
              msg_green_pulse: label("A Space Station can be created here!", [89, 24], [3, 137], {
                color: COL.green,
                align: "center",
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
                  {
                    default: sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], {
                      color: COL.greenCreate,
                      layer: 1,
                    }),
                  },
                  {
                    hover: sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], {
                      color: COL.greenHover,
                      layer: 1,
                    }),
                  },
                  {
                    pressed: sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [0, 0], {
                      color: COL.greenHover,
                      layer: 1,
                    }),
                  },
                  { lbl: label("CREATE", [93, 9], [0, 2], { align: "center", layer: 3 }) },
                ],
                {
                  layer: 6,
                  bindings: visBindings(andAll(eq("mapMode", "0"), eq("canAfford", "1"))),
                }
              ),
            },
            {
              create_btn_red: {
                ...sprite(TEX.gui1, [0, 174], [93, 12], [93, 12], [1, 191], {
                  color: COL.red,
                  layer: 6,
                  bindings: visBindings(andAll(eq("mapMode", "0"), eq("canAfford", "0"))),
                }),
                controls: [
                  { lbl: label("CREATE", [93, 9], [0, 2], { align: "center", layer: 3 }) },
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

// ---------------------------------------------------------------------------
// 4. station_list_panel.json (Space Station Owner Panel + Paginated Station List)
// ---------------------------------------------------------------------------
function makeStationRowSlot(slotIdx) {
  const validCounts = [];
  for (let c = slotIdx + 1; c <= STATION_PAGE_SIZE; c++) {
    validCounts.push(eq("stationPageCount", String(c)));
  }
  const visibleCond = validCounts.length === 1 ? validCounts[0] : orAll(...validCounts);
  const isSelected = eq("stationSelSlot", String(slotIdx));
  const isUnselected = ne("stationSelSlot", String(slotIdx));

  const rowButton = (indentX, bgColor, hoverColor, cond) =>
    formButton(
      BTN.stationSlotBase + slotIdx,
      [93, 12],
      [indentX, 0],
      [
        {
          default: sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], {
            color: bgColor,
            layer: 1,
          }),
        },
        {
          hover: sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], {
            color: hoverColor,
            layer: 1,
          }),
        },
        {
          pressed: sprite(TEX.flipped, [0, 24], [93, 12], [93, 12], [0, 0], {
            color: COL.blueSelected,
            layer: 1,
          }),
        },
        {
          name_clip: {
            type: "panel",
            ...place([82, 10], [7, 2], "top_left", "top_left"),
            clips_children: true,
            layer: 3,
            controls: [
              {
                name_lbl: {
                  type: "label",
                  text: "#form_button_text",
                  color: COL.white,
                  shadow: false,
                  text_alignment: "left",
                  ...place([82, 9], [0, 0], "top_left", "top_left"),
                  layer: 3,
                  bindings: [
                    { binding_type: "collection_details", binding_collection_name: "form_buttons" },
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
        },
      ],
      { anchor: "top_right", layer: 4, bindings: visBindings(cond) }
    );

  // Wrapper inside vertical stack_panel (width 100, height 14 -> 12px box + 2px gap).
  // Java L1626: unselected at RHS - 95 (right edge RHS - 2 -> offset [-2, 0] from top_right);
  // selected at RHS - 95 - 5 (right edge RHS - 7 -> offset [-7, 0] from top_right)!
  return {
    [`station_slot_${slotIdx}`]: {
      type: "panel",
      ...place([100, 14], [0, 0], "top_right", "top_right"),
      layer: 4,
      bindings: visBindings(visibleCond),
      controls: [
        { unselected: rowButton(-2, COL.blue, COL.blueHover, isUnselected) },
        { selected: rowButton(-7, COL.blueSelected, COL.blueSelected, isSelected) },
      ],
    },
  };
}

function buildStationListPanel() {
  const out = { namespace: "celestial" };

  const listControls = [];
  for (let i = 0; i < STATION_PAGE_SIZE; i++) {
    listControls.push(makeStationRowSlot(i));
  }
  // Down scroll arrow sits immediately below the last visible station row inside the stack_panel!
  // Java L1593: (RHS - 85, TOP + 49 + max*14) size 61x4 -> right edge RHS - 24 -> offset [-24, 0] from top_right
  listControls.push({
    scroll_down_row: {
      type: "panel",
      ...place([100, 6], [0, 0], "top_right", "top_right"),
      layer: 5,
      controls: [
        {
          scroll_down_active: formButton(
            BTN.scrollDown,
            [61, 4],
            [-24, -1],
            [
              { default: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blue, layer: 1 }) },
              { hover: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blueHover, layer: 1 }) },
              { pressed: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }) },
            ],
            { anchor: "top_right", layer: 5, bindings: visBindings(eq("canScrollDown", "1")) }
          ),
        },
        {
          scroll_down_disabled: sprite(TEX.flipped, [0, 40], [61, 4], [61, 4], [-24, -1], {
            anchor: "top_right",
            color: COL.arrowDisabled,
            layer: 5,
            bindings: visBindings(eq("canScrollDown", "0")),
          }),
        },
      ],
    },
  });

  out.right_station_panel = {
    type: "panel",
    ...place([100, 175], [0, 0], "top_right", "top_right"),
    layer: 12,
    bindings: visBindings(eq("sel", "b")),
    controls: [
      makeLaunchButton("station"),
      {
        owner_empty: {
          ...sprite(TEX.gui1, [95, 186], [95, 53], [95, 53], [0, 0], {
            anchor: "top_right",
            color: COL.blue,
            layer: 2,
            bindings: visBindings(eq("stationSel", "0")),
          }),
          controls: [
            {
              prompt_lbl: label("Select a Space Station", [91, 20], [2, 19], {
                align: "center",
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
            bindings: visBindings(eq("stationSel", "1")),
          }),
          controls: [
            { owner_hdr: label("Owner:", [80, 9], [10, 18], { align: "left", layer: 3 }) },
            {
              owner_val: label("#text", [89, 9], [3, 30], {
                align: "center",
                layer: 3,
                bindings: ownerTextBindings(),
              }),
            },
          ],
        },
      },
      {
        scroll_up_active: formButton(
          BTN.scrollUp,
          [61, 4],
          [-24, 45],
          [
            { default: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blue, layer: 1 }) },
            { hover: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blueHover, layer: 1 }) },
            { pressed: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [0, 0], { color: COL.blueSelected, layer: 1 }) },
          ],
          { anchor: "top_right", layer: 5, bindings: visBindings(eq("canScrollUp", "1")) }
        ),
      },
      {
        scroll_up_disabled: sprite(TEX.gui1, [0, 239], [61, 4], [61, 4], [-24, 45], {
          anchor: "top_right",
          color: COL.arrowDisabled,
          layer: 5,
          bindings: visBindings(eq("canScrollUp", "0")),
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

// ---------------------------------------------------------------------------
// 5. celestial_base.json (Screen shell, border, catalog, top banner, zoom tooltip, routes)
// ---------------------------------------------------------------------------
function makeCatalogRow(body, btnIdx, opts = {}) {
  const { indentBase = 0, visibleCond, layer = 4 } = opts;
  const isSel = eq("sel", body.code);
  const isNotSel = ne("sel", body.code);
  const reach = rowReachableCond(body);

  const fadeControls = (selected) => {
    const gCol = selected ? COL.greenFadeSel : COL.greenFade;
    const rCol = selected ? COL.redFadeSel : COL.redFade;
    if (reach === null) {
      return [
        { fade_red: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: rCol, layer: 1 }) },
      ];
    }
    if (reach === "always") {
      return [
        { fade_green: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], { color: gCol, layer: 1 }) },
      ];
    }
    return [
      {
        fade_green: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], {
          color: gCol,
          layer: 1,
          bindings: visBindings(reach),
        }),
      },
      {
        fade_red: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [1, 1], {
          color: rCol,
          layer: 1,
          bindings: visBindings(`(not ${reach})`),
        }),
      },
    ];
  };

  const variantBtn = (xOff, frameColor, hoverColor, selected, cond) =>
    formButton(
      btnIdx,
      [93, 12],
      [2 + xOff, 0],
      [
        {
          default: {
            type: "panel",
            ...place([93, 12], [0, 0], "top_left", "top_left"),
            controls: [
              ...fadeControls(selected),
              { frame: sprite(TEX.gui0, [95, 464], [93, 12], [93, 12], [0, 0], { color: frameColor, layer: 2 }) },
            ],
          },
        },
        {
          hover: {
            type: "panel",
            ...place([93, 12], [0, 0], "top_left", "top_left"),
            controls: [
              ...fadeControls(true),
              { frame: sprite(TEX.gui0, [95, 464], [93, 12], [93, 12], [0, 0], { color: hoverColor, layer: 2 }) },
            ],
          },
        },
        {
          pressed: {
            type: "panel",
            ...place([93, 12], [0, 0], "top_left", "top_left"),
            controls: [
              ...fadeControls(true),
              { frame: sprite(TEX.gui0, [95, 464], [93, 12], [93, 12], [0, 0], { color: COL.blueSelected, layer: 2 }) },
            ],
          },
        },
        {
          lbl: label(body.name, [84, 9], [5, 2], {
            color: COL.rowText,
            align: "left",
            layer: 4,
          }),
        },
      ],
      { layer, bindings: visBindings(cond) }
    );

  const row = {
    type: "panel",
    ...place([110, 14], [0, 0], "top_left", "top_left"),
    layer,
    controls: [
      { unselected: variantBtn(indentBase, COL.blue, COL.blueHover, false, isNotSel) },
      { selected: variantBtn(indentBase + 5, COL.blueSelected, COL.blueSelected, true, isSel) },
    ],
  };
  if (visibleCond) row.bindings = visBindings(visibleCond);
  return row;
}

function buildCelestialBase() {
  const out = { namespace: "celestial" };

  // Routes hooked from RP/ui/server_form.json
  out.action_route = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    layer: 2,
    bindings: [
      { binding_name: "#title_text" },
      {
        binding_type: "view",
        source_property_name: "(not ((#title_text - 'Celestial Panel') = #title_text))",
        target_property_name: "#visible",
      },
    ],
    controls: [
      { "selector_screen@celestial.selector_screen": { ...place(["100%", "100%"], [0, 0], "top_left", "top_left") } },
    ],
  };

  out.modal_route = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    layer: 40,
    bindings: [
      { binding_name: "#title_text" },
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
  };

  // Outer beveled gray frame matching Java GuiCelestialSelection.drawBorder() (L1399-1409)
  const borderControls = [
    { outer_left:   sprite(TEX.white, undefined, undefined, [BORDER, "100%"], [0, 0], { anchor: "top_left", color: COL.grey2, layer: 1 }) },
    { outer_right:  sprite(TEX.white, undefined, undefined, [BORDER, "100%"], [0, 0], { anchor: "top_right", color: COL.grey2, layer: 1 }) },
    { outer_top:    sprite(TEX.white, undefined, undefined, ["100%", BORDER], [0, 0], { anchor: "top_left", color: COL.grey2, layer: 1 }) },
    { outer_bottom: sprite(TEX.white, undefined, undefined, ["100%", BORDER], [0, 0], { anchor: "bottom_left", color: COL.grey2, layer: 1 }) },
    { bevel_left:   sprite(TEX.white, undefined, undefined, [BEVEL, `100% - ${BORDER * 2}px`], [BORDER, 0], { anchor: "left_middle", color: COL.grey0, layer: 2 }) },
    { bevel_top:    sprite(TEX.white, undefined, undefined, [`100% - ${BORDER * 2}px`, BEVEL], [0, BORDER], { anchor: "top_middle", color: COL.grey0, layer: 2 }) },
    { bevel_right:  sprite(TEX.white, undefined, undefined, [BEVEL, `100% - ${BORDER * 2}px`], [-BORDER, 0], { anchor: "right_middle", color: COL.grey1, layer: 2 }) },
    { bevel_bottom: sprite(TEX.white, undefined, undefined, [`100% - ${BORDER * 2 + BEVEL}px`, BEVEL], [-BORDER, -BORDER], { anchor: "bottom_right", color: COL.grey1, layer: 2 }) },
  ];

  // Catalog parent labels (Sol at zoom==0, or zoomed planet name)
  const parentLabels = [
    {
      parent_sol: label("Sol", [84, 9], [9, 22], {
        color: COL.white,
        layer: 3,
        bindings: visBindings(eq("zoom", "0")),
      }),
    },
    ...PLANETS.map((p) => ({
      [`parent_${p.id}`]: label(p.name, [84, 9], [9, 22], {
        color: COL.white,
        layer: 3,
        bindings: visBindings(eq("zoom", p.code)),
      }),
    })),
  ];

  // Solar system catalog rows (Mercury..Neptune, with Moon + Space Station grandchildren under Overworld!)
  const solarListRows = [];
  for (const p of PLANETS) {
    solarListRows.push({ [`row_${p.id}`]: makeCatalogRow(p, CAT_BTN[p.id]) });
    if (p.id === "overworld") {
      solarListRows.push({
        grandchild_moon: makeCatalogRow(OVERWORLD_CHILDREN[0], CAT_BTN.moon, {
          indentBase: 10,
          visibleCond: eq("sel", "3"),
        }),
      });
      solarListRows.push({
        grandchild_station: makeCatalogRow(OVERWORLD_CHILDREN[1], CAT_BTN.station, {
          indentBase: 10,
          visibleCond: andAll(eq("sel", "3"), eq("hasStations", "1")),
        }),
      });
    }
  }

  // Zoomed Overworld catalog rows (Moon + conditional Space Station)
  const overworldListRows = [
    { child_moon: makeCatalogRow(OVERWORLD_CHILDREN[0], CAT_BTN.moon) },
    {
      child_station: makeCatalogRow(OVERWORLD_CHILDREN[1], CAT_BTN.station, {
        visibleCond: eq("hasStations", "1"),
      }),
    },
  ];

  // Top-center planet/moon title & Tier badge controls
  const nonSatBodies = ALL_BODIES.filter((b) => !b.isSatellite);
  const titleLabels = nonSatBodies.map((b) => ({
    [`title_${b.id}`]: label(b.name, [94, 9], [0, 2], {
      align: "center",
      layer: 3,
      bindings: visBindings(eq("sel", b.code)),
    }),
  }));

  const tierLabels = (color, prefix) => [
    {
      [`${prefix}_t1`]: label("Tier 1", [60, 9], [0, 2], {
        color,
        align: "center",
        layer: 3,
        bindings: visBindings(orAll(eq("sel", "3"), eq("sel", "a"))),
      }),
    },
    {
      [`${prefix}_t2`]: label("Tier 2", [60, 9], [0, 2], {
        color,
        align: "center",
        layer: 3,
        bindings: visBindings(eq("sel", "4")),
      }),
    },
    {
      [`${prefix}_t3`]: label("Tier 3", [60, 9], [0, 2], {
        color,
        align: "center",
        layer: 3,
        bindings: visBindings(orAll(eq("sel", "2"), eq("sel", "5"))),
      }),
    },
    {
      [`${prefix}_tq`]: label("Tier ?", [60, 9], [0, 2], {
        color,
        align: "center",
        layer: 3,
        bindings: visBindings(orAll(eq("sel", "1"), eq("sel", "6"), eq("sel", "7"), eq("sel", "8"), eq("sel", "9"))),
      }),
    },
  ];

  const makeTierBadge = (kind, bgCol, textCol, cond) => ({
    [`tier_badge_${kind}`]: {
      type: "panel",
      ...place([60, 11], [17, 11], "top_left", "top_left"),
      layer: 2,
      bindings: visBindings(cond),
      controls: [
        { left_half:  sprite(TEX.gui0, [0, 414], [60, 22], [30, 11], [0, 0], { color: bgCol, layer: 1 }) },
        { right_half: sprite(TEX.gui0, [128, 414], [60, 22], [30, 11], [30, 0], { color: bgCol, layer: 1 }) },
        ...tierLabels(textCol, kind),
      ],
    },
  });

  out.selector_screen = {
    type: "panel",
    ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
    controls: [
      {
        bg_space_grid: sprite(TEX.spaceGrid, undefined, undefined, ["100%", "100%"], [0, 0], {
          fill: true,
          layer: 0,
        }),
      },
      {
        empty_space_unselect: formButton(
          BTN.catalogUnselect,
          ["100%", "100%"],
          [0, 0],
          [
            { default: { type: "panel", ...place(["100%", "100%"], [0, 0], "top_left", "top_left") } },
            { hover:   { type: "panel", ...place(["100%", "100%"], [0, 0], "top_left", "top_left") } },
            { pressed: { type: "panel", ...place(["100%", "100%"], [0, 0], "top_left", "top_left") } },
          ],
          { layer: 1, sound: "", bindings: visBindings(ne("sel", "0")) }
        ),
      },
      { "solar_system_view@celestial.solar_system_view": {} },
      { "zoomed_planet_views@celestial.zoomed_planet_views": {} },
      {
        outer_border: {
          type: "panel",
          ...place(["100%", "100%"], [0, 0], "top_left", "top_left"),
          layer: 30,
          controls: borderControls,
        },
      },
      // ---------------- Top-left Catalog HUD (LHS, TOP = [9, 9]) ----------------
      {
        catalog_hud: {
          type: "panel",
          ...place([112, 220], [MARGIN, MARGIN], "top_left", "top_left"),
          layer: 20,
          controls: [
            {
              catalog_btn: formButton(
                BTN.catalogUnselect,
                [74, 11],
                [0, 0],
                [
                  { default: sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blue, layer: 1 }) },
                  { hover:   sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blueHover, layer: 1 }) },
                  { pressed: sprite(TEX.gui0, [0, 392], [148, 22], [74, 11], [0, 0], { color: COL.blueSelected, layer: 1 }) },
                  { lbl: label("CATALOG", [74, 9], [3, 1], { align: "center", layer: 3 }) },
                ],
                { layer: 4 }
              ),
            },
            {
              catalog_wedge: sprite(TEX.gui0, [0, 477], [83, 12], [83, 12], [4, 0], {
                color: COL.blue,
                layer: 3,
                bindings: visBindings(ne("sel", "0")),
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
                  {
                    parent_select_btn: formButton(
                      BTN.parentSelect,
                      [93, 14],
                      [2, 20],
                      [
                        { default: { type: "panel", ...place([93, 14], [0, 0], "top_left", "top_left") } },
                        { hover: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [3, 2], { color: COL.blueHover, alpha: 0.45, layer: 1 }) },
                        { pressed: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [3, 2], { color: COL.blueSelected, alpha: 0.6, layer: 1 }) },
                      ],
                      { layer: 5, bindings: visBindings(orAll(eq("sel", "a"), eq("sel", "b"))) }
                    ),
                  },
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
                    gp_milky_way: label("Milky Way", [84, 9], [5, 2], {
                      color: COL.grey3,
                      layer: 3,
                      bindings: visBindings(eq("zoom", "0")),
                    }),
                  },
                  {
                    gp_back_sol: formButton(
                      BTN.grandparentBack,
                      [93, 12],
                      [0, 0],
                      [
                        { default: { type: "panel", ...place([93, 12], [0, 0], "top_left", "top_left") } },
                        { hover: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [2, 1], { color: COL.yellow, alpha: 0.55, layer: 1 }) },
                        { pressed: sprite(TEX.gui0, [0, 489], [86, 10], [86, 10], [2, 1], { color: COL.yellow, alpha: 0.75, layer: 1 }) },
                        { lbl: label("Sol", [84, 9], [5, 2], { color: COL.grey3, layer: 3 }) },
                      ],
                      { layer: 5, bindings: visBindings(ne("zoom", "0")) }
                    ),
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
                bindings: visBindings(eq("zoom", "0")),
                controls: solarListRows,
              },
            },
            {
              catalog_overworld_list: {
                type: "stack_panel",
                orientation: "vertical",
                ...place([110, 28], [0, 50], "top_left", "top_left"),
                layer: 4,
                bindings: visBindings(eq("zoom", "3")),
                controls: overworldListRows,
              },
            },
          ],
        },
      },
      // ---------------- Top-center Banner + Tier / Rename (width/2 - 47, TOP) ----------------
      {
        top_center_banner: {
          type: "panel",
          ...place([94, 22], [0, MARGIN], "top_middle", "top_middle"),
          layer: 22,
          bindings: visBindings(ne("sel", "0")),
          controls: [
            {
              body_title_panel: {
                type: "panel",
                ...place([94, 22], [0, 0], "top_left", "top_left"),
                layer: 2,
                bindings: visBindings(ne("sel", "b")),
                controls: [
                  {
                    banner_bg: sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], {
                      color: COL.blue,
                      layer: 1,
                    }),
                  },
                  ...titleLabels,
                  makeTierBadge("green", COL.green, COL.grey4, eq("canLaunch", "1")),
                  makeTierBadge("red", COL.red, COL.red3, eq("canLaunch", "0")),
                ],
              },
            },
            {
              rename_btn_green: formButton(
                BTN.renameStation,
                [94, 11],
                [0, 0],
                [
                  { default: sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.green, layer: 1 }) },
                  { hover:   sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
                  { pressed: sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], { color: COL.greenHover, layer: 1 }) },
                  { lbl: label("RENAME", [94, 9], [0, 2], { align: "center", layer: 3 }) },
                ],
                { layer: 4, bindings: visBindings(andAll(eq("sel", "b"), eq("ownsStation", "1"))) }
              ),
            },
            {
              rename_banner_red: {
                ...sprite(TEX.gui0, [0, 414], [188, 22], [94, 11], [0, 0], {
                  color: COL.red,
                  layer: 4,
                  bindings: visBindings(andAll(eq("sel", "b"), eq("ownsStation", "0"))),
                }),
                controls: [
                  { lbl: label("RENAME", [94, 9], [0, 2], { align: "center", layer: 3 }) },
                ],
              },
            },
          ],
        },
      },
      // ---------------- Top-right HUD (RHS, TOP = [-9, 9]) ----------------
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
                  { lbl: label("EXIT", [74, 9], [-3, 1], { align: "center", layer: 3 }) },
                ],
                { anchor: "top_right", layer: 16, bindings: visBindings(eq("mapMode", "1")) }
              ),
            },
            { "right_planet_panel@celestial.right_planet_panel": {} },
            { "right_station_panel@celestial.right_station_panel": {} },
          ],
        },
      },
      // ---------------- Bottom-right Zoom Tooltip (RHS - 182, BOT - 38) ----------------
      {
        zoom_tooltip: {
          ...sprite(TEX.flipped, [0, 48], [166, 76], [83, 38], [-108, -MARGIN], {
            anchor: "bottom_right",
            color: COL.blue,
            layer: 22,
            anims: ["@celestial.tooltip_slide_up"],
            bindings: visBindings(andAll(eq("state", "1"), ne("sel", "0"), ne("sel", "b"))),
          }),
          controls: [
            {
              tip_overworld_both: label("Click again to zoom\n(view moons & satellites)", [79, 34], [2, 2], {
                color: COL.grey5,
                align: "center",
                layer: 3,
                bindings: visBindings(andAll(eq("sel", "3"), eq("hasStations", "1"))),
              }),
            },
            {
              tip_overworld_moons: label("Click again to zoom\n(view moons)", [79, 28], [2, 6], {
                color: COL.grey5,
                align: "center",
                layer: 3,
                bindings: visBindings(andAll(eq("sel", "3"), eq("hasStations", "0"))),
              }),
            },
            {
              tip_generic: label("Click again to zoom", [79, 20], [2, 11], {
                color: COL.grey5,
                align: "center",
                layer: 3,
                bindings: visBindings(ne("sel", "3")),
              }),
            },
          ],
        },
      },
    ],
  };

  return out;
}

// ---------------------------------------------------------------------------
// 6. BP/scripts/api/player/celestial_protocol.js (single-source-of-truth ESM)
// ---------------------------------------------------------------------------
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
  return `// GENERATED BY nodeGenerators/gen_celestial_ui.mjs — DO NOT EDIT BY HAND.
// Keeps #form_text payload offsets, body codes, and ActionFormData button indices
// 100% locked to RP/ui/celestial/*.json.

export const CELESTIAL_TITLE = "Celestial Panel Solar System";
export const CELESTIAL_RENAME_TITLE = "cosmos:celestial_rename.";
export const PAYLOAD_PREFIX = ${JSON.stringify(PAYLOAD_PREFIX)};
export const STATION_PAGE_SIZE = ${STATION_PAGE_SIZE};
export const TOTAL_BUTTONS = ${TOTAL_BUTTONS};

export const BTN = ${JSON.stringify(BTN, null, 2)};

export const BODIES = ${JSON.stringify(bodiesMap, null, 2)};

export const BODY_BY_CODE = Object.fromEntries(
  Object.values(BODIES).map((b) => [b.code, b])
);

/**
 * Pack UI state into the fixed-width ASCII #form_text header + trailing UTF-8 ownerName.
 */
export function encodeCelestialPayload(p) {
  const bit = (v) => (v ? "1" : "0");
  const tierChar = String(Math.max(1, Math.min(3, Math.floor(Number(p.tier) || 1))));
  const selCode = p.sel && BODIES[p.sel] ? BODIES[p.sel].code : "0";
  const stateChar = String(Math.max(0, Math.min(2, Math.floor(Number(p.state) || 0))));
  const zoomCode = p.zoom && BODIES[p.zoom] && !BODIES[p.zoom].isChild ? BODIES[p.zoom].code : "0";
  const pageCount = String(Math.max(0, Math.min(STATION_PAGE_SIZE, Math.floor(Number(p.stationPageCount) || 0))));
  const selSlot = p.stationSelSlot >= 0 && p.stationSelSlot < STATION_PAGE_SIZE ? String(p.stationSelSlot) : "-";
  const ownerName = p.ownerName ? String(p.ownerName) : "";
  return (
    PAYLOAD_PREFIX +
    tierChar +
    selCode +
    stateChar +
    zoomCode +
    bit(p.mapMode) +
    bit(p.canLaunch) +
    bit(p.canCreate) +
    bit(p.hasAl) +
    bit(p.hasWf) +
    bit(p.hasTn) +
    bit(p.hasIr) +
    bit(p.canAfford) +
    bit(p.hasStations) +
    bit(p.stationSel) +
    bit(p.ownsStation) +
    bit(p.canScrollUp) +
    bit(p.canScrollDown) +
    pageCount +
    selSlot +
    ownerName
  );
}

/**
 * Decode button selection index into a semantic action object.
 */
export function decodeButtonAction(index) {
  if (index === BTN.catalogUnselect) return { kind: "unselect" };
  if (index === BTN.grandparentBack) return { kind: "grandparent_back" };
  if (index === BTN.parentSelect) return { kind: "parent_select" };
  if (index === BTN.launch) return { kind: "launch" };
  if (index === BTN.exit) return { kind: "exit" };
  if (index === BTN.createStation) return { kind: "create_station" };
  if (index === BTN.renameStation) return { kind: "rename_station" };
  if (index === BTN.scrollUp) return { kind: "scroll_up" };
  if (index === BTN.scrollDown) return { kind: "scroll_down" };
  if (index >= BTN.stationSlotBase && index < BTN.stationSlotBase + STATION_PAGE_SIZE) {
    return { kind: "select_station", slot: index - BTN.stationSlotBase };
  }
  const catOrder = ["mercury", "venus", "overworld", "mars", "asteroids", "jupiter", "saturn", "uranus", "neptune", "moon", "station"];
  if (index >= BTN.catMercury && index <= BTN.catStation) {
    return { kind: "body", source: "catalog", id: catOrder[index - BTN.catMercury] };
  }
  if (index >= BTN.mapMercury && index <= BTN.mapStation) {
    return { kind: "body", source: "map", id: catOrder[index - BTN.mapMercury] };
  }
  return { kind: "unknown", index };
}
`;
}

// ---------------------------------------------------------------------------
// Emit / --check
// ---------------------------------------------------------------------------
const TARGETS = [
  { rel: "RP/ui/celestial/solar_system_map.json", content: JSON.stringify(buildSolarSystemMap(), null, 2) + "\n" },
  { rel: "RP/ui/celestial/planet_views.json", content: JSON.stringify(buildPlanetViews(), null, 2) + "\n" },
  { rel: "RP/ui/celestial/station_recipe_panel.json", content: JSON.stringify(buildStationRecipePanel(), null, 2) + "\n" },
  { rel: "RP/ui/celestial/station_list_panel.json", content: JSON.stringify(buildStationListPanel(), null, 2) + "\n" },
  { rel: "RP/ui/celestial/celestial_base.json", content: JSON.stringify(buildCelestialBase(), null, 2) + "\n" },
  { rel: "BP/scripts/api/player/celestial_protocol.js", content: buildProtocolJs() },
];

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
  console.log(`OK: all ${TARGETS.length} celestial generated files are up to date`);
}
