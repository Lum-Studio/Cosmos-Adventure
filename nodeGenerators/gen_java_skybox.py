#!/usr/bin/env python3
# promethean tech
# this builds the spherical skydome model, animations, and sky textures
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
JAVA_ASSETS = (
    ROOT
    / "java_mod"
    / "Galacticraft-Legacy-master-1.12"
    / "src"
    / "main"
    / "resources"
    / "assets"
)
GC_CORE_TEX = JAVA_ASSETS / "galacticraftcore" / "textures" / "gui"
GC_PLANETS_TEX = JAVA_ASSETS / "galacticraftplanets" / "textures" / "gui"
OUT_DIR = ROOT / "RP" / "textures" / "cosmos" / "sky"
GEO_PATH = ROOT / "RP" / "models" / "entity" / "cosmos_sky_box.geo.json"
ANIM_PATH = ROOT / "RP" / "animations" / "cosmos_sky_box.animation.json"

# skydome dimensions and atlas layout constants
SPHERE_R = 16.0  # model units
N_LON = 24       # 15 deg azimuth slices
N_LAT = 10       # 10 latitude bands plus 2 polar caps
ATLAS_W = 2048
ATLAS_H = 2048
TILE_BAND = 128
TILE_CAP = 256
GUTTER = 2       # 2 px bleed border on each tile edge
SS = 2           # 2x supersampling per tile

# sun quad region in bottom row
SUN_SIZE = 256
SUN_X0 = 512
SUN_Y0 = 1792
# half-angle of the 10x10 sun quad at y=13
SUN_PX_PER_TAN = (SUN_SIZE / 2.0) / (5.0 / 13.0)

# unused transparent region at bottom-right
UNUSED_X0, UNUSED_Y0, UNUSED_W, UNUSED_H = 1536, 1920, 512, 128

# clamp scale so the sphere stays inside the far clip plane
SCALE_MIN = 32.0
SCALE_MAX = 72.0

SKIES = ("moon", "mars", "venus", "asteroids", "space_stations")
ATMOSPHERIC_SKIES = {"mars", "venus"}

# sky colors, sun sizes, and star seed constants
JAVA_MORE_STARS = True
JAVA_STAR_SEED = 10842

MARS_SOLAR_SIZE = 1.0 / 1.25
MARS_SUN_SIZE = 17.5 * MARS_SOLAR_SIZE
VENUS_SOLAR_SIZE = 1.0 / 0.75
VENUS_SUN_SIZE = 30.0 * VENUS_SOLAR_SIZE
ASTEROIDS_SOLAR_SIZE = 1.0 / 1.375
ASTEROIDS_SUN_SIZE = 17.5 * ASTEROIDS_SOLAR_SIZE

MARS_SKY_RGB = np.array([154.0, 114.0, 66.0], dtype=np.float32)
MARS_FOG_RGB = np.array([210.0, 120.0, 59.0], dtype=np.float32)
MARS_AURA_RGB = np.array([255.0, 194.0, 180.0], dtype=np.float32)

VENUS_DAY_SKY_RGB = np.array([255.0, 207.0, 81.0], dtype=np.float32)
VENUS_NIGHT_SKY_RGB = np.array([118.0, 89.0, 21.0], dtype=np.float32)
VENUS_DAY_FOG_RGB = np.array([203.0, 147.0, 0.0], dtype=np.float32)
VENUS_AURA_RGB = np.array([255.0, 194.0, 180.0], dtype=np.float32)

ORBIT_POS_Y = 64.0
ORBIT_VAR20 = 400.0 + ORBIT_POS_Y / 2.0
ORBIT_EARTH_Y = -ORBIT_VAR20 / 10.0
ORBIT_EARTH_SCALE = max(100.0 * (0.3 - ORBIT_VAR20 / 10000.0), 0.2)


# this mimics java's 48-bit lcg random generator for star placement
class JavaRandom:

    __slots__ = ("_seed",)
    _MULT = 0x5DEECE66D
    _ADD = 0xB
    _MASK = (1 << 48) - 1

    def __init__(self, seed: int) -> None:
        self._seed = (seed ^ self._MULT) & self._MASK

    def _next(self, bits: int) -> int:
        self._seed = (self._seed * self._MULT + self._ADD) & self._MASK
        return self._seed >> (48 - bits)

    def next_float(self) -> float:
        return self._next(24) / float(1 << 24)

    def next_double(self) -> float:
        return ((self._next(26) << 27) + self._next(27)) / float(1 << 53)


# geometry and rotation math helpers
FACE_AXES = {
    "north": (2, "min", (0, -1), (1, -1)),
    "south": (2, "max", (0, 1), (1, -1)),
    "east": (0, "max", (2, -1), (1, -1)),
    "west": (0, "min", (2, 1), (1, -1)),
    "up": (1, "max", (0, 1), (2, 1)),
    "down": (1, "min", (0, 1), (2, -1)),
}


def norm(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def az_el(az_deg: float, el_deg: float) -> np.ndarray:
    a, e = math.radians(az_deg), math.radians(el_deg)
    return np.array([math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)], dtype=np.float64)


def face_corners(face: str, mn: List[float], mx: List[float]) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    axis, at, (ua, us), (va, vs) = FACE_AXES[face]

    def pt(ue: int, ve: int) -> np.ndarray:
        p = [0.0, 0.0, 0.0]
        p[axis] = mx[axis] if at == "max" else mn[axis]
        p[ua] = mn[ua] if (us > 0) == (ue == 0) else mx[ua]
        p[va] = mn[va] if (vs > 0) == (ve == 0) else mx[va]
        return np.array(p, dtype=np.float64)

    return pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)


def gl_rot_x(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float64)


def gl_rot_y(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]], dtype=np.float64)


def gl_rot_z(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64)


# this rotates a world-space point using bedrock pivot and euler angles
def bedrock_rotate_world(pt: np.ndarray, piv_bed: List[float], rot_bed: List[float]) -> np.ndarray:
    piv_w = np.array([-piv_bed[0], piv_bed[1], piv_bed[2]], dtype=np.float64)
    rx_w, ry_w, rz_w = -rot_bed[0], -rot_bed[1], rot_bed[2]
    M = gl_rot_z(rz_w) @ gl_rot_y(ry_w) @ gl_rot_x(rx_w)
    return piv_w + (pt - piv_w) @ M.T


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# sphere facet data and builder
@dataclass(frozen=True)
class SphereFacet:
    name: str
    bone: str
    face: str
    origin_bed: Tuple[float, float, float]
    size_bed: Tuple[float, float, float]
    cube_rot_bed: Tuple[float, float, float]
    bone_rot_bed: Tuple[float, float, float]
    # atlas tile rect and inner uv rect
    tx0: int
    ty0: int
    tile_w: int
    tile_h: int
    uv_u0: int
    uv_v0: int
    uv_w: int
    uv_h: int
    # world-space quad geometry
    tl: np.ndarray
    tr: np.ndarray
    br: np.ndarray
    bl: np.ndarray
    center: np.ndarray
    n_inward: np.ndarray  # inward unit normal
    d_plane: float        # plane offset dot(tl, n_inward)
    u_vec: np.ndarray
    v_vec: np.ndarray
    u_len2: float
    v_len2: float
    px_rad: float         # radians per atlas pixel


# this finds the tangent quad half-extents for a latitude band
def _compute_band_half_extents(phi_deg: float, half_dphi_deg: float, half_dlon_deg: float) -> Tuple[float, float]:
    phi0 = math.radians(phi_deg)
    n_out = np.array([0.0, math.sin(phi0), -math.cos(phi0)], dtype=np.float64)
    e_u = np.array([1.0, 0.0, 0.0], dtype=np.float64)
    e_up = np.array([0.0, math.cos(phi0), math.sin(phi0)], dtype=np.float64)

    max_x = 0.0
    max_y = 0.0
    for dphi in (-half_dphi_deg, 0.0, half_dphi_deg):
        phi = math.radians(phi_deg + dphi)
        for dlon in (-half_dlon_deg, 0.0, half_dlon_deg):
            lon = math.radians(dlon)
            d = np.array([math.sin(lon) * math.cos(phi), math.sin(phi), -math.cos(lon) * math.cos(phi)], dtype=np.float64)
            t = SPHERE_R / float(np.dot(d, n_out))
            P = d * t
            max_x = max(max_x, abs(float(np.dot(P, e_u))))
            max_y = max(max_y, abs(float(np.dot(P, e_up))))

    # add 5% overlap margin so adjacent quads never show seams
    hw = round(max_x * 1.05, 4)
    hh = round(max_y * 1.05, 4)
    return hw, hh


# this maps a band index to its 128x128 tile coords in the atlas
def _band_slot_xy(idx: int) -> Tuple[int, int]:
    if idx < 224:
        row, col = divmod(idx, 16)
        return col * TILE_BAND, row * TILE_BAND
    rem = idx - 224
    if rem < 10:
        return 768 + rem * TILE_BAND, 14 * TILE_BAND
    return 768 + (rem - 10) * TILE_BAND, 15 * TILE_BAND


