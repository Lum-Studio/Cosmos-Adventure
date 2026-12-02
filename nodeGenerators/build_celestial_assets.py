#!/usr/bin/env python3
"""Build deterministic companion assets for the 1:1 Galacticraft Celestial Selector GUI.

Copies byte-exact Java textures and generates:
  1. celestialselection_flipped.png  (lossless mirrors of Java invertX/invertY sprites)
  2. celestial_rename.png            (GL_MODULATE blue-tinted Rename modal sprites for spec_convert.mjs)
  3. space_grid.png                  (exact Java GuiCelestialSelection.drawGrid() 55/45 isometric blue grid)

Usage:
  python nodeGenerators/build_celestial_assets.py
  python nodeGenerators/build_celestial_assets.py --check
"""
import hashlib
import math
import shutil
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
JAVA_GUI = ROOT / "java_mod" / "Galacticraft-Legacy-master-1.12" / "src" / "main" / "resources" / "assets" / "galacticraftcore" / "textures" / "gui"
OUT_DIR = ROOT / "RP" / "textures" / "ui" / "cosmos" / "celestial_selector"

EXACT_COPIES = [
    (JAVA_GUI / "celestialselection.png", OUT_DIR / "celestialselection.png"),
    (JAVA_GUI / "celestialselection1.png", OUT_DIR / "celestialselection1.png"),
    (JAVA_GUI / "celestialbodies" / "earth.png", OUT_DIR / "earth.png"),
]


def gl_modulate(img: Image.Image, r: float, g: float, b: float) -> Image.Image:
    """Exact OpenGL GL_MODULATE tint: multiply RGB channels while preserving alpha."""
    rgba = img.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            cr, cg, cb, ca = px[x, y]
            px[x, y] = (
                min(255, int(round(cr * r))),
                min(255, int(round(cg * g))),
                min(255, int(round(cb * b))),
                ca,
            )
    return rgba


def build_flipped_sheet(gui0: Image.Image, gui1: Image.Image) -> Image.Image:
    sheet = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    # launch_bar: guiMain0 [0, 392, 148, 22] flipped X -> [0, 0]
    launch = gui0.crop((0, 392, 148, 414)).transpose(Image.FLIP_LEFT_RIGHT)
    sheet.paste(launch, (0, 0))
    # station_row: guiMain0 [95, 464, 93, 12] flipped X -> [0, 24]
    st_row = gui0.crop((95, 464, 188, 476)).transpose(Image.FLIP_LEFT_RIGHT)
    sheet.paste(st_row, (0, 24))
    # scroll_down: guiMain1 [0, 239, 61, 4] flipped Y -> [0, 40]
    scroll_dn = gui1.crop((0, 239, 61, 243)).transpose(Image.FLIP_TOP_BOTTOM)
    sheet.paste(scroll_dn, (0, 40))
    # zoom_tooltip: guiMain0 [346, 436, 166, 76] flipped X -> [0, 48]
    tooltip = gui0.crop((346, 436, 512, 512)).transpose(Image.FLIP_LEFT_RIGHT)
    sheet.paste(tooltip, (0, 48))
    # rename_apply_raw: guiMain1 [159, 80, 72, 12] flipped X -> [0, 128]
    apply_raw = gui1.crop((159, 80, 231, 92)).transpose(Image.FLIP_LEFT_RIGHT)
    sheet.paste(apply_raw, (0, 128))
    return sheet


def build_rename_sheet(gui1: Image.Image) -> Image.Image:
    """Blue-tinted Rename Space Station dialog sprites from GuiCelestialSelection.java L1967-1973."""
    sheet = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    blue = (0.0, 0.6, 1.0)
    hover = (0.25, 0.85, 1.0)
    pressed = (0.45, 1.0, 1.0)

    bg = gl_modulate(gui1.crop((159, 0, 338, 67)), *blue)
    header = gl_modulate(gui1.crop((159, 92, 330, 102)), *blue)
    inp = gl_modulate(gui1.crop((159, 67, 320, 80)), *blue)

    btn_raw = gui1.crop((159, 80, 231, 92))
    apply_raw = btn_raw.transpose(Image.FLIP_LEFT_RIGHT)

    sheet.paste(bg, (0, 0))
    sheet.paste(header, (0, 72))
    sheet.paste(inp, (0, 88))
    sheet.paste(gl_modulate(apply_raw, *blue), (0, 108))
    sheet.paste(gl_modulate(apply_raw, *hover), (80, 108))
    sheet.paste(gl_modulate(apply_raw, *pressed), (160, 108))
    sheet.paste(gl_modulate(btn_raw, *blue), (0, 128))
    sheet.paste(gl_modulate(btn_raw, *hover), (80, 128))
    sheet.paste(gl_modulate(btn_raw, *pressed), (160, 128))
    return sheet


