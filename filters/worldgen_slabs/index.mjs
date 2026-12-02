#!/usr/bin/env node
// this writes the bedrock and stone base slab mcstructures for moon, mars, and venus
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// yasser, run this via regolith run
// everyone else (eg. zakhar) run it using node build.js (or npm run build)
function resolvePackRoot() {
    const cwd = process.cwd();
    if (fs.existsSync(path.join(cwd, "BP"))) return cwd;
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
const OUT_DIR = path.join(ROOT, "BP", "structures", "cosmos_wg");

const TAG = { end: 0, byte: 1, int: 3, string: 8, list: 9, compound: 10 };
export const BLOCK_VERSION = 18100737;

// this writes little-endian bedrock nbt bytes
class NbtWriter {
    constructor() {
        this.parts = [];
    }
    u8(v) {
        const b = Buffer.allocUnsafe(1);
        b.writeUInt8(v, 0);
        this.parts.push(b);
    }
    i16(v) {
        const b = Buffer.allocUnsafe(2);
        b.writeInt16LE(v, 0);
        this.parts.push(b);
    }
    i32(v) {
        const b = Buffer.allocUnsafe(4);
        b.writeInt32LE(v, 0);
        this.parts.push(b);
    }
    i32Array(arr) {
        const b = Buffer.allocUnsafe(arr.length * 4);
        for (let i = 0; i < arr.length; i++) {
            b.writeInt32LE(arr[i], i * 4);
        }
        this.parts.push(b);
    }
    str(s) {
        const b = Buffer.from(s, "utf8");
        this.i16(b.length);
        this.parts.push(b);
    }
    out() {
        return Buffer.concat(this.parts);
    }
}

function writePayload(w, val) {
    switch (val.t) {
        case "byte":
            w.u8(val.v);
            break;
        case "int":
            w.i32(val.v);
            break;
        case "string":
            w.str(val.v);
            break;
        case "list":
            w.u8(TAG[val.of]);
            w.i32(val.v.length);
            if (val.of === "int") {
                w.i32Array(val.v);
            } else {
                for (const e of val.v) {
                    writePayload(w, val.of === "list" || val.of === "compound" ? e : { t: val.of, v: e });
                }
            }
            break;
        case "compound":
            for (const [k, e] of Object.entries(val.v)) {
                w.u8(TAG[e.t]);
                w.str(k);
                writePayload(w, e);
            }
            w.u8(TAG.end);
            break;
        default:
            throw new Error(`Unsupported NBT tag type: ${val.t}`);
    }
}

const intTag = (v) => ({ t: "int", v });
const strTag = (v) => ({ t: "string", v });
const compTag = (v) => ({ t: "compound", v });

// this packs a block palette and index array into an mcstructure buffer
export function buildStructure(palette, [sx, sy, sz], indices) {
    const n = sx * sy * sz;
    if (!Number.isInteger(sx) || !Number.isInteger(sy) || !Number.isInteger(sz) || sx <= 0 || sy <= 0 || sz <= 0) {
        throw new Error(`Invalid structure size [${sx}, ${sy}, ${sz}]`);
    }
    if (!Array.isArray(palette) || palette.length === 0) {
        throw new Error("Structure palette must contain at least one block identifier");
    }
    if (indices.length !== n) {
        throw new Error(`Index count ${indices.length} does not match volume ${n} (${sx}x${sy}x${sz})`);
    }
    const used = new Uint8Array(palette.length);
    for (let i = 0; i < n; i++) {
        const p = indices[i];
        if (!Number.isInteger(p) || p < 0 || p >= palette.length) {
            throw new Error(`Out-of-range palette index ${p} at voxel ${i} (palette length ${palette.length})`);
        }
        used[p] = 1;
    }
    for (let p = 0; p < palette.length; p++) {
        if (!used[p]) {
            throw new Error(`Non-dense palette: entry ${p} (${palette[p]}) is never referenced`);
        }
    }

    const paletteEntries = palette.map((blockId) =>
        compTag({
            name: strTag(blockId),
            states: compTag({}),
            version: intTag(BLOCK_VERSION),
        })
    );

    const root = compTag({
        format_version: intTag(1),
        size: { t: "list", of: "int", v: [sx, sy, sz] },
        structure: compTag({
            block_indices: {
                t: "list",
                of: "list",
                v: [
                    { t: "list", of: "int", v: indices },
                    { t: "list", of: "int", v: new Array(n).fill(-1) },
                ],
            },
            entities: { t: "list", of: "compound", v: [] },
            palette: compTag({
                default: compTag({
                    block_palette: { t: "list", of: "compound", v: paletteEntries },
                    block_position_data: compTag({}),
                }),
            }),
        }),
        structure_world_origin: { t: "list", of: "int", v: [0, 0, 0] },
    });

    const w = new NbtWriter();
    w.u8(TAG.compound);
    w.str("");
    writePayload(w, root);
    return w.out();
}

// this builds a solid single-block mcstructure box
export function boxStructure(block, [sx, sy, sz]) {
    const n = sx * sy * sz;
    return buildStructure([block], [sx, sy, sz], new Array(n).fill(0));
}

// this hashes block coords into a repeatable 32-bit int
export function hashCoord32(x, y, z, seed) {
    let h =
        (seed | 0) ^
        Math.imul((x | 0) + 1, 0x9e3779b1) ^
        Math.imul((y | 0) + 1, 0x85ebca6b) ^
        Math.imul((z | 0) + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

const BEDROCK_LAYER_RATES = [1.0, 0.85, 0.55, 0.25];

// this builds a 16x4x16 speckled bedrock and stone slab
export function speckledBaseSlab(rockBlock, seed) {
    const sx = 16;
    const sy = 4;
    const sz = 16;
    const indices = new Array(sx * sy * sz);
    const layerBedrockCounts = [0, 0, 0, 0];

    for (let x = 0; x < sx; x++) {
        for (let y = 0; y < sy; y++) {
            const threshold = BEDROCK_LAYER_RATES[y];
            for (let z = 0; z < sz; z++) {
                const idx = x * sy * sz + y * sz + z;
                let isBedrock;
                if (y === 0) {
                    isBedrock = true;
                } else {
                    const roll = hashCoord32(x, y, z, seed) / 4294967296;
                    isBedrock = roll < threshold;
                }
                indices[idx] = isBedrock ? 0 : 1;
                if (isBedrock) {
                    layerBedrockCounts[y]++;
                }
            }
        }
    }

    return {
        buffer: buildStructure(["minecraft:bedrock", rockBlock], [sx, sy, sz], indices),
        layerBedrockCounts,
    };
}

// this builds all three planet base slab structures
export function buildAllStructures() {
    const files = new Map();
    const baseStats = [];

    const baseSlabs = [
        { name: "slab_moon_base.mcstructure", rock: "cosmos:moon_rock", seed: 0x4d4f4f4e },
        { name: "slab_mars_base.mcstructure", rock: "cosmos:mars_stone", seed: 0x4d415253 },
        { name: "slab_venus_base.mcstructure", rock: "cosmos:venus_hard_rock", seed: 0x56454e55 },
    ];
    for (const spec of baseSlabs) {
        const { buffer, layerBedrockCounts } = speckledBaseSlab(spec.rock, spec.seed);
        files.set(spec.name, buffer);
        baseStats.push({ name: spec.name, layerBedrockCounts });
    }

    return { files, baseStats };
}

// this writes the slabs or checks them in --check mode
function main() {
    const check = process.argv.includes("--check") || Boolean(SETTINGS.check);
    const { files, baseStats } = buildAllStructures();

    if (check) {
        let failures = 0;
        for (const [name, expected] of files) {
            const fullPath = path.join(OUT_DIR, name);
            if (!fs.existsSync(fullPath)) {
                console.error(`MISSING: BP/structures/cosmos_wg/${name}`);
                failures++;
                continue;
            }
            const actual = fs.readFileSync(fullPath);
            if (!actual.equals(expected)) {
                console.error(`STALE: BP/structures/cosmos_wg/${name} (actual ${actual.length} B != expected ${expected.length} B)`);
                failures++;
            }
        }
        if (fs.existsSync(OUT_DIR)) {
            for (const entry of fs.readdirSync(OUT_DIR)) {
                if (entry.endsWith(".mcstructure") && !files.has(entry)) {
                    console.error(`UNEXPECTED: BP/structures/cosmos_wg/${entry}`);
                    failures++;
                }
            }
        }
        if (failures > 0) {
            console.error(`CHECK FAILED: ${failures} mismatch(es). Run: npm run build`);
            process.exit(1);
        }
        console.log(`CHECK PASS: all ${files.size} .mcstructure files in BP/structures/cosmos_wg/ match byte-for-byte.`);
        return;
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });
    let removed = 0;
    for (const entry of fs.readdirSync(OUT_DIR)) {
        if (entry.endsWith(".mcstructure") && !files.has(entry)) {
            fs.unlinkSync(path.join(OUT_DIR, entry));
            removed++;
        }
    }

    let totalBytes = 0;
    for (const [name, buf] of files) {
        const fullPath = path.join(OUT_DIR, name);
        fs.writeFileSync(fullPath, buf);
        totalBytes += buf.length;
    }

    console.log(`Generated ${files.size} .mcstructure files (${totalBytes} bytes total, removed ${removed} unused) in BP/structures/cosmos_wg/`);
    for (const s of baseStats) {
        const pcts = s.layerBedrockCounts.map((c, y) => `y=${y}:${c}/256(${((c / 256) * 100).toFixed(1)}%)`).join(" ");
        console.log(`  ${s.name}: ${pcts}`);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    main();
}