# this builds all 242 spherical facets (240 bands plus both polar caps)
def build_sphere_facets() -> List[SphereFacet]:
    facets: List[SphereFacet] = []
    dphi = 180.0 / (N_LAT + 1)
    dlon = 360.0 / N_LON

    # meridian and latitude band quads
    band_idx = 0
    for j in range(N_LON):
        az_deg = round(j * dlon, 4)
        bone_name = f"m{j:02d}"
        bone_rot = (0.0, az_deg, 0.0)
        for i in range(N_LAT):
            phi_deg = round(-90.0 + (i + 1) * dphi, 4)
            hw, hh = _compute_band_half_extents(phi_deg, dphi * 0.5, dlon * 0.5)
            ox = round(-hw, 4)
            oy = round(-hh, 4)
            oz = round(-SPHERE_R, 4)
            sx = round(2.0 * hw, 4)
            sy = round(2.0 * hh, 4)
            sz = 0.0
            cube_rot = (round(-phi_deg, 4), 0.0, 0.0)

            slot_x0, slot_y0 = _band_slot_xy(band_idx)
            band_idx += 1
            # keep texel density evenly square across latitudes
            uv_h = TILE_BAND - 2 * GUTTER
            uv_w = int(round((uv_h * (hw / hh)) / 2.0)) * 2
            uv_w = max(24, min(TILE_BAND - 2 * GUTTER, uv_w))
            pad_left = (TILE_BAND - (uv_w + 2 * GUTTER)) // 2
            tx0 = slot_x0 + pad_left
            ty0 = slot_y0
            tile_w = uv_w + 2 * GUTTER
            tile_h = TILE_BAND
            uv_u0 = tx0 + GUTTER
            uv_v0 = ty0 + GUTTER

            # compute world-space quad corners from the rounded cube coords
            mn_w = [-(ox + sx), oy, oz]
            mx_w = [-ox, oy + sy, oz + sz]
            tl0, tr0, br0, bl0 = face_corners("south", mn_w, mx_w)
            corners = []
            for p in (tl0, tr0, br0, bl0):
                p1 = bedrock_rotate_world(p, [0.0, 0.0, 0.0], list(cube_rot))
                p2 = bedrock_rotate_world(p1, [0.0, 0.0, 0.0], list(bone_rot))
                corners.append(p2)
            tl, tr, br, bl = corners
            center = 0.25 * (tl + tr + br + bl)
            u_vec = tr - tl
            v_vec = bl - tl
            # inward normal points toward origin
            n_in = np.cross(v_vec, u_vec)
            n_in = n_in / np.linalg.norm(n_in)
            if float(np.dot(center, n_in)) > 0.0:
                n_in = -n_in
            d_plane = float(np.dot(tl, n_in))
            ang_span = 2.0 * math.atan(max(hw, hh) / SPHERE_R)
            px_rad = ang_span / float(uv_w)

            facets.append(
                SphereFacet(
                    name=f"band_{j:02d}_{i:02d}",
                    bone=bone_name,
                    face="south",
                    origin_bed=(ox, oy, oz),
                    size_bed=(sx, sy, sz),
                    cube_rot_bed=cube_rot,
                    bone_rot_bed=bone_rot,
                    tx0=tx0,
                    ty0=ty0,
                    tile_w=tile_w,
                    tile_h=tile_h,
                    uv_u0=uv_u0,
                    uv_v0=uv_v0,
                    uv_w=uv_w,
                    uv_h=uv_h,
                    tl=tl,
                    tr=tr,
                    br=br,
                    bl=bl,
                    center=center,
                    n_inward=n_in,
                    d_plane=d_plane,
                    u_vec=u_vec,
                    v_vec=v_vec,
                    u_len2=float(np.dot(u_vec, u_vec)),
                    v_len2=float(np.dot(v_vec, v_vec)),
                    px_rad=px_rad,
                )
            )

    # zenith and nadir polar caps with overlap margin to prevent pinholes
    h_cap = 2.85
    cap_uv_sz = 144
    cap_defs = [
        ("cap_zenith", "down", (-h_cap, SPHERE_R, -h_cap), (round(2 * h_cap, 4), 0.0, round(2 * h_cap, 4)), 0, 1792),
        ("cap_nadir", "up", (-h_cap, -SPHERE_R, -h_cap), (round(2 * h_cap, 4), 0.0, round(2 * h_cap, 4)), 256, 1792),
    ]
    for cname, face, orig, sz, slot_x0, slot_y0 in cap_defs:
        tile_w = cap_uv_sz + 2 * GUTTER
        tile_h = cap_uv_sz + 2 * GUTTER
        tx0 = slot_x0 + (TILE_CAP - tile_w) // 2
        ty0 = slot_y0 + (TILE_CAP - tile_h) // 2
        uv_u0, uv_v0 = tx0 + GUTTER, ty0 + GUTTER
        uv_w, uv_h = cap_uv_sz, cap_uv_sz
        mn_w = [-(orig[0] + sz[0]), orig[1], orig[2]]
        mx_w = [-orig[0], orig[1] + sz[1], orig[2] + sz[2]]
        tl, tr, br, bl = face_corners(face, mn_w, mx_w)
        center = 0.25 * (tl + tr + br + bl)
        u_vec = tr - tl
        v_vec = bl - tl
        n_in = np.array([0.0, -1.0 if face == "down" else 1.0, 0.0], dtype=np.float64)
        d_plane = float(np.dot(tl, n_in))
        ang_span = 2.0 * math.atan(h_cap / SPHERE_R)
        px_rad = ang_span / float(uv_w)
        facets.append(
            SphereFacet(
                name=cname,
                bone="sky",
                face=face,
                origin_bed=orig,
                size_bed=sz,
                cube_rot_bed=(0.0, 0.0, 0.0),
                bone_rot_bed=(0.0, 0.0, 0.0),
                tx0=tx0,
                ty0=ty0,
                tile_w=tile_w,
                tile_h=tile_h,
                uv_u0=uv_u0,
                uv_v0=uv_v0,
                uv_w=uv_w,
                uv_h=uv_h,
                tl=tl,
                tr=tr,
                br=br,
                bl=bl,
                center=center,
                n_inward=n_in,
                d_plane=d_plane,
                u_vec=u_vec,
                v_vec=v_vec,
                u_len2=float(np.dot(u_vec, u_vec)),
                v_len2=float(np.dot(v_vec, v_vec)),
                px_rad=px_rad,
            )
        )

    return facets


# this emits the cosmos_sky_box.geo.json cube geometry
def build_geo_bytes(facets: List[SphereFacet]) -> bytes:
    sky_cubes = []
    meridian_bones: Dict[str, dict] = {}

    for f in facets:
        if f.face in ("up", "down"):
            # flip up/down face uvs 180 deg for bedrock
            uv_entry = {
                "uv": [f.uv_u0 + f.uv_w, f.uv_v0 + f.uv_h],
                "uv_size": [-f.uv_w, -f.uv_h],
            }
        else:
            uv_entry = {
                "uv": [f.uv_u0, f.uv_v0],
                "uv_size": [f.uv_w, f.uv_h],
            }

        cube = {
            "origin": [f.origin_bed[0], f.origin_bed[1], f.origin_bed[2]],
            "size": [f.size_bed[0], f.size_bed[1], f.size_bed[2]],
        }
        if any(abs(v) > 1e-9 for v in f.cube_rot_bed):
            cube["pivot"] = [0, 0, 0]
            cube["rotation"] = [f.cube_rot_bed[0], f.cube_rot_bed[1], f.cube_rot_bed[2]]
        cube["uv"] = {f.face: uv_entry}

        if f.bone == "sky":
            sky_cubes.append(cube)
        else:
            if f.bone not in meridian_bones:
                b = {
                    "name": f.bone,
                    "parent": "sky",
                    "pivot": [0, 0, 0],
                }
                if any(abs(v) > 1e-9 for v in f.bone_rot_bed):
                    b["rotation"] = [f.bone_rot_bed[0], f.bone_rot_bed[1], f.bone_rot_bed[2]]
                b["cubes"] = []
                meridian_bones[f.bone] = b
            meridian_bones[f.bone]["cubes"].append(cube)

    # rotating sun quad sitting just inside the sky sphere
    sun_bone = {
        "name": "sun",
        "parent": "sky",
        "pivot": [0, 0, 0],
        "cubes": [
            {
                "origin": [-5, 13, -5],
                "size": [10, 0, 10],
                "uv": {
                    "down": {
                        "uv": [SUN_X0 + SUN_SIZE, SUN_Y0 + SUN_SIZE],
                        "uv_size": [-SUN_SIZE, -SUN_SIZE],
                    }
                },
            }
        ],
    }

    bones = [{"name": "sky", "pivot": [0, 0, 0], "cubes": sky_cubes}]
    bones.extend(meridian_bones[k] for k in sorted(meridian_bones.keys()))
    bones.append(sun_bone)

    # format one cube per line to keep the geo json compact
    lines = [
        "{",
        '  "format_version": "1.16.0",',
        '  "minecraft:geometry": [',
        "    {",
        '      "description": {',
        '        "identifier": "geometry.cosmos.sky_box",',
        f'        "texture_width": {ATLAS_W},',
        f'        "texture_height": {ATLAS_H},',
        '        "visible_bounds_width": 6400,',
        '        "visible_bounds_height": 6400,',
        '        "visible_bounds_offset": [0, 0, 0]',
        "      },",
        '      "bones": [',
    ]
    for bi, b in enumerate(bones):
        lines.append("        {")
        lines.append(f'          "name": {json.dumps(b["name"])},')
        if "parent" in b:
            lines.append(f'          "parent": {json.dumps(b["parent"])},')
        lines.append(f'          "pivot": {json.dumps(b["pivot"])},')
        if "rotation" in b:
            lines.append(f'          "rotation": {json.dumps(b["rotation"])},')
        lines.append('          "cubes": [')
        cubes = b.get("cubes", [])
        for ci, c in enumerate(cubes):
            comma = "," if ci + 1 < len(cubes) else ""
            lines.append("            " + json.dumps(c, separators=(", ", ": ")) + comma)
        lines.append("          ]")
        b_comma = "," if bi + 1 < len(bones) else ""
        lines.append("        }" + b_comma)
    lines.extend(["      ]", "    }", "  ]", "}", ""])
    return "\n".join(lines).encode("utf-8")


# this builds the skybox scale and sun rotation animation json
def build_anim_bytes() -> bytes:
    scale_expr = (
        f"math.clamp((q.has_property('cosmos:sky_k') ? q.property('cosmos:sky_k') : 8.75)"
        f" * q.client_max_render_distance, {SCALE_MIN:.1f}, {SCALE_MAX:.1f})"
    )
    doc = {
        "format_version": "1.8.0",
        "animations": {
            "animation.cosmos.sky_box.scale": {
                "loop": True,
                "bones": {
                    "sky": {
                        "scale": [scale_expr, scale_expr, scale_expr],
                    },
                    "sun": {
                        "rotation": [0, 0, "q.time_of_day * 360.0"],
                        "scale": [
                            "q.property('cosmos:sky') > 0 ? 1.0 : 0.0",
                            "q.property('cosmos:sky') > 0 ? 1.0 : 0.0",
                            "q.property('cosmos:sky') > 0 ? 1.0 : 0.0",
                        ],
                    },
                },
            }
        },
    }
    return (json.dumps(doc, indent=2) + "\n").encode("utf-8")


# this computes the 3d unit ray direction for every supersampled atlas texel
def sphere_atlas_dirs(facets: List[SphereFacet], ss: int = SS) -> np.ndarray:
    H = ATLAS_H * ss
    W = ATLAS_W * ss
    D = np.full((H, W, 3), np.nan, dtype=np.float32)

    for f in facets:
        tw_ss = f.tile_w * ss
        th_ss = f.tile_h * ss
        x0 = f.tx0 * ss
        y0 = f.ty0 * ss
        # texel center in 1x atlas space
        cx = (np.arange(tw_ss, dtype=np.float64) + 0.5) / float(ss)
        cy = (np.arange(th_ss, dtype=np.float64) + 0.5) / float(ss)
        s_1d = (f.tx0 + cx - float(f.uv_u0)) / float(f.uv_w)
        t_1d = (f.ty0 + cy - float(f.uv_v0)) / float(f.uv_h)
        uu, vv = np.meshgrid(s_1d, t_1d)
        P = f.tl + f.u_vec * uu[..., None] + f.v_vec * vv[..., None]
        D[y0 : y0 + th_ss, x0 : x0 + tw_ss] = norm(P).astype(np.float32)

    return D