def build_space_grid() -> Image.Image:
    """Render Java GuiCelestialSelection.setBlackBackground() + drawGrid() (L1199, L2213-2252).

    Java transforms:
      translate(width/2, height/2, 0)
      rotateX(55 deg)  -> y *= cos(55 deg)
      rotateZ(-45 deg) -> (x, y) rotated -45 deg
      scale(1.1)
      gridScale = height / 3 / 3.5
      color = glColor4f(0.0, 0.2, 0.5, 0.55) over pure black (0, 0, 0)
    """
    # Supersample 2x for clean anti-aliased crisp 1px lines at 1280x720
    sw, sh = 2560, 1440
    img = Image.new("RGBA", (sw, sh), (0, 0, 0, 255))
    draw = ImageDraw.Draw(img)

    # Exact Java over-black alpha blend: (0.0, 0.2, 0.5) * 0.55 * 255 = (0, 28, 70)
    line_col = (0, 28, 70, 255)
    grid_scale = (sh / 3.0 / 3.5) * 1.1  # matches Java scale(1.1) * height/3/3.5
    cos55 = math.cos(math.radians(55.0))
    c45 = math.cos(math.radians(-45.0))
    s45 = math.sin(math.radians(-45.0))
    cx, cy = sw / 2.0, sh / 2.0

    def project(gx: float, gy: float):
        rx = gx * c45 - gy * s45
        ry = (gx * s45 + gy * c45) * cos55
        return (cx + rx, cy + ry)

    extent = max(sw, sh) * 2.5
    n_steps = int(extent / grid_scale) + 2
    for i in range(-n_steps, n_steps + 1):
        v = i * grid_scale
        p0 = project(v, -extent)
        p1 = project(v, extent)
        draw.line([p0, p1], fill=line_col, width=2)
        q0 = project(-extent, v)
        q1 = project(extent, v)
        draw.line([q0, q1], fill=line_col, width=2)

    return img.resize((1280, 720), Image.LANCZOS)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def save_or_check(img: Image.Image, dest: Path, check: bool, mismatches: list):
    import io
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    raw = buf.getvalue()
    if check:
        if not dest.exists() or sha256_bytes(dest.read_bytes()) != sha256_bytes(raw):
            mismatches.append(str(dest.relative_to(ROOT)))
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(raw)
        print(f"wrote {dest.relative_to(ROOT)} ({img.size[0]}x{img.size[1]}, {len(raw)} B)")


def main():
    check = "--check" in sys.argv
    mismatches = []

    for src, dst in EXACT_COPIES:
        if not src.exists():
            print(f"ERROR missing Java source texture: {src}", file=sys.stderr)
            sys.exit(1)
        if check:
            if not dst.exists() or sha256_bytes(dst.read_bytes()) != sha256_bytes(src.read_bytes()):
                mismatches.append(str(dst.relative_to(ROOT)))
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
            print(f"copied {dst.relative_to(ROOT)} ({dst.stat().st_size} B)")

    gui0 = Image.open(JAVA_GUI / "celestialselection.png").convert("RGBA")
    gui1 = Image.open(JAVA_GUI / "celestialselection1.png").convert("RGBA")

    save_or_check(build_flipped_sheet(gui0, gui1), OUT_DIR / "celestialselection_flipped.png", check, mismatches)
    save_or_check(build_rename_sheet(gui1), OUT_DIR / "celestial_rename.png", check, mismatches)
    save_or_check(build_space_grid(), OUT_DIR / "space_grid.png", check, mismatches)

    if check:
        if mismatches:
            print("OUT OF DATE:", ", ".join(mismatches), file=sys.stderr)
            sys.exit(1)
        print("OK: all celestial assets are up to date")


if __name__ == "__main__":
    main()