# starfield generation and facet splatting
# this generates star directions and sizes from the seed
def generate_java_stars(
    count: int,
    size_base: float,
    size_span: float,
    dist_base: float,
    dist_span: float,
    fixed_dist: float,
    more_stars: bool,
    rot_matrix: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    rng = JavaRandom(JAVA_STAR_SEED)
    pts: List[Tuple[float, float, float]] = []
    angs: List[float] = []

    for _ in range(count):
        v4 = rng.next_float() * 2.0 - 1.0
        v6 = rng.next_float() * 2.0 - 1.0
        v8 = rng.next_float() * 2.0 - 1.0
        v10 = size_base + rng.next_float() * size_span
        v12 = v4 * v4 + v6 * v6 + v8 * v8
        if 0.01 < v12 < 1.0:
            inv = 1.0 / math.sqrt(v12)
            v4 *= inv
            v6 *= inv
            v8 *= inv
            if more_stars:
                px = v4 * (rng.next_double() * dist_span + dist_base)
                py = v6 * (rng.next_double() * dist_span + dist_base)
                pz = v8 * (rng.next_double() * dist_span + dist_base)
            else:
                px = v4 * fixed_dist
                py = v6 * fixed_dist
                pz = v8 * fixed_dist
            _ = rng.next_double()
            dist = math.sqrt(px * px + py * py + pz * pz)
            pts.append((px / dist, py / dist, pz / dist))
            angs.append(v10 / dist)

    dirs = np.array(pts, dtype=np.float64) @ rot_matrix.T
    dirs = norm(dirs)
    return dirs, np.array(angs, dtype=np.float64)


# this splats stars onto all sky facets using 3d chord distance
def splat_stars_seamless(
    rgb: np.ndarray,
    star_emit: np.ndarray,
    D: np.ndarray,
    facets: List[SphereFacet],
    ss: int,
    dirs: np.ndarray,
    ang_radii: np.ndarray,
    brightness_scale: float,
    min_el_deg: Optional[float] = None,
    full_el_deg: Optional[float] = None,
) -> None:
    a_min = float(np.percentile(ang_radii, 5))
    a_max = float(np.percentile(ang_radii, 99.5))
    mag = np.clip((ang_radii - a_min) / max(1e-9, a_max - a_min), 0.0, 1.0)

    idx = np.arange(len(dirs))
    tints = np.ones((len(dirs), 3), dtype=np.float32)
    tints[(idx % 11) == 0] = np.array([0.88, 0.94, 1.00], dtype=np.float32)
    tints[(idx % 17) == 0] = np.array([1.00, 0.95, 0.86], dtype=np.float32)

    peak_val = (58.0 + 197.0 * (mag ** 0.72)) * brightness_scale
    rad_px_at_512 = 0.56 + 0.78 * (mag ** 1.15)
    star_ang = rad_px_at_512 * ((math.pi / 2.0) / 512.0)

    if min_el_deg is not None and full_el_deg is not None:
        el_deg = np.degrees(np.arcsin(np.clip(dirs[:, 1], -1.0, 1.0)))
        el_weight = smoothstep(min_el_deg, full_el_deg, el_deg).astype(np.float32)
    else:
        el_weight = np.ones(len(dirs), dtype=np.float32)

    active_mask = el_weight > 0.005
    if not np.any(active_mask):
        return
    active_idx = np.nonzero(active_mask)[0]
    active_dirs = dirs[active_idx]

    for f in facets:
        tw_ss = f.tile_w * ss
        th_ss = f.tile_h * ss
        x0 = f.tx0 * ss
        y0 = f.ty0 * ss
        c_hat = f.center / np.linalg.norm(f.center)
        # bounding cone around this facet tile
        corners = (f.tl, f.tr, f.br, f.bl)
        min_cos = min(float(np.dot(c / np.linalg.norm(c), c_hat)) for c in corners) - 0.035

        dots = active_dirs @ c_hat
        cand = dots >= min_cos
        if not np.any(cand):
            continue

        sel_local = np.nonzero(cand)[0]
        sel = active_idx[sel_local]
        d_sub = dirs[sel]

        # intersect star rays with the facet plane
        denom = d_sub @ f.n_inward
        ok = denom < -1e-6
        if not np.any(ok):
            continue
        sel = sel[ok]
        d_sub = d_sub[ok]
        t_hit = (f.d_plane / denom[ok])[:, None]
        P = d_sub * t_hit
        rel = P - f.tl[None, :]
        u_q = (rel @ f.u_vec) / f.u_len2
        v_q = (rel @ f.v_vec) / f.v_len2

        # convert quad uv into tile pixel coords
        u_px = (float(f.uv_u0 - f.tx0) + u_q * float(f.uv_w)) * float(ss)
        v_px = (float(f.uv_v0 - f.ty0) + v_q * float(f.uv_h)) * float(ss)

        pad_px = max(4.0, 3.0 * ss)
        in_tile = (u_px >= -pad_px) & (u_px <= tw_ss + pad_px) & (v_px >= -pad_px) & (v_px <= th_ss + pad_px)
        if not np.any(in_tile):
            continue

        sel = sel[in_tile]
        u_px = u_px[in_tile]
        v_px = v_px[in_tile]

        tile_D = D[y0 : y0 + th_ss, x0 : x0 + tw_ss]
        tile_rgb = rgb[y0 : y0 + th_ss, x0 : x0 + tw_ss]
        tile_emit = star_emit[y0 : y0 + th_ss, x0 : x0 + tw_ss]
        px_rad_ss = f.px_rad / float(ss)

        for k in range(len(sel)):
            si = int(sel[k])
            cx_f = float(u_px[k])
            cy_f = float(v_px[k])
            r_ang = float(star_ang[si])
            reach = max(2, int(math.ceil((r_ang * 1.9) / px_rad_ss)) + 1)
            ix0 = max(0, int(math.floor(cx_f)) - reach)
            ix1 = min(tw_ss, int(math.floor(cx_f)) + reach + 1)
            iy0 = max(0, int(math.floor(cy_f)) - reach)
            iy1 = min(th_ss, int(math.floor(cy_f)) + reach + 1)
            if ix0 >= ix1 or iy0 >= iy1:
                continue

            patch_D = tile_D[iy0:iy1, ix0:ix1]
            diff = patch_D - dirs[si].astype(np.float32)
            chord = np.sqrt(np.sum(diff * diff, axis=-1))
            w = np.clip(1.0 - (chord / r_ang) ** 2.2, 0.0, 1.0).astype(np.float32)
            core = np.clip(1.0 - chord / (r_ang * 0.58), 0.0, 1.0).astype(np.float32)
            w = np.clip(w * 0.85 + core * 0.40, 0.0, 1.0)

            amp = float(peak_val[si] * el_weight[si])
            contrib = w * amp
            tile_rgb[iy0:iy1, ix0:ix1] = np.minimum(
                255.0, tile_rgb[iy0:iy1, ix0:ix1] + contrib[..., None] * tints[si]
            )
            e_val = np.where(contrib > 8.0, np.clip(215.0 + (contrib / 255.0) * 40.0, 0.0, 255.0), 0.0)
            tile_emit[iy0:iy1, ix0:ix1] = np.maximum(tile_emit[iy0:iy1, ix0:ix1], e_val)


# textured quad projection for planets, moons, and galaxy
def load_rgba(path: Path) -> np.ndarray:
    if not path.exists():
        raise FileNotFoundError(f"Missing original Java Galacticraft texture: {path}")
    return np.asarray(Image.open(path).convert("RGBA"), dtype=np.float32)


# this projects a 3d textured quad onto the sky atlas rays
def project_java_quad(
    rgb: np.ndarray,
    body_emit: np.ndarray,
    D: np.ndarray,
    tex_rgba: np.ndarray,
    v00: np.ndarray,
    v10: np.ndarray,
    v11: np.ndarray,
    v01: np.ndarray,
    mode: str = "opaque",
    nearest: bool = True,
    tint: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    alpha_scale: float = 1.0,
    emit_floor: float = 195.0,
    emit_ceil: float = 245.0,
) -> None:
    u_vec = v10 - v00
    v_vec = v01 - v00
    u_len2 = float(np.dot(u_vec, u_vec))
    v_len2 = float(np.dot(v_vec, v_vec))
    n_vec = np.cross(u_vec, v_vec)
    n_hat = n_vec / np.linalg.norm(n_vec)
    d_plane = float(np.dot(v00, n_hat))

    center = 0.25 * (v00 + v10 + v11 + v01)
    c_hat = (center / np.linalg.norm(center)).astype(np.float32)
    corners = [v00, v10, v11, v01]
    min_cos = min(float(np.dot(c / np.linalg.norm(c), center / np.linalg.norm(center))) for c in corners) - 0.02

    valid_d = ~np.isnan(D[..., 0])
    dot_c = np.where(valid_d, D[..., 0] * c_hat[0] + D[..., 1] * c_hat[1] + D[..., 2] * c_hat[2], -2.0)
    cand = valid_d & (dot_c >= min_cos)
    if not np.any(cand):
        return

    ys, xs = np.nonzero(cand)
    rays = D[ys, xs].astype(np.float64)
    denom = rays @ n_hat
    with np.errstate(divide="ignore", invalid="ignore"):
        t = d_plane / denom
    ok = (t > 0.0) & np.isfinite(t)
    if not np.any(ok):
        return

    ys, xs, rays, t = ys[ok], xs[ok], rays[ok], t[ok]
    P = rays * t[:, None]
    rel = P - v00[None, :]
    u = (rel @ u_vec) / u_len2
    v = (rel @ v_vec) / v_len2

    hit = (u >= 0.0) & (u < 1.0) & (v >= 0.0) & (v < 1.0)
    if not np.any(hit):
        return

    ys, xs, u, v = ys[hit], xs[hit], u[hit], v[hit]
    th, tw = tex_rgba.shape[:2]

    if nearest:
        tx = np.clip(np.floor(u * tw).astype(np.int32), 0, tw - 1)
        ty = np.clip(np.floor(v * th).astype(np.int32), 0, th - 1)
        sample = tex_rgba[ty, tx]
    else:
        fx = np.clip(u * tw - 0.5, 0.0, tw - 1.0001)
        fy = np.clip(v * th - 0.5, 0.0, th - 1.0001)
        x0 = np.floor(fx).astype(np.int32)
        y0 = np.floor(fy).astype(np.int32)
        x1 = np.minimum(x0 + 1, tw - 1)
        y1 = np.minimum(y0 + 1, th - 1)
        wx = (fx - x0)[:, None]
        wy = (fy - y0)[:, None]
        sample = (
            tex_rgba[y0, x0] * (1.0 - wx) * (1.0 - wy)
            + tex_rgba[y0, x1] * wx * (1.0 - wy)
            + tex_rgba[y1, x0] * (1.0 - wx) * wy
            + tex_rgba[y1, x1] * wx * wy
        )

    tint_arr = np.array(tint, dtype=np.float32)
    src_rgb = np.clip(sample[:, :3] * tint_arr, 0.0, 255.0)
    src_a = np.clip((sample[:, 3] / 255.0) * alpha_scale, 0.0, 1.0)
    lum = src_rgb[:, 0] * 0.299 + src_rgb[:, 1] * 0.587 + src_rgb[:, 2] * 0.114

    if mode == "additive":
        add_rgb = src_rgb * src_a[:, None]
        rgb[ys, xs] = np.minimum(255.0, rgb[ys, xs] + add_rgb)
        glow_e = np.where(
            lum * src_a > 6.0,
            np.clip(emit_floor + (lum * src_a / 255.0) * (emit_ceil - emit_floor), 0.0, 255.0),
            0.0,
        )
        body_emit[ys, xs] = np.maximum(body_emit[ys, xs], glow_e)
    else:
        dst = rgb[ys, xs]
        rgb[ys, xs] = dst * (1.0 - src_a[:, None]) + src_rgb * src_a[:, None]
        e_val = np.clip(emit_floor + (lum / 255.0) * (emit_ceil - emit_floor), 0.0, 255.0)
        body_emit[ys, xs] = np.where(src_a > 0.5, e_val, np.maximum(body_emit[ys, xs], e_val * src_a))


# this builds a billboard quad at the given azimuth and elevation
def make_tangent_quad(
    az_deg: float, el_deg: float, half_size_at_100: float, roll_deg: float = 0.0
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    fwd = az_el(az_deg, el_deg)
    up_ref = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    rt = np.cross(fwd, up_ref)
    if np.linalg.norm(rt) < 1e-6:
        rt = np.array([1.0, 0.0, 0.0], dtype=np.float64)
    rt = rt / np.linalg.norm(rt)
    up = np.cross(rt, fwd)
    up = up / np.linalg.norm(up)

    if abs(roll_deg) > 1e-6:
        r = math.radians(roll_deg)
        c, s = math.cos(r), math.sin(r)
        rt, up = rt * c + up * s, -rt * s + up * c

    center = fwd * 100.0
    s = half_size_at_100
    v00 = center - rt * s + up * s
    v10 = center + rt * s + up * s
    v11 = center + rt * s - up * s
    v01 = center - rt * s - up * s
    return v00, v10, v11, v01


# this builds the transformed earth billboard quad
def java_earth_quad_transformed(
    half_size: float, rot_mat: np.ndarray
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    s = half_size
    v00 = rot_mat @ np.array([-s, -100.0, -s], dtype=np.float64)
    v10 = rot_mat @ np.array([s, -100.0, -s], dtype=np.float64)
    v11 = rot_mat @ np.array([s, -100.0, s], dtype=np.float64)
    v01 = rot_mat @ np.array([-s, -100.0, s], dtype=np.float64)
    return v00, v10, v11, v01


# this builds the 256x256 sun sprite and emissive mask
def build_java_sun_sprite(
    src_tex: np.ndarray,
    core_half_tan: float,
    corona_rgb: Tuple[float, float, float],
    diffused_overcast: bool = False,
) -> Tuple[np.ndarray, np.ndarray]:
    s = SUN_SIZE
    c = s / 2.0
    yy, xx = np.meshgrid(np.arange(s, dtype=np.float32), np.arange(s, dtype=np.float32), indexing="ij")
    dx = xx - c + 0.5
    dy = yy - c + 0.5
    r = np.hypot(dx, dy)
    ax = np.abs(dx)
    ay = np.abs(dy)
    cheb = np.maximum(ax, ay)

    core_8x8 = src_tex[12:20, 12:20, :3].copy()
    half_core = float(np.clip(core_half_tan * SUN_PX_PER_TAN, 10.0, 56.0))
    cor_col = np.array(corona_rgb, dtype=np.float32)
    white = np.array([255.0, 255.0, 255.0], dtype=np.float32)

    out_rgba = np.zeros((s, s, 4), dtype=np.float32)
    out_emit = np.zeros((s, s), dtype=np.float32)

    if diffused_overcast:
        r_disc = half_core * 1.15
        theta = np.arctan2(dy, dx)
        oct_mod = 1.0 + 0.055 * np.cos(theta * 8.0)
        r_outer = r_disc * 1.52 * oct_mod
        in_sun = (r <= r_outer) & (cheb <= (c - 10.0))

        u = np.clip((dx / (r_disc * 2.0)) + 0.5, 0.0, 0.9999)
        v = np.clip((dy / (r_disc * 2.0)) + 0.5, 0.0, 0.9999)
        fx = np.clip(u * 8.0 - 0.5, 0.0, 6.9999)
        fy = np.clip(v * 8.0 - 0.5, 0.0, 6.9999)
        x0 = np.floor(fx).astype(np.int32)
        y0 = np.floor(fy).astype(np.int32)
        wx = (fx - x0)[..., None]
        wy = (fy - y0)[..., None]
        tex_col = (
            core_8x8[y0, x0] * (1.0 - wx) * (1.0 - wy)
            + core_8x8[y0, x0 + 1] * wx * (1.0 - wy)
            + core_8x8[y0 + 1, x0] * (1.0 - wx) * wy
            + core_8x8[y0 + 1, x0 + 1] * wx * wy
        )
        t_rad = np.clip(r / np.maximum(1.0, r_outer), 0.0, 1.0)[..., None]
        glow_col = white * (1.0 - t_rad * 0.62) + cor_col * (t_rad * 0.62)
        final_col = np.clip(tex_col * 0.28 + glow_col * 0.72 + 12.0, 215.0, 255.0)
        rim_t = np.clip((r - r_disc * 0.50) / np.maximum(1.0, r_outer - r_disc * 0.50), 0.0, 1.0)[..., None]
        final_col = final_col * (1.0 - rim_t * 0.50) + np.clip(cor_col * 1.05, 0.0, 255.0) * (rim_t * 0.50)

        out_rgba[in_sun, :3] = np.clip(final_col[in_sun], 0.0, 255.0)
        out_rgba[in_sun, 3] = 255.0
        out_emit[in_sun] = np.where(r[in_sun] <= r_disc * 0.8, 255.0, 240.0)
    else:
        core_6x6 = src_tex[13:19, 13:19, :3].copy()
        edge_rgb = core_6x6[0, 0]
        in_core = (ax <= half_core) & (ay <= half_core)

        u = np.clip((dx / (2.0 * half_core)) + 0.5, 0.0, 0.9999)
        v = np.clip((dy / (2.0 * half_core)) + 0.5, 0.0, 0.9999)
        tx = np.clip(np.floor(u * 6.0).astype(np.int32), 0, 5)
        ty = np.clip(np.floor(v * 6.0).astype(np.int32), 0, 5)
        core_rgb = core_6x6[ty, tx]

        rim_pad = max(2.2, half_core * 0.18)
        in_rim = (cheb <= half_core + rim_pad) & (r <= (half_core + rim_pad) * 1.24)

        ray_len = min(c - 12.0, half_core * 2.45)
        card_w = np.maximum(
            1.1, (half_core * 0.22) * np.exp(-np.maximum(0.0, r - half_core) / max(6.0, half_core * 0.70))
        )
        card_hit = ((ax <= card_w) | (ay <= card_w)) & (r <= ray_len)

        diag1 = np.abs(dx - dy) * 0.70710678
        diag2 = np.abs(dx + dy) * 0.70710678
        diag_len = min(c - 14.0, half_core * 1.78)
        diag_w = np.maximum(
            0.9, (half_core * 0.14) * np.exp(-np.maximum(0.0, r - half_core) / max(5.0, half_core * 0.52))
        )
        diag_hit = ((diag1 <= diag_w) | (diag2 <= diag_w)) & (r <= diag_len)

        in_corona = (in_rim | card_hit | diag_hit) & (~in_core) & (cheb <= (c - 10.0))

        t_cor = np.clip((r - half_core) / max(1.0, ray_len - half_core), 0.0, 1.0)[..., None]
        cor_start = edge_rgb * 0.94
        cor_end = np.clip(cor_col * 0.86, 185.0, 240.0)
        cor_pix = cor_start * (1.0 - t_cor) + cor_end * t_cor

        out_rgba[in_corona, :3] = np.clip(cor_pix[in_corona], 185.0, 255.0)
        out_rgba[in_corona, 3] = 255.0
        out_emit[in_corona] = 242.0

        out_rgba[in_core, :3] = np.clip(core_rgb[in_core], 0.0, 255.0)
        out_rgba[in_core, 3] = 255.0
        out_emit[in_core] = 255.0

    return out_rgba, out_emit


# this computes seamless 3d cloud noise for venus
def venus_cloud_noise(D: np.ndarray) -> np.ndarray:
    x, y, z = D[..., 0], D[..., 1], D[..., 2]
    u = x * 0.819 + z * 0.574
    v = -x * 0.574 + z * 0.819
    n1 = np.sin(u * 4.2 + y * 9.5) * np.cos(v * 3.8 - y * 7.2)
    n2 = np.sin((u * 8.7 - v * 6.3) + y * 16.0 + n1 * 1.4) * 0.55
    n3 = np.cos((u * 14.1 + v * 11.9) - y * 24.0 + n2 * 1.1) * 0.30
    n4 = np.sin((u * 23.0 - v * 19.5) + y * 36.0) * 0.15
    raw = (n1 + n2 + n3 + n4) / 2.0
    return np.clip(0.5 + 0.5 * raw, 0.0, 1.0).astype(np.float32)


# 2x downsampling and mers texture builders
def downsample_2x(arr: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    oh, ow = h // SS, w // SS
    if arr.ndim == 3:
        return arr.reshape(oh, SS, ow, SS, arr.shape[2]).mean(axis=(1, 3))
    return arr.reshape(oh, SS, ow, SS).mean(axis=(1, 3))


def downsample_2x_max(arr: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    oh, ow = h // SS, w // SS
    return arr.reshape(oh, SS, ow, SS).max(axis=(1, 3))


# this builds the mers pbr map (metalness 0, emissive in g, roughness 255, subsurface 0)
def build_mers(
    color_rgba: np.ndarray,
    extra_emit: np.ndarray,
    atmospheric: bool,
) -> np.ndarray:
    h, w = color_rgba.shape[:2]
    rgb = color_rgba[..., :3]
    alpha = color_rgba[..., 3]
    opaque = alpha > 0.5
    lum = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114

    if atmospheric:
        base_g = np.clip(145.0 + (lum / 255.0) * 103.0, 140.0, 248.0)
        g_f = np.maximum(base_g, extra_emit)
    else:
        bg_g = np.clip((lum / 255.0) * 12.0, 0.0, 12.0)
        g_f = np.maximum(bg_g, extra_emit)

    r = np.zeros((h, w), dtype=np.uint8)
    g = np.where(opaque, np.clip(np.round(g_f), 0, 255), 0).astype(np.uint8)
    b = np.full((h, w), 255, dtype=np.uint8)
    a = np.zeros((h, w), dtype=np.uint8)
    return np.stack([r, g, b, a], axis=-1)


# this downsamples the sky atlas, pastes the sun, and generates the mers map
def finalize_atlas(
    rgb_ss: np.ndarray,
    emit_ss: np.ndarray,
    D_ss: np.ndarray,
    sun_rgba: np.ndarray,
    sun_emit: np.ndarray,
    atmospheric: bool,
) -> Tuple[np.ndarray, np.ndarray]:
    rgb = downsample_2x(rgb_ss)
    extra_emit = downsample_2x_max(emit_ss)
    valid_1x = ~np.isnan(D_ss[::SS, ::SS, 0])

    rgba = np.zeros((ATLAS_H, ATLAS_W, 4), dtype=np.float32)
    rgba[valid_1x, :3] = np.clip(rgb[valid_1x], 0.0, 255.0)
    rgba[valid_1x, 3] = 255.0
    extra_emit[~valid_1x] = 0.0

    # clear sun and unused slots before pasting the sun sprite
    rgba[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE] = 0.0
    extra_emit[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE] = 0.0
    rgba[UNUSED_Y0 : UNUSED_Y0 + UNUSED_H, UNUSED_X0 : UNUSED_X0 + UNUSED_W] = 0.0
    extra_emit[UNUSED_Y0 : UNUSED_Y0 + UNUSED_H, UNUSED_X0 : UNUSED_X0 + UNUSED_W] = 0.0

    rgba[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE] = sun_rgba
    extra_emit[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE] = sun_emit

    color_u8 = np.clip(np.round(rgba), 0, 255).astype(np.uint8)
    mers_u8 = build_mers(rgba, extra_emit, atmospheric=atmospheric)
    return color_u8, mers_u8


# per-dimension sky renderers
def load_java_textures() -> Dict[str, np.ndarray]:
    return {
        "earth": load_rgba(GC_CORE_TEX / "celestialbodies" / "earth.png"),
        "moon": load_rgba(GC_CORE_TEX / "celestialbodies" / "moon.png"),
        "mars": load_rgba(GC_CORE_TEX / "celestialbodies" / "mars.png"),
        "asteroid": load_rgba(GC_CORE_TEX / "celestialbodies" / "asteroid.png"),
        "orbitalsun": load_rgba(GC_CORE_TEX / "planets" / "orbitalsun.png"),
        "atmosphericsun": load_rgba(GC_CORE_TEX / "planets" / "atmosphericsun.png"),
        "galaxy": load_rgba(GC_PLANETS_TEX / "planets" / "galaxy.png"),
    }


# this renders the moon sky atlas
def render_moon(
    D_ss: np.ndarray, facets: List[SphereFacet], tex: Dict[str, np.ndarray]
) -> Tuple[np.ndarray, np.ndarray]:
    rgb = np.zeros((ATLAS_H * SS, ATLAS_W * SS, 3), dtype=np.float32)
    emit = np.zeros((ATLAS_H * SS, ATLAS_W * SS), dtype=np.float32)

    star_rot = gl_rot_y(-90.0) @ gl_rot_y(-19.0)
    s_dirs, s_angs = generate_java_stars(
        count=20000 if JAVA_MORE_STARS else 6000,
        size_base=0.15,
        size_span=0.10,
        dist_base=150.0,
        dist_span=100.0,
        fixed_dist=100.0,
        more_stars=JAVA_MORE_STARS,
        rot_matrix=star_rot,
    )
    splat_stars_seamless(rgb, emit, D_ss, facets, SS, s_dirs, s_angs, brightness_scale=0.98)

    v00, v10, v11, v01 = java_earth_quad_transformed(10.0, gl_rot_x(200.0))
    project_java_quad(
        rgb, emit, D_ss, tex["earth"], v00, v10, v11, v01,
        mode="opaque", nearest=True, emit_floor=200.0, emit_ceil=245.0,
    )

    sun_rgba, sun_emit = build_java_sun_sprite(
        tex["orbitalsun"],
        core_half_tan=(20.0 / 3.5) / 100.0,
        corona_rgb=(255.0, 240.0, 252.0),
        diffused_overcast=False,
    )
    return finalize_atlas(rgb, emit, D_ss, sun_rgba, sun_emit, atmospheric=False)


# this renders the mars sky atlas
def render_mars(
    D_ss: np.ndarray, facets: List[SphereFacet], tex: Dict[str, np.ndarray]
) -> Tuple[np.ndarray, np.ndarray]:
    rgb = np.zeros((ATLAS_H * SS, ATLAS_W * SS, 3), dtype=np.float32)
    emit = np.zeros((ATLAS_H * SS, ATLAS_W * SS), dtype=np.float32)

    valid = ~np.isnan(D_ss[..., 0])
    dy = np.where(valid, np.clip(D_ss[..., 1], -1.0, 1.0), 0.0)
    t_haze = np.power(np.clip(1.0 - np.maximum(0.0, dy), 0.0, 1.0), 2.15)[..., None]
    upper = MARS_SKY_RGB * (1.0 - t_haze) + MARS_FOG_RGB * t_haze
    nadir_rgb = np.array([82.0, 46.0, 26.0], dtype=np.float32)
    t_down = np.power(np.clip(-np.minimum(0.0, dy), 0.0, 1.0), 0.72)[..., None]
    lower = MARS_FOG_RGB * (1.0 - t_down) + nadir_rgb * t_down
    sky_bg = np.where((dy >= 0.0)[..., None], upper, lower)
    rgb[valid] = sky_bg[valid]

    star_rot = gl_rot_y(-90.0) @ gl_rot_y(-19.0)
    s_dirs, s_angs = generate_java_stars(
        count=35000 if JAVA_MORE_STARS else 6000,
        size_base=0.15,
        size_span=0.10,
        dist_base=130.0,
        dist_span=150.0,
        fixed_dist=100.0,
        more_stars=JAVA_MORE_STARS,
        rot_matrix=star_rot,
    )
    splat_stars_seamless(
        rgb, emit, D_ss, facets, SS, s_dirs, s_angs,
        brightness_scale=0.44, min_el_deg=10.0, full_el_deg=44.0,
    )

    earth_rot = gl_rot_y(-90.0) @ gl_rot_z(40.0) @ gl_rot_x(200.0)
    v00, v10, v11, v01 = java_earth_quad_transformed(1.8, earth_rot)
    project_java_quad(
        rgb, emit, D_ss, tex["earth"], v00, v10, v11, v01,
        mode="opaque", nearest=True, tint=(0.96, 0.98, 1.0), emit_floor=205.0, emit_ceil=245.0,
    )

    phobos_tex = tex["asteroid"].copy()
    ast_lum = phobos_tex[..., 0] * 0.299 + phobos_tex[..., 1] * 0.587 + phobos_tex[..., 2] * 0.114
    ast_norm = np.clip((ast_lum - 16.0) / 38.0, 0.0, 1.0)
    phobos_tex[..., 0] = np.clip(142.0 + ast_norm * 98.0, 0.0, 255.0)
    phobos_tex[..., 1] = np.clip(134.0 + ast_norm * 92.0, 0.0, 255.0)
    phobos_tex[..., 2] = np.clip(126.0 + ast_norm * 86.0, 0.0, 255.0)
    p00, p10, p11, p01 = make_tangent_quad(az_deg=198.0, el_deg=34.0, half_size_at_100=1.85, roll_deg=18.0)
    project_java_quad(
        rgb, emit, D_ss, phobos_tex, p00, p10, p11, p01,
        mode="opaque", nearest=True, tint=(1.0, 0.98, 0.95), emit_floor=190.0, emit_ceil=232.0,
    )
    d00, d10, d11, d01 = make_tangent_quad(az_deg=22.0, el_deg=54.0, half_size_at_100=1.05, roll_deg=-35.0)
    project_java_quad(
        rgb, emit, D_ss, phobos_tex, d00, d10, d11, d01,
        mode="opaque", nearest=True, tint=(1.0, 0.98, 0.95), emit_floor=190.0, emit_ceil=232.0,
    )

    sun_rgba, sun_emit = build_java_sun_sprite(
        tex["atmosphericsun"],
        core_half_tan=(MARS_SUN_SIZE / 3.5) / 100.0,
        corona_rgb=(255.0, 214.0, 162.0),
        diffused_overcast=False,
    )
    return finalize_atlas(rgb, emit, D_ss, sun_rgba, sun_emit, atmospheric=True)


# this renders the venus sky atlas
def render_venus(
    D_ss: np.ndarray, facets: List[SphereFacet], tex: Dict[str, np.ndarray]
) -> Tuple[np.ndarray, np.ndarray]:
    del facets
    rgb = np.zeros((ATLAS_H * SS, ATLAS_W * SS, 3), dtype=np.float32)
    emit = np.zeros((ATLAS_H * SS, ATLAS_W * SS), dtype=np.float32)

    valid = ~np.isnan(D_ss[..., 0])
    D_safe = np.where(valid[..., None], D_ss, 0.0)
    dy = np.clip(D_safe[..., 1], -1.0, 1.0)

    t_haze = np.power(np.clip(1.0 - np.maximum(0.0, dy), 0.0, 1.0), 1.75)[..., None]
    upper = VENUS_DAY_SKY_RGB * (1.0 - t_haze) + VENUS_DAY_FOG_RGB * t_haze

    nadir_rgb = np.array([96.0, 70.0, 16.0], dtype=np.float32)
    t_down = np.power(np.clip(-np.minimum(0.0, dy), 0.0, 1.0), 0.68)[..., None]
    lower = VENUS_DAY_FOG_RGB * (1.0 - t_down) + nadir_rgb * t_down
    base_bg = np.where((dy >= 0.0)[..., None], upper, lower)

    clouds = venus_cloud_noise(D_safe)
    band_amp = smoothstep(-0.08, 0.25, dy) * 0.16
    bright_sulfur = np.array([255.0, 224.0, 118.0], dtype=np.float32)
    dense_acid = np.array([188.0, 134.0, 18.0], dtype=np.float32)
    cloud_tint = dense_acid * (1.0 - clouds[..., None]) + bright_sulfur * clouds[..., None]
    sky_bg = base_bg * (1.0 - band_amp[..., None]) + cloud_tint * band_amp[..., None]
    rgb[valid] = np.clip(sky_bg[valid], 0.0, 255.0)

    sun_rgba, sun_emit = build_java_sun_sprite(
        tex["atmosphericsun"],
        core_half_tan=(VENUS_SUN_SIZE / 3.5) / 100.0,
        corona_rgb=(255.0, 216.0, 118.0),
        diffused_overcast=True,
    )
    return finalize_atlas(rgb, emit, D_ss, sun_rgba, sun_emit, atmospheric=True)


# this renders the asteroids sky atlas
def render_asteroids(
    D_ss: np.ndarray, facets: List[SphereFacet], tex: Dict[str, np.ndarray]
) -> Tuple[np.ndarray, np.ndarray]:
    rgb = np.zeros((ATLAS_H * SS, ATLAS_W * SS, 3), dtype=np.float32)
    emit = np.zeros((ATLAS_H * SS, ATLAS_W * SS), dtype=np.float32)

    s_dirs, s_angs = generate_java_stars(
        count=35000 if JAVA_MORE_STARS else 6000,
        size_base=0.08,
        size_span=0.07,
        dist_base=65.0,
        dist_span=75.0,
        fixed_dist=80.0,
        more_stars=JAVA_MORE_STARS,
        rot_matrix=np.eye(3, dtype=np.float64),
    )
    splat_stars_seamless(rgb, emit, D_ss, facets, SS, s_dirs, s_angs, brightness_scale=0.84)

    g00, g10, g11, g01 = make_tangent_quad(az_deg=32.0, el_deg=50.0, half_size_at_100=20.0, roll_deg=-24.0)
    project_java_quad(
        rgb, emit, D_ss, tex["galaxy"], g00, g10, g11, g01,
        mode="additive", nearest=False, tint=(0.72, 0.76, 0.90), alpha_scale=0.72,
        emit_floor=65.0, emit_ceil=195.0,
    )

    earth_rot = gl_rot_z(40.0) @ gl_rot_x(200.0)
    v00, v10, v11, v01 = java_earth_quad_transformed(1.65, earth_rot)
    project_java_quad(
        rgb, emit, D_ss, tex["earth"], v00, v10, v11, v01,
        mode="opaque", nearest=True, emit_floor=200.0, emit_ceil=245.0,
    )

    m00, m10, m11, m01 = make_tangent_quad(az_deg=152.0, el_deg=26.0, half_size_at_100=1.2, roll_deg=0.0)
    project_java_quad(
        rgb, emit, D_ss, tex["mars"], m00, m10, m11, m01,
        mode="opaque", nearest=True, emit_floor=190.0, emit_ceil=230.0,
    )
    ast_lit = tex["asteroid"].copy()
    ast_lit[..., :3] = np.clip(ast_lit[..., :3] * 2.1 + 36.0, 0.0, 255.0)
    for az, el, sz, rl in [
        (338.0, -16.0, 1.55, 22.0),
        (118.0, -24.0, 1.25, -40.0),
        (206.0, 14.0, 1.10, 65.0),
    ]:
        a00, a10, a11, a01 = make_tangent_quad(az_deg=az, el_deg=el, half_size_at_100=sz, roll_deg=rl)
        project_java_quad(
            rgb, emit, D_ss, ast_lit, a00, a10, a11, a01,
            mode="opaque", nearest=True, tint=(0.88, 0.85, 0.82), emit_floor=140.0, emit_ceil=190.0,
        )

    sun_rgba, sun_emit = build_java_sun_sprite(
        tex["orbitalsun"],
        core_half_tan=(ASTEROIDS_SUN_SIZE / 4.2) / 90.0,
        corona_rgb=(242.0, 246.0, 255.0),
        diffused_overcast=False,
    )
    return finalize_atlas(rgb, emit, D_ss, sun_rgba, sun_emit, atmospheric=False)


# this renders the orbital space station sky atlas
def render_space_stations(
    D_ss: np.ndarray, facets: List[SphereFacet], tex: Dict[str, np.ndarray]
) -> Tuple[np.ndarray, np.ndarray]:
    rgb = np.zeros((ATLAS_H * SS, ATLAS_W * SS, 3), dtype=np.float32)
    emit = np.zeros((ATLAS_H * SS, ATLAS_W * SS), dtype=np.float32)

    s_dirs, s_angs = generate_java_stars(
        count=20000 if JAVA_MORE_STARS else 6000,
        size_base=0.07,
        size_span=0.06,
        dist_base=75.0,
        dist_span=50.0,
        fixed_dist=50.0,
        more_stars=JAVA_MORE_STARS,
        rot_matrix=gl_rot_y(-90.0),
    )
    splat_stars_seamless(rgb, emit, D_ss, facets, SS, s_dirs, s_angs, brightness_scale=0.92)

    s_e = ORBIT_EARTH_SCALE
    y_e = ORBIT_EARTH_Y
    e00 = np.array([-s_e, y_e, -s_e], dtype=np.float64)
    e10 = np.array([s_e, y_e, -s_e], dtype=np.float64)
    e11 = np.array([s_e, y_e, s_e], dtype=np.float64)
    e01 = np.array([-s_e, y_e, s_e], dtype=np.float64)
    project_java_quad(
        rgb, emit, D_ss, tex["earth"], e00, e10, e11, e01,
        mode="opaque", nearest=True, tint=(0.78, 0.80, 0.84), emit_floor=190.0, emit_ceil=240.0,
    )

    m00, m10, m11, m01 = make_tangent_quad(az_deg=15.0, el_deg=38.0, half_size_at_100=11.3, roll_deg=0.0)
    project_java_quad(
        rgb, emit, D_ss, tex["moon"], m00, m10, m11, m01,
        mode="opaque", nearest=True, emit_floor=205.0, emit_ceil=248.0,
    )

    sun_rgba, sun_emit = build_java_sun_sprite(
        tex["orbitalsun"],
        core_half_tan=8.0 / 100.0,
        corona_rgb=(255.0, 244.0, 255.0),
        diffused_overcast=False,
    )
    return finalize_atlas(rgb, emit, D_ss, sun_rgba, sun_emit, atmospheric=False)


RENDERERS = {
    "moon": render_moon,
    "mars": render_mars,
    "venus": render_venus,
    "asteroids": render_asteroids,
    "space_stations": render_space_stations,
}


# png encoding, texture sets, and atlas checks
def encode_png_bytes(arr_u8: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr_u8, "RGBA").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def make_texture_set_bytes(name: str) -> bytes:
    obj = {
        "format_version": "1.21.30",
        "minecraft:texture_set": {
            "color": name,
            "metalness_emissive_roughness_subsurface": f"{name}_mers",
        },
    }
    return (json.dumps(obj, indent=2) + "\n").encode("utf-8")


def audit_sky_arrays(name: str, color_u8: np.ndarray, mers_u8: np.ndarray) -> List[str]:
    errs: List[str] = []
    if color_u8.shape != (ATLAS_H, ATLAS_W, 4):
        errs.append(f"{name}.png wrong shape: {color_u8.shape}, want {(ATLAS_H, ATLAS_W, 4)}")
    if mers_u8.shape != (ATLAS_H, ATLAS_W, 4):
        errs.append(f"{name}_mers.png wrong shape: {mers_u8.shape}, want {(ATLAS_H, ATLAS_W, 4)}")

    unused = color_u8[UNUSED_Y0 : UNUSED_Y0 + UNUSED_H, UNUSED_X0 : UNUSED_X0 + UNUSED_W]
    if np.any(unused != 0):
        errs.append(f"{name}.png unused region is not pure RGBA(0,0,0,0)")

    sun_rect = color_u8[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE]
    sun_mers = mers_u8[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE]
    sun_opaq = sun_rect[..., 3] == 255
    sun_trans = sun_rect[..., 3] == 0
    if not np.all(sun_opaq | sun_trans):
        errs.append(f"{name}.png sun quad has non-binary alpha (must be 0 or 255 for entity_alphatest)")
    if int(sun_opaq.sum()) < 200:
        errs.append(f"{name}.png sun quad has too few opaque pixels ({int(sun_opaq.sum())})")
    if int(sun_trans.sum()) < 10000:
        errs.append(f"{name}.png sun quad lacks transparent surround")
    if int(sun_mers[sun_opaq, 1].max()) != 255:
        errs.append(f"{name}_mers.png sun core emissive max != 255")

    r, g, b, a = mers_u8[..., 0], mers_u8[..., 1], mers_u8[..., 2], mers_u8[..., 3]
    if int(r.max()) != 0:
        errs.append(f"{name}_mers.png R (Metalness) must be 0 everywhere, max={int(r.max())}")
    if int(b.min()) != 255 or int(b.max()) != 255:
        errs.append(f"{name}_mers.png B (Roughness) must be 255 everywhere, range=[{int(b.min())},{int(b.max())}]")
    if int(a.max()) != 0:
        errs.append(f"{name}_mers.png A (Subsurface) must be 0 everywhere, max={int(a.max())}")
    trans_mask = color_u8[..., 3] == 0
    if np.any(g[trans_mask] != 0):
        errs.append(f"{name}_mers.png G (Emissive) must be 0 where alpha==0")
    if name in ATMOSPHERIC_SKIES:
        opaq_sky = color_u8[..., 3] == 255
        opaq_sky[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE] = False
        min_g = int(g[opaq_sky].min())
        if min_g < 140:
            errs.append(f"{name}_mers.png atmospheric G floor {min_g} < 140")
    return errs


# read-back geometry check and preview raycaster
# this reads cosmos_sky_box.geo.json back from disk and decodes all sky quads
def load_geo_sky_quads(geo_path: Path):
    raw_text = geo_path.read_text(encoding="utf-8")
    if '"poly_mesh"' in raw_text:
        raise ValueError(f"{geo_path} contains forbidden 'poly_mesh' key!")
    doc = json.loads(raw_text)
    if doc.get("format_version") != "1.16.0":
        raise ValueError(f"{geo_path} format_version must be 1.16.0, got {doc.get('format_version')}")
    g = doc["minecraft:geometry"][0]
    tw = float(g["description"]["texture_width"])
    th = float(g["description"]["texture_height"])
    bones = g["bones"]
    by_name = {b["name"]: b for b in bones}

    def bone_chain(bname: str) -> List[dict]:
        out = []
        cur = by_name.get(bname)
        while cur is not None:
            out.append(cur)
            p = cur.get("parent")
            cur = by_name.get(p) if p else None
        return out

    quads = []
    sun_max_r = 0.0
    for b in bones:
        bname = b["name"]
        chain = bone_chain(bname)
        for c in b.get("cubes", []):
            if "name" in c:
                raise ValueError(f"Forbidden cube.name in {geo_path} bone {bname}")
            o, s = c["origin"], c["size"]
            mn = [-(o[0] + s[0]), o[1], o[2]]
            mx = [-o[0], o[1] + s[1], o[2] + s[2]]
            for face, f_uv in c["uv"].items():
                tl, tr, br, bl = face_corners(face, mn, mx)
                pts = [tl, tr, br, bl]
                # local face normal before rotation
                axis, at = FACE_AXES[face][:2]
                n_loc = np.zeros(3, dtype=np.float64)
                n_loc[axis] = 1.0 if at == "max" else -1.0
                n_tip = tl + n_loc

                if c.get("rotation"):
                    piv = c.get("pivot", [0.0, 0.0, 0.0])
                    rot = c["rotation"]
                    pts = [bedrock_rotate_world(p, piv, rot) for p in pts]
                    n_tip = bedrock_rotate_world(n_tip, piv, rot)
                for anc in chain:
                    if anc.get("rotation"):
                        piv = anc.get("pivot", [0.0, 0.0, 0.0])
                        rot = anc["rotation"]
                        pts = [bedrock_rotate_world(p, piv, rot) for p in pts]
                        n_tip = bedrock_rotate_world(n_tip, piv, rot)

                tl, tr, br, bl = pts
                normal = n_tip - tl
                normal = normal / np.linalg.norm(normal)

                if bname == "sun":
                    sun_max_r = max(sun_max_r, *(float(np.linalg.norm(p)) for p in pts))
                    continue

                center = 0.25 * (tl + tr + br + bl)
                if float(np.dot(center, normal)) >= 0.0:
                    raise ValueError(
                        f"Sky facet in bone '{bname}' face '{face}' faces OUTWARD (dot={np.dot(center, normal):.3f})"
                    )
                u, v = float(f_uv["uv"][0]), float(f_uv["uv"][1])
                w, h = float(f_uv["uv_size"][0]), float(f_uv["uv_size"][1])
                if face in ("up", "down"):
                    u, v, w, h = u + w, v + h, -w, -h
                u_vec = tr - tl
                v_vec = bl - tl
                quads.append(
                    {
                        "bone": bname,
                        "tl": tl,
                        "tr": tr,
                        "br": br,
                        "bl": bl,
                        "center": center,
                        "c_hat": center / np.linalg.norm(center),
                        "normal": normal,
                        "d_plane": float(np.dot(tl, normal)),
                        "u_vec": u_vec,
                        "v_vec": v_vec,
                        "u_len2": float(np.dot(u_vec, u_vec)),
                        "v_len2": float(np.dot(v_vec, v_vec)),
                        "uv": (u, v, w, h),
                    }
                )
    return quads, tw, th, sun_max_r


# this raycasts rays from the origin against the decoded sky quads
def raycast_geo_quads(
    quads: List[dict],
    D: np.ndarray,
    atlas: Optional[np.ndarray],
    tw: float,
    th: float,
) -> Tuple[np.ndarray, np.ndarray]:
    orig_shape = D.shape[:-1]
    rays = D.reshape(-1, 3).astype(np.float64)
    N = rays.shape[0]
    best_t = np.full(N, np.inf, dtype=np.float64)
    out = np.zeros((N, 3), dtype=np.float32)

    sx = (atlas.shape[1] / tw) if atlas is not None else 1.0
    sy = (atlas.shape[0] / th) if atlas is not None else 1.0

    for q in quads:
        # check inward-facing plane intersections
        denom = rays @ q["normal"]
        cand = denom < -1e-6
        if not np.any(cand):
            continue
        idxs = np.nonzero(cand)[0]
        t = q["d_plane"] / denom[idxs]
        closer = (t > 0.0) & (t < best_t[idxs])
        if not np.any(closer):
            continue
        idxs = idxs[closer]
        t = t[closer]
        P = rays[idxs] * t[:, None]
        rel = P - q["tl"][None, :]
        s_ = (rel @ q["u_vec"]) / q["u_len2"]
        t_ = (rel @ q["v_vec"]) / q["v_len2"]
        hit = (s_ >= 0.0) & (s_ <= 1.0) & (t_ >= 0.0) & (t_ <= 1.0)
        if not np.any(hit):
            continue
        h_idx = idxs[hit]
        best_t[h_idx] = t[hit]
        if atlas is not None:
            u0, v0, uw, vh = q["uv"]
            px = np.clip(np.floor((u0 + uw * s_[hit]) * sx).astype(np.int32), 0, atlas.shape[1] - 1)
            py = np.clip(np.floor((v0 + vh * t_[hit]) * sy).astype(np.int32), 0, atlas.shape[0] - 1)
            out[h_idx] = atlas[py, px, :3]

    return out.reshape(orig_shape + (3,)), best_t.reshape(orig_shape)


# this raycasts the full sphere to check for pinholes and uv drift
def verify_written_sphere_geometry(geo_path: Path, facets: List[SphereFacet]) -> List[str]:
    errs: List[str] = []
    try:
        quads, tw, th, sun_max_r = load_geo_sky_quads(geo_path)
    except Exception as exc:
        return [f"GEO DECODE ERROR: {exc}"]

    if len(quads) != N_LON * N_LAT + 2:
        errs.append(f"Expected {N_LON * N_LAT + 2} sky facets in {geo_path}, found {len(quads)}")
    if sun_max_r >= SPHERE_R - 0.5:
        errs.append(f"Sun quad corner radius {sun_max_r:.2f} too close to sphere R={SPHERE_R:.2f}")

    # encode ray directions as rgb for round-trip uv check
    D_1x = sphere_atlas_dirs(facets, ss=1)
    valid_1x = ~np.isnan(D_1x[..., 0])
    coded_atlas = np.zeros((ATLAS_H, ATLAS_W, 3), dtype=np.float32)
    coded_atlas[valid_1x] = (D_1x[valid_1x] + 1.0) * 0.5 * 200.0 + 20.0

    # sweep 360x180 rays across the whole sphere
    lons = np.linspace(-math.pi, math.pi, 360, endpoint=False)
    lats = np.linspace(-math.pi / 2.0 + 1e-4, math.pi / 2.0 - 1e-4, 180)
    LO, LA = np.meshgrid(lons, lats)
    sweep_D = np.stack([np.sin(LO) * np.cos(LA), np.sin(LA), -np.cos(LO) * np.cos(LA)], axis=-1)

    got_rgb, hit_r = raycast_geo_quads(quads, sweep_D, coded_atlas, tw, th)
    missed = int(np.sum(~np.isfinite(hit_r)))
    if missed > 0:
        errs.append(f"SPHERE LEAK: {missed} / {hit_r.size} rays missed every facet (pinholes!)")
        return errs

    r_min = float(hit_r.min())
    r_max = float(hit_r.max())
    if r_min < SPHERE_R - 0.02 or r_max > SPHERE_R + 0.36:
        errs.append(f"SPHERE RADIUS OUT OF SPEC: [{r_min:.4f}, {r_max:.4f}] (want [{SPHERE_R:.2f}, {SPHERE_R+0.35:.2f}])")

    want_rgb = (sweep_D + 1.0) * 0.5 * 200.0 + 20.0
    diff = np.abs(got_rgb - want_rgb)
    mean_err = float(diff.mean())
    max_err = float(diff.max())
    if mean_err > 1.0 or max_err > 4.0:
        errs.append(
            f"SPHERE ROUND-TRIP UV/ROTATION DRIFT: mean_err={mean_err:.3f}, max_err={max_err:.3f} "
            "(wrong rotation sign, mirror, or UV flip!)"
        )

    print(
        f"[SPHERE AUDIT] facets={len(quads)} sun_max_r={sun_max_r:.2f}<{SPHERE_R:.1f} "
        f"rays={hit_r.size} missed={missed} r=[{r_min:.4f}, {r_max:.4f}] "
        f"roundtrip_rgb_err=(mean={mean_err:.4f}, max={max_err:.3f})"
    )
    return errs


def view_dirs(yaw: float, pitch: float, size: int = 192, fov: float = 88.0) -> np.ndarray:
    f = math.tan(math.radians(fov) / 2.0)
    c = (np.arange(size, dtype=np.float64) + 0.5) / size * 2.0 - 1.0
    xx, yy = np.meshgrid(c * f, -c * f)
    fw = az_el(yaw, pitch)
    rt = norm(np.cross(fw, np.array([0.0, 1.0, 0.0]))) if abs(pitch) < 89.0 else np.array([1.0, 0.0, 0.0])
    up = np.cross(rt, fw)
    return norm(fw + rt * xx[..., None] + up * yy[..., None])


# this renders a shaded wireframe preview of the sphere mesh
def render_exterior_sphere_mesh(quads: List[dict], size: int = 192) -> Image.Image:
    im = Image.new("RGB", (size, size), (14, 18, 28))
    draw = ImageDraw.Draw(im)
    cam_pos = np.array([34.0, 22.0, -34.0], dtype=np.float64)
    fwd = norm(-cam_pos)
    rt = norm(np.cross(fwd, np.array([0.0, 1.0, 0.0])))
    up = np.cross(rt, fwd)
    light_dir = norm(np.array([0.5, 0.8, -0.4], dtype=np.float64))

    polys = []
    for q in quads:
        c_dir = q["center"] / np.linalg.norm(q["center"])
        # flip normal outward for exterior culling
        n_ext = -q["normal"]
        if float(np.dot(n_ext, cam_pos - q["center"])) <= 0.0:
            continue
        pts_2d = []
        depth = 0.0
        for p in (q["tl"], q["tr"], q["br"], q["bl"]):
            rel = p - cam_pos
            z = float(np.dot(rel, fwd))
            x = float(np.dot(rel, rt)) / z
            y = float(np.dot(rel, up)) / z
            sx = size * 0.5 + x * size * 1.18
            sy = size * 0.5 - y * size * 1.18
            pts_2d.append((sx, sy))
            depth += z
        shade = 0.25 + 0.75 * max(0.0, float(np.dot(n_ext, light_dir)))
        col = (int(55 * shade), int(155 * shade), int(235 * shade))
        polys.append((depth / 4.0, pts_2d, col))

    polys.sort(key=lambda item: item[0], reverse=True)
    for _, pts_2d, col in polys:
        draw.polygon(pts_2d, fill=col, outline=(180, 225, 255))
    return im


# this renders a preview contact sheet of all 5 skies
def render_contact_sheet(out_path: Path) -> None:
    quads, tw, th, _ = load_geo_sky_quads(GEO_PATH)
    tile = 192
    row_h = tile + 22
    # columns: atlas, mers, 3 camera views, and sun or mesh
    sheet_w = tile * 6 + 32
    sheet_h = row_h * len(SKIES) + 34
    sheet = Image.new("RGB", (sheet_w, sheet_h), (18, 20, 26))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (10, 8),
        "COSMOS-ADVENTURE 242-FACET SPHERICAL SKYDOME VERIFICATION (INDEPENDENTLY RAYCAST FROM WRITTEN .geo.json)",
        fill=(240, 240, 255),
    )

    hero_views = {
        "moon": [
            ("Sphere Seam az45 el35", 45.0, 35.0, 88.0),
            ("Java Earth az180 el70", 180.0, 70.0, 42.0),
            ("Zenith Cap UP", 0.0, 89.9, 95.0),
        ],
        "mars": [
            ("Sphere Seam az45 el12", 45.0, 12.0, 88.0),
            ("Earth NW az330 el46", 330.5, 46.0, 36.0),
            ("Phobos az198 el34", 198.0, 34.0, 36.0),
        ],
        "venus": [
            ("Sphere Seam az45 el18", 45.0, 18.0, 88.0),
            ("Horizon W az270 el5", 270.0, 5.0, 88.0),
            ("Zenith Cap UP", 0.0, 89.9, 95.0),
        ],
        "asteroids": [
            ("Sphere Seam az45 el35", 45.0, 35.0, 88.0),
            ("Galaxy NE az32 el50", 32.0, 50.0, 62.0),
            ("Earth SW az240 el46", 240.5, 46.0, 36.0),
        ],
        "space_stations": [
            ("Sphere Seam az45 el35", 45.0, 35.0, 88.0),
            ("Earth Below NADIR", 0.0, -89.9, 92.0),
            ("Moon N az15 el38", 15.0, 38.0, 46.0),
        ],
    }

    mesh_im = render_exterior_sphere_mesh(quads, size=tile)

    for row_idx, name in enumerate(SKIES):
        y_top = 32 + row_idx * row_h
        col_p = OUT_DIR / f"{name}.png"
        mers_p = OUT_DIR / f"{name}_mers.png"
        atlas_rgba = np.asarray(Image.open(col_p).convert("RGBA"), dtype=np.float32)
        mers_rgba = np.asarray(Image.open(mers_p).convert("RGBA"))

        # color atlas thumbnail
        thumb_c = Image.fromarray(atlas_rgba.astype(np.uint8), "RGBA").resize((tile, tile), Image.Resampling.BILINEAR)
        chk = Image.new("RGB", (tile, tile), (36, 36, 44))
        cd = ImageDraw.Draw(chk)
        for cy in range(0, tile, 12):
            for cx in range(0, tile, 12):
                if ((cx // 12) + (cy // 12)) % 2 == 0:
                    cd.rectangle([cx, cy, cx + 11, cy + 11], fill=(52, 52, 62))
        chk.paste(thumb_c, (0, 0), thumb_c)
        sheet.paste(chk, (4, y_top + 16))
        draw.text((8, y_top + 2), f"{name.upper()} 2048x2048", fill=(255, 230, 120))

        # mers emissive thumbnail
        g_chan = mers_rgba[..., 1]
        mers_vis = np.stack([g_chan, g_chan, np.clip(g_chan.astype(np.int32) // 2, 0, 255).astype(np.uint8)], axis=-1)
        thumb_m = Image.fromarray(mers_vis, "RGB").resize((tile, tile), Image.Resampling.BILINEAR)
        sheet.paste(thumb_m, (4 + (tile + 4), y_top + 16))
        draw.text((8 + (tile + 4), y_top + 2), f"MERS G=[{int(g_chan.min())},{int(g_chan.max())}]", fill=(140, 255, 180))

        # raycasted camera views
        for vi, (label, yaw, pitch, fov) in enumerate(hero_views[name]):
            vx = 4 + (2 + vi) * (tile + 4)
            img_arr, _ = raycast_geo_quads(quads, view_dirs(yaw, pitch, size=tile, fov=fov), atlas_rgba, tw, th)
            im_v = Image.fromarray(img_arr.round().clip(0, 255).astype(np.uint8), "RGB")
            sheet.paste(im_v, (vx, y_top + 16))
            draw.text((vx + 4, y_top + 2), label, fill=(200, 225, 255))

        # exterior mesh on row 0, sun sprite on the rest
        sx = 4 + 5 * (tile + 4)
        if row_idx == 0:
            sheet.paste(mesh_im, (sx, y_top + 16))
            draw.text((sx + 4, y_top + 2), "3D Sphere Mesh (242)", fill=(160, 240, 255))
        else:
            sun_crop = Image.fromarray(
                atlas_rgba[SUN_Y0 : SUN_Y0 + SUN_SIZE, SUN_X0 : SUN_X0 + SUN_SIZE].astype(np.uint8), "RGBA"
            ).resize((tile, tile), Image.Resampling.NEAREST)
            bg_tone = (154, 114, 66) if name == "mars" else ((255, 207, 81) if name == "venus" else (8, 10, 18))
            sun_bg = Image.new("RGB", (tile, tile), bg_tone)
            sun_bg.paste(sun_crop, (0, 0), sun_crop)
            sheet.paste(sun_bg, (sx, y_top + 16))
            draw.text((sx + 4, y_top + 2), f"Dynamic Sun ({name})", fill=(255, 210, 130))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)
    print(f"PREVIEW: wrote {out_path} ({sheet_w}x{sheet_h})")


# this runs the cli to generate, check, or preview all sky assets
def main() -> int:
    ap = argparse.ArgumentParser(description="Generate 1:1 Java Galacticraft Spherical Skydome & PBR atlases.")
    ap.add_argument("--check", action="store_true", help="Verify all generated files match generator byte-for-byte.")
    ap.add_argument("--preview", type=str, default=None, help="Write independent 3D raycast contact sheet to path.")
    args = ap.parse_args()

    facets = build_sphere_facets()
    geo_bytes = build_geo_bytes(facets)
    anim_bytes = build_anim_bytes()
    tex = load_java_textures()
    D_ss = sphere_atlas_dirs(facets, ss=SS)

    all_errors: List[str] = []
    total_png_bytes = 0

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    GEO_PATH.parent.mkdir(parents=True, exist_ok=True)
    ANIM_PATH.parent.mkdir(parents=True, exist_ok=True)

    # write or check geometry and animation files
    for p, expected in [(GEO_PATH, geo_bytes), (ANIM_PATH, anim_bytes)]:
        if args.check:
            if not p.exists():
                all_errors.append(f"MISSING: {p.relative_to(ROOT)}")
            else:
                actual = p.read_bytes()
                if actual != expected:
                    h_act = hashlib.sha256(actual).hexdigest()[:12]
                    h_exp = hashlib.sha256(expected).hexdigest()[:12]
                    all_errors.append(f"DRIFT: {p.relative_to(ROOT)} (disk={h_act} != gen={h_exp})")
            print(f"[CHECK] {p.relative_to(ROOT)} ({len(expected)/1024:.1f}KB)")
        else:
            p.write_bytes(expected)
            print(f"[WRITE] {p.relative_to(ROOT)} ({len(expected)/1024:.1f}KB)")

    # audit the written sphere geometry
    if GEO_PATH.exists():
        all_errors.extend(verify_written_sphere_geometry(GEO_PATH, facets))

    # render and write or check all 5 sky atlases
    for name in SKIES:
        color_u8, mers_u8 = RENDERERS[name](D_ss, facets, tex)
        errs = audit_sky_arrays(name, color_u8, mers_u8)
        all_errors.extend(errs)

        col_bytes = encode_png_bytes(color_u8)
        mers_bytes = encode_png_bytes(mers_u8)
        tset_bytes = make_texture_set_bytes(name)
        total_png_bytes += len(col_bytes) + len(mers_bytes)

        targets = [
            (OUT_DIR / f"{name}.png", col_bytes),
            (OUT_DIR / f"{name}_mers.png", mers_bytes),
            (OUT_DIR / f"{name}.texture_set.json", tset_bytes),
        ]

        if args.check:
            for p, expected in targets:
                if not p.exists():
                    all_errors.append(f"MISSING: {p.relative_to(ROOT)}")
                    continue
                actual = p.read_bytes()
                if actual != expected:
                    h_act = hashlib.sha256(actual).hexdigest()[:12]
                    h_exp = hashlib.sha256(expected).hexdigest()[:12]
                    all_errors.append(f"DRIFT: {p.relative_to(ROOT)} (disk={h_act} != gen={h_exp})")
        else:
            for p, data in targets:
                p.write_bytes(data)

        g_ch = mers_u8[..., 1]
        opaq = color_u8[..., 3] > 0
        print(
            f"[{'CHECK' if args.check else 'WRITE'}] {name:14s} "
            f"color={len(col_bytes)/1024:6.1f}KB  mers={len(mers_bytes)/1024:5.1f}KB  "
            f"MERS(R={int(mers_u8[...,0].max())}, G_opaq=[{int(g_ch[opaq].min())},{int(g_ch[opaq].max())}], "
            f"B=[{int(mers_u8[...,2].min())},{int(mers_u8[...,2].max())}], A={int(mers_u8[...,3].max())})"
        )

    print(f"TOTAL PNG SIZE: {total_png_bytes / (1024 * 1024):.2f} MB (limit 12.00 MB)")
    if total_png_bytes > 12 * 1024 * 1024:
        all_errors.append(f"Total sky PNG bytes {total_png_bytes} exceeds 12 MB mobile budget")

    if args.preview:
        render_contact_sheet(Path(args.preview))

    if all_errors:
        for e in all_errors:
            print(f"ERROR: {e}", file=sys.stderr)
        print("RESULT: FAIL")
        return 1

    print("RESULT: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
