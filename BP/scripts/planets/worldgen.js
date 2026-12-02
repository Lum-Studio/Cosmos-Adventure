// this places planet chunk features around players and tracks generated chunks
import { world, system } from "@minecraft/server";
import { COSMOS_DIMENSIONS } from "./dimensions.js";

// this gets a high-res timestamp for the per-tick time cap
const getHighResNow = (typeof performance !== "undefined" && typeof performance.now === "function")
    ? () => performance.now()
    : () => Date.now();

export const COORDINATOR_INTERVAL_TICKS = 1;
export const MAX_PLACEMENTS_PER_TICK = 1;
export const MAX_ASTEROID_PLACEMENTS_PER_TICK = 4;
export const MAX_TICK_BUDGET_UNITS = 4;
export const MAX_TICK_BUDGET_MS = 10.0;
export const MAX_CHECKS_PER_TICK = 24;

export const PLANET_WORLDGEN_CONFIG = {
    [COSMOS_DIMENSIONS.MOON]: {
        featureId: "cosmos:moon/chunk",
        dimShort: "moon",
        scoreboardObjective: "cos_moon_chk",
        surfaceFallbackY: 90,
        isVoidWorld: false,
        maxPlacementsPerTick: MAX_PLACEMENTS_PER_TICK,
        tickWeight: MAX_TICK_BUDGET_UNITS
    },
    [COSMOS_DIMENSIONS.MARS]: {
        featureId: "cosmos:mars/chunk",
        dimShort: "mars",
        scoreboardObjective: "cos_mars_chk",
        surfaceFallbackY: 93,
        isVoidWorld: false,
        maxPlacementsPerTick: MAX_PLACEMENTS_PER_TICK,
        tickWeight: MAX_TICK_BUDGET_UNITS
    },
    [COSMOS_DIMENSIONS.VENUS]: {
        featureId: "cosmos:venus/chunk",
        dimShort: "venus",
        scoreboardObjective: "cos_venus_chk",
        surfaceFallbackY: 80,
        isVoidWorld: false,
        maxPlacementsPerTick: MAX_PLACEMENTS_PER_TICK,
        tickWeight: MAX_TICK_BUDGET_UNITS
    },
    [COSMOS_DIMENSIONS.ASTEROIDS]: {
        featureId: "cosmos:asteroids/chunk",
        dimShort: "ast",
        scoreboardObjective: "cos_ast_chk",
        surfaceFallbackY: 75,
        isVoidWorld: true,
        maxPlacementsPerTick: MAX_ASTEROID_PLACEMENTS_PER_TICK,
        tickWeight: 1
    }
};

export const DIMENSION_FEATURES = {
    [COSMOS_DIMENSIONS.MOON]: "cosmos:moon/chunk",
    [COSMOS_DIMENSIONS.MARS]: "cosmos:mars/chunk",
    [COSMOS_DIMENSIONS.VENUS]: "cosmos:venus/chunk",
    [COSMOS_DIMENSIONS.ASTEROIDS]: "cosmos:asteroids/chunk"
};

const DIRTY_FLUSH_INTERVAL_TICKS = 40;
const STATIONARY_BACKOFF_TICKS = 20;
const DEFAULT_RENDER_RADIUS = 3;
const MIN_RENDER_RADIUS = 1;
const MAX_RENDER_RADIUS = 4;
const LEGACY_MIGRATION_PROP = "wg:migrated_v1";
const SPAWN_ASYNC_MAX_TICKS = 120;
const MAX_VERIFIED_SESSION_ENTRIES = 4096;

// this returns how many chunks a dimension can place in one tick
export function getDimensionMaxPlacements(dimId) {
    const config = dimId ? PLANET_WORLDGEN_CONFIG[dimId] : undefined;
    return config?.maxPlacementsPerTick ?? MAX_PLACEMENTS_PER_TICK;
}

// this returns the tick budget cost for placing one chunk in a dimension
function getDimensionTickWeight(dimId) {
    const config = dimId ? PLANET_WORLDGEN_CONFIG[dimId] : undefined;
    return config?.tickWeight ?? MAX_TICK_BUDGET_UNITS;
}

// bounds for packing 2d region and chunk coords into plain numbers
const REGION_KEY_BIAS = 0x800000;
const REGION_KEY_STRIDE = 0x1000000;
const CHUNK_KEY_BIAS = 0x1000000;
const CHUNK_KEY_STRIDE = 0x2000000;

const HEX_CHARS = "0123456789abcdef";

// this safely reads the current server tick
function getCurrentTick() {
    try {
        const t = system?.currentTick;
        return typeof t === "number" ? t : 0;
    } catch {
        return 0;
    }
}

// this gets the short dimension name used in dynamic property keys
function getDimShort(dimId) {
    const config = PLANET_WORLDGEN_CONFIG[dimId];
    if (config && config.dimShort) return config.dimShort;
    return String(dimId).replace(/^cosmos:/, "").replace(/[^a-zA-Z0-9_]/g, "_");
}

// this packs region coords into one number key for maps
function regionMapKey(rx, rz) {
    if (rx >= -REGION_KEY_BIAS && rx < REGION_KEY_BIAS && rz >= -REGION_KEY_BIAS && rz < REGION_KEY_BIAS) {
        return (rx + REGION_KEY_BIAS) * REGION_KEY_STRIDE + (rz + REGION_KEY_BIAS);
    }
    return `${rx},${rz}`;
}

// this packs chunk coords into one number key for sets
function chunkSetKey(cx, cz) {
    if (cx >= -CHUNK_KEY_BIAS && cx < CHUNK_KEY_BIAS && cz >= -CHUNK_KEY_BIAS && cz < CHUNK_KEY_BIAS) {
        return (cx + CHUNK_KEY_BIAS) * CHUNK_KEY_STRIDE + (cz + CHUNK_KEY_BIAS);
    }
    return `${cx},${cz}`;
}

// this turns a 32x32 chunk bitmap into a 256-char hex string
function encodeRegionHex(arr) {
    let out = "";
    for (let i = 0; i < 32; i++) {
        const v = arr[i];
        out +=
            HEX_CHARS[(v >>> 28) & 15] +
            HEX_CHARS[(v >>> 24) & 15] +
            HEX_CHARS[(v >>> 20) & 15] +
            HEX_CHARS[(v >>> 16) & 15] +
            HEX_CHARS[(v >>> 12) & 15] +
            HEX_CHARS[(v >>> 8) & 15] +
            HEX_CHARS[(v >>> 4) & 15] +
            HEX_CHARS[v & 15];
    }
    return out;
}

// this reads a 256-char hex string back into a chunk bitmap
function decodeRegionHex(hex) {
    if (typeof hex !== "string" || hex.length !== 256) return null;
    const arr = new Uint32Array(32);
    for (let i = 0; i < 32; i++) {
        const off = i << 3;
        const val = parseInt(hex.slice(off, off + 8), 16);
        if (!Number.isFinite(val)) return null;
        arr[i] = val >>> 0;
    }
    return arr;
}

// this checks if a region bitmap is completely empty
function isRegionAllZero(arr) {
    for (let i = 0; i < 32; i++) {
        if (arr[i] !== 0) return false;
    }
    return true;
}

// this counts how many chunks are marked generated in a region
function countRegionBits(arr) {
    let total = 0;
    for (let i = 0; i < 32; i++) {
        let v = arr[i];
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        total += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    }
    return total;
}

// this holds cached 32x32 chunk bitmaps per dimension
const dimensionRegions = new Map();

// this queues changed bitmaps to save later
const dirtyRegions = new Map();
let pendingFlushTimeoutId = null;

// this tracks chunks already checked for missing bedrock this session
const verifiedSessionChunks = new Map();

let legacyMigrationDone = false;
let worldLoadSubscribed = false;

// this gets or creates the region map for a dimension
function getDimensionRegionMap(dimId) {
    let dimMap = dimensionRegions.get(dimId);
    if (!dimMap) {
        dimMap = new Map();
        dimensionRegions.set(dimId, dimMap);
    }
    return dimMap;
}

// this loads a 32x32 chunk bitmap from cache or world properties
function getRegionBitmap(dimId, rx, rz) {
    const dimMap = dimensionRegions.get(dimId);
    const rKey = regionMapKey(rx, rz);
    if (dimMap !== undefined) {
        const cached = dimMap.get(rKey);
        if (cached !== undefined) {
            return cached;
        }
    }

    // cache miss, load the region bitmap from world properties
    const propKey = `wg:${getDimShort(dimId)}:${rx},${rz}`;
    let raw;
    let readSucceeded = false;
    try {
        if (world && typeof world.getDynamicProperty === "function") {
            raw = world.getDynamicProperty(propKey);
            readSucceeded = true;
        }
    } catch {
        return null;
    }

    if (!readSucceeded) return null;

    const decoded = decodeRegionHex(raw);
    const targetMap = dimMap ?? getDimensionRegionMap(dimId);
    targetMap.set(rKey, decoded);
    return decoded;
}

// this grabs an existing region bitmap or allocates a new one
function getOrCreateRegionBitmap(dimId, rx, rz) {
    const existing = getRegionBitmap(dimId, rx, rz);
    if (existing) {
        return { arr: existing, isNewRegion: false };
    }
    const arr = new Uint32Array(32);
    const dimMap = getDimensionRegionMap(dimId);
    dimMap.set(regionMapKey(rx, rz), arr);
    return { arr, isNewRegion: true };
}

// this saves one region bitmap to world dynamic properties
function persistRegionEntry(entry) {
    if (!world || typeof world.setDynamicProperty !== "function") return false;
    try {
        if (isRegionAllZero(entry.arr)) {
            world.setDynamicProperty(entry.propKey, undefined);
        } else {
            world.setDynamicProperty(entry.propKey, encodeRegionHex(entry.arr));
        }
        return true;
    } catch {
        return false;
    }
}

// this schedules one delayed save for all changed regions
function scheduleDirtyFlush() {
    if (pendingFlushTimeoutId !== null) return;
    try {
        if (system && typeof system.runTimeout === "function") {
            pendingFlushTimeoutId = system.runTimeout(() => {
                pendingFlushTimeoutId = null;
                flushDirtyRegions();
            }, DIRTY_FLUSH_INTERVAL_TICKS);
        }
    } catch {
        pendingFlushTimeoutId = null;
    }
}

// this marks a region as changed and either saves now or queues it
function markRegionDirty(dimId, rx, rz, arr, flushImmediately) {
    const propKey = `wg:${getDimShort(dimId)}:${rx},${rz}`;
    const entry = { propKey, arr };

    if (flushImmediately) {
        if (persistRegionEntry(entry)) {
            dirtyRegions.delete(propKey);
            return;
        }
    }

    dirtyRegions.set(propKey, entry);
    scheduleDirtyFlush();
}

// this writes all pending region bitmaps to world properties
export function flushDirtyRegions() {
    if (pendingFlushTimeoutId !== null) {
        try {
            system?.clearRun?.(pendingFlushTimeoutId);
        } catch {}
        pendingFlushTimeoutId = null;
    }

    if (dirtyRegions.size === 0) return 0;

    let flushed = 0;
    for (const [propKey, entry] of dirtyRegions) {
        if (persistRegionEntry(entry)) {
            dirtyRegions.delete(propKey);
            flushed++;
        }
    }

    if (dirtyRegions.size > 0) {
        scheduleDirtyFlush();
    }
    return flushed;
}

// this packs two chunk coords into one 64-bit hex string
export function packChunkCoords(cx, cz) {
    const ux = BigInt.asUintN(32, BigInt(Math.floor(cx)));
    const uz = BigInt.asUintN(32, BigInt(Math.floor(cz)));
    return (ux | (uz << 32n)).toString(16);
}

// this unpacks a 64-bit hex string back into chunk coords
export function unpackChunkCoords(hexKey) {
    if (typeof hexKey !== "string" || hexKey.length === 0 || hexKey.length > 16) return null;
    try {
        const packed = BigInt("0x" + hexKey);
        const cx = Number(BigInt.asIntN(32, packed & 0xffffffffn));
        const cz = Number(BigInt.asIntN(32, (packed >> 32n) & 0xffffffffn));
        return { cx, cz };
    } catch {
        return null;
    }
}

// this looks up the old chunk scoreboard objective for a dimension
export function getScoreboardObjective(dimId) {
    try {
        if (!world || !world.scoreboard) return null;
        const config = PLANET_WORLDGEN_CONFIG[dimId];
        if (!config || !config.scoreboardObjective) return null;
        return world.scoreboard.getObjective(config.scoreboardObjective) ?? null;
    } catch {
        return null;
    }
}

// this copies old scoreboard chunk records into region bitmaps once
function ensureLegacyMigration() {
    if (legacyMigrationDone) return;
    if (!world || typeof world.getDynamicProperty !== "function") return;

    try {
        if (world.getDynamicProperty(LEGACY_MIGRATION_PROP) === true) {
            legacyMigrationDone = true;
            return;
        }
    } catch {
        return;
    }

    const sb = world.scoreboard;
    if (sb && typeof sb.getObjective === "function") {
        const entries = Object.entries(PLANET_WORLDGEN_CONFIG);
        for (let i = 0; i < entries.length; i++) {
            const dimId = entries[i][0];
            const config = entries[i][1];
            if (!config || !config.scoreboardObjective) continue;

            let obj = null;
            try {
                obj = sb.getObjective(config.scoreboardObjective);
            } catch {
                obj = null;
            }
            if (!obj || typeof obj.getParticipants !== "function") continue;

            let participants;
            try {
                participants = obj.getParticipants();
            } catch {
                continue;
            }
            if (!Array.isArray(participants) || participants.length === 0) continue;

            for (let p = 0; p < participants.length; p++) {
                const identity = participants[p];
                const hexKey = identity?.displayName;
                const coords = unpackChunkCoords(hexKey);
                if (!coords) continue;

                const icx = coords.cx | 0;
                const icz = coords.cz | 0;
                const rx = icx >> 5;
                const rz = icz >> 5;
                const { arr } = getOrCreateRegionBitmap(dimId, rx, rz);
                const b = ((icz & 31) << 5) | (icx & 31);
                arr[b >>> 5] |= (1 << (b & 31));
                dirtyRegions.set(`wg:${getDimShort(dimId)}:${rx},${rz}`, {
                    propKey: `wg:${getDimShort(dimId)}:${rx},${rz}`,
                    arr
                });
            }
        }
    }

    flushDirtyRegions();

    if (dirtyRegions.size === 0 && typeof world.setDynamicProperty === "function") {
        try {
            world.setDynamicProperty(LEGACY_MIGRATION_PROP, true);
            legacyMigrationDone = true;
        } catch {
            // retry next tick if properties cannot be written yet
        }
    }
}

function wireWorldLoadMigration() {
    if (worldLoadSubscribed) return;
    worldLoadSubscribed = true;
    try {
        world?.afterEvents?.worldLoad?.subscribe?.(() => {
            ensureLegacyMigration();
        });
    } catch {}
}
wireWorldLoadMigration();

// this checks if a chunk was already verified intact this session
function isSessionVerified(dimId, cx, cz) {
    const set = verifiedSessionChunks.get(dimId);
    return set !== undefined && set.has(chunkSetKey(cx | 0, cz | 0));
}

// this marks a chunk verified for this session
function markSessionVerified(dimId, cx, cz) {
    let set = verifiedSessionChunks.get(dimId);
    if (!set) {
        set = new Set();
        verifiedSessionChunks.set(dimId, set);
    } else if (set.size >= MAX_VERIFIED_SESSION_ENTRIES) {
        set.clear();
    }
    set.add(chunkSetKey(cx | 0, cz | 0));
}

// this parses a dim:cx,cz chunk key string
function parseChunkMemKey(key) {
    if (typeof key !== "string") return null;
    const lastColon = key.lastIndexOf(":");
    if (lastColon <= 0) return null;
    const comma = key.indexOf(",", lastColon + 1);
    if (comma <= lastColon + 1) return null;
    const dimId = key.slice(0, lastColon);
    const cx = Number(key.slice(lastColon + 1, comma));
    const cz = Number(key.slice(comma + 1));
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) return null;
    return { dimId, cx, cz };
}

// this checks if a chunk is marked generated in its 32x32 bitmap
export function isChunkGenerated(dimId, cx, cz) {
    if (!dimId) return false;
    if (!legacyMigrationDone) ensureLegacyMigration();

    const icx = cx | 0;
    const icz = cz | 0;
    const rx = icx >> 5;
    const rz = icz >> 5;
    const arr = getRegionBitmap(dimId, rx, rz);
    if (!arr) return false;

    const b = ((icz & 31) << 5) | (icx & 31);
    return ((arr[b >>> 5] >>> (b & 31)) & 1) !== 0;
}

// this marks a chunk generated in its region bitmap
export function markChunkGenerated(dimId, cx, cz) {
    if (!dimId) return;
    if (!legacyMigrationDone) ensureLegacyMigration();

    const icx = cx | 0;
    const icz = cz | 0;
    const rx = icx >> 5;
    const rz = icz >> 5;
    const { arr, isNewRegion } = getOrCreateRegionBitmap(dimId, rx, rz);
    const b = ((icz & 31) << 5) | (icx & 31);
    const wordIdx = b >>> 5;
    const mask = 1 << (b & 31);

    if ((arr[wordIdx] & mask) !== 0) return;

    arr[wordIdx] |= mask;
    markRegionDirty(dimId, rx, rz, arr, isNewRegion);
}

// this unmarks a chunk so worldgen can regenerate it
export function unmarkChunkGenerated(dimId, cx, cz) {
    if (!dimId) return false;
    if (!legacyMigrationDone) ensureLegacyMigration();

    const icx = cx | 0;
    const icz = cz | 0;

    const verifiedSet = verifiedSessionChunks.get(dimId);
    if (verifiedSet) {
        verifiedSet.delete(chunkSetKey(icx, icz));
    }

    const rx = icx >> 5;
    const rz = icz >> 5;
    const arr = getRegionBitmap(dimId, rx, rz);
    if (!arr) return false;

    const b = ((icz & 31) << 5) | (icx & 31);
    const wordIdx = b >>> 5;
    const mask = 1 << (b & 31);
    if ((arr[wordIdx] & mask) === 0) return false;

    arr[wordIdx] &= ~mask;
    markRegionDirty(dimId, rx, rz, arr, true);
    wakePlayersInDimension(dimId);
    return true;
}

// this wraps the region bitmaps with a simple set-like interface
export const generatedChunks = {
    has(key) {
        const parsed = parseChunkMemKey(key);
        if (!parsed) return false;
        return isChunkGenerated(parsed.dimId, parsed.cx, parsed.cz);
    },
    add(key) {
        const parsed = parseChunkMemKey(key);
        if (parsed) {
            markChunkGenerated(parsed.dimId, parsed.cx, parsed.cz);
        }
        return this;
    },
    delete(key) {
        const parsed = parseChunkMemKey(key);
        if (!parsed) return false;
        return unmarkChunkGenerated(parsed.dimId, parsed.cx, parsed.cz);
    },
    clear() {
        dimensionRegions.clear();
        dirtyRegions.clear();
        verifiedSessionChunks.clear();
    },
    get size() {
        let total = 0;
        for (const dimMap of dimensionRegions.values()) {
            for (const arr of dimMap.values()) {
                if (arr) total += countRegionBits(arr);
            }
        }
        return total;
    }
};

// this checks if a chunk is currently loaded in memory
export function isChunkLoadedAt(dimension, cx, cz) {
    if (!dimension) return false;
    const x = (cx | 0) * 16;
    const z = (cz | 0) * 16;

    if (typeof dimension.isChunkLoaded === "function") {
        try {
            return dimension.isChunkLoaded({ x, y: 0, z }) === true;
        } catch {
            return false;
        }
    }

    if (typeof dimension.getBlock === "function") {
        try {
            const block = dimension.getBlock({ x, y: 0, z });
            return block !== undefined && block !== null;
        } catch {
            return false;
        }
    }

    return false;
}

// this checks if a solid planet chunk is missing bedrock at y=0
export function isChunkPhysicallyMissing(dimension, cx, cz) {
    if (!dimension || typeof dimension.getBlock !== "function") return false;
    const config = PLANET_WORLDGEN_CONFIG[dimension.id];
    if (config && config.isVoidWorld) return false;
    if (!isChunkLoadedAt(dimension, cx, cz)) return false;

    try {
        const b = dimension.getBlock({ x: (cx | 0) * 16 + 8, y: 0, z: (cz | 0) * 16 + 8 });
        return b !== undefined && b !== null && b.typeId === "minecraft:air";
    } catch {
        return false;
    }
}

// this places one planet chunk feature and marks it generated
export function generateChunk(dimension, cx, cz) {
    if (!dimension) return false;
    const dimId = dimension.id;
    const config = PLANET_WORLDGEN_CONFIG[dimId];
    if (!config) return false;

    const icx = cx | 0;
    const icz = cz | 0;

    if (isChunkGenerated(dimId, icx, icz)) {
        if (config.isVoidWorld || isSessionVerified(dimId, icx, icz)) {
            return false;
        }
        if (!isChunkLoadedAt(dimension, icx, icz)) {
            return false;
        }
        markSessionVerified(dimId, icx, icz);
        if (!isChunkPhysicallyMissing(dimension, icx, icz)) {
            return false;
        }
        unmarkChunkGenerated(dimId, icx, icz);
    }

    // skip placing if the chunk is not loaded yet
    if (!isChunkLoadedAt(dimension, icx, icz)) {
        return false;
    }

    try {
        const origin = { x: icx * 16, y: 0, z: icz * 16 };
        if (typeof dimension.placeFeature === "function") {
            const placed = dimension.placeFeature(config.featureId, origin, false);
            if (placed) {
                markChunkGenerated(dimId, icx, icz);
                markSessionVerified(dimId, icx, icz);
                return true;
            }
            // empty asteroid space counts as generated even when zero blocks placed
            if (config.isVoidWorld && isChunkLoadedAt(dimension, icx, icz)) {
                markChunkGenerated(dimId, icx, icz);
                markSessionVerified(dimId, icx, icz);
                return true;
            }
        }
    } catch {
        return false;
    }
    return false;
}

// this precomputes chunk offsets and directions for a square ring
function buildRingOffsets(ring) {
    if (ring === 0) {
        return [{ dx: 0, dz: 0, nx: 0, nz: 0, rawDistSq: 0 }];
    }
    const list = [];
    for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
            const rawDistSq = dx * dx + dz * dz;
            const invLen = 1 / Math.sqrt(rawDistSq);
            list[list.length] = { dx, dz, nx: dx * invLen, nz: dz * invLen, rawDistSq };
        }
    }
    return list;
}

// precomputed chunk offset rings 0 to 4
export const RING_OFFSETS = [
    buildRingOffsets(0),
    buildRingOffsets(1),
    buildRingOffsets(2),
    buildRingOffsets(3),
    buildRingOffsets(4)
];

// this gets the offset list for ring r and builds higher rings on demand
function getRingOffsets(r) {
    if (r < RING_OFFSETS.length) return RING_OFFSETS[r];
    for (let k = RING_OFFSETS.length; k <= r; k++) {
        RING_OFFSETS[k] = buildRingOffsets(k);
    }
    return RING_OFFSETS[r];
}

// this tracks background spawn-terrain jobs and shared tick budgets
const activeSpawnJobs = new Map();
const activeSpawnChunkKeys = new Set();
let spawnAsyncRunId = null;
let sharedBudgetTick = -1;
let sharedUnitsInTick = 0;

function getSharedUnitsThisTick(nowTick) {
    if (sharedBudgetTick !== nowTick) {
        sharedBudgetTick = nowTick;
        sharedUnitsInTick = 0;
    }
    return sharedUnitsInTick;
}

function recordSharedUnits(nowTick, units) {
    if (sharedBudgetTick !== nowTick) {
        sharedBudgetTick = nowTick;
        sharedUnitsInTick = 0;
    }
    sharedUnitsInTick += units;
}

// this queues ungenerated chunks from fromRing to toRing into a spawn job
function appendSpawnJobRings(job, fromRing, toRing) {
    const dimId = job.dimId;
    for (let r = fromRing; r <= toRing; r++) {
        const offsets = getRingOffsets(r);
        for (let i = 0; i < offsets.length; i++) {
            const cx = job.cx0 + offsets[i].dx;
            const cz = job.cz0 + offsets[i].dz;
            if (isChunkGenerated(dimId, cx, cz)) continue;
            const dedupKey = `${dimId}:${cx},${cz}`;
            if (activeSpawnChunkKeys.has(dedupKey)) continue;
            activeSpawnChunkKeys.add(dedupKey);
            job.queue[job.queue.length] = { cx, cz, dedupKey, retries: 0 };
        }
    }
}

// this steps active background spawn-terrain jobs within the tick budget
function stepAsyncSpawnJobs() {
    if (activeSpawnJobs.size === 0) {
        if (spawnAsyncRunId !== null) {
            try {
                system.clearRun(spawnAsyncRunId);
            } catch {}
            spawnAsyncRunId = null;
        }
        return;
    }

    const tickStart = getHighResNow();
    const nowTick = getCurrentTick();
    let remainingUnits = Math.max(0, MAX_TICK_BUDGET_UNITS - getSharedUnitsThisTick(nowTick));
    if (remainingUnits <= 0) return;

    for (const [jobKey, job] of activeSpawnJobs) {
        const weight = getDimensionTickWeight(job.dimId);
        const maxForJob = Math.min(getDimensionMaxPlacements(job.dimId), Math.floor(remainingUnits / weight));
        if (maxForJob <= 0) continue;

        job.ticksElapsed++;
        const expired = job.ticksElapsed >= SPAWN_ASYNC_MAX_TICKS;
        let placedForJob = 0;

        if (!expired) {
            let inspected = 0;
            const initialLen = job.queue.length - job.head;
            while (job.head < job.queue.length && inspected < initialLen) {
                if (placedForJob >= maxForJob || remainingUnits < weight) break;
                if (getHighResNow() - tickStart >= MAX_TICK_BUDGET_MS) break;

                const item = job.queue[job.head++];
                inspected++;

                if (isChunkGenerated(job.dimId, item.cx, item.cz)) {
                    activeSpawnChunkKeys.delete(item.dedupKey);
                    continue;
                }

                if (!isChunkLoadedAt(job.dimension, item.cx, item.cz)) {
                    item.retries++;
                    if (item.retries < 40) {
                        job.queue[job.queue.length] = item;
                    } else {
                        activeSpawnChunkKeys.delete(item.dedupKey);
                    }
                    continue;
                }

                const ok = generateChunk(job.dimension, item.cx, item.cz);
                if (ok) {
                    placedForJob++;
                    remainingUnits -= weight;
                    recordSharedUnits(nowTick, weight);
                    job.placedTotal++;
                    activeSpawnChunkKeys.delete(item.dedupKey);
                } else {
                    item.retries++;
                    if (item.retries < 10 && !isChunkGenerated(job.dimId, item.cx, item.cz)) {
                        job.queue[job.queue.length] = item;
                    } else {
                        activeSpawnChunkKeys.delete(item.dedupKey);
                    }
                }
            }

            // reset the queue array once everything has been popped
            if (job.head > 32 && job.head >= job.queue.length) {
                job.queue.length = 0;
                job.head = 0;
            }
        }

        if (expired || job.head >= job.queue.length) {
            for (let i = job.head; i < job.queue.length; i++) {
                activeSpawnChunkKeys.delete(job.queue[i].dedupKey);
            }
            activeSpawnJobs.delete(jobKey);
            job.resolve(job.placedTotal);
        }

        if (remainingUnits <= 0) break;
        if (getHighResNow() - tickStart >= MAX_TICK_BUDGET_MS) break;
    }

    if (activeSpawnJobs.size === 0 && spawnAsyncRunId !== null) {
        try {
            system.clearRun(spawnAsyncRunId);
        } catch {}
        spawnAsyncRunId = null;
    }
}

function ensureSpawnAsyncRunner() {
    if (spawnAsyncRunId !== null) return;
    try {
        if (system && typeof system.runInterval === "function") {
            spawnAsyncRunId = system.runInterval(stepAsyncSpawnJobs, 1);
        }
    } catch {
        spawnAsyncRunId = null;
    }
}

// this queues outer spawn chunks to generate gradually over multiple ticks
export function generateSpawnTerrainAsync(dimension, chunkCenterX = 0, chunkCenterZ = 0, chunkRadius = 2) {
    if (!dimension || typeof dimension.placeFeature !== "function") {
        return Promise.resolve(0);
    }
    const dimId = dimension.id;
    const config = PLANET_WORLDGEN_CONFIG[dimId];
    if (!config) return Promise.resolve(0);

    const cx0 = Math.floor(chunkCenterX);
    const cz0 = Math.floor(chunkCenterZ);
    const maxRadius = Math.max(0, Math.floor(chunkRadius));
    const jobKey = `${dimId}:${cx0},${cz0}`;

    const existing = activeSpawnJobs.get(jobKey);
    if (existing) {
        if (maxRadius > existing.radius) {
            appendSpawnJobRings(existing, existing.radius + 1, maxRadius);
            existing.radius = maxRadius;
        }
        return existing.promise;
    }

    let resolveFn;
    const promise = new Promise((resolve) => {
        resolveFn = resolve;
    });

    const job = {
        dimension,
        dimId,
        cx0,
        cz0,
        radius: maxRadius,
        queue: [],
        head: 0,
        ticksElapsed: 0,
        placedTotal: 0,
        resolve: resolveFn,
        promise
    };

    appendSpawnJobRings(job, 0, maxRadius);

    if (job.queue.length === 0) {
        resolveFn(0);
        return promise;
    }

    activeSpawnJobs.set(jobKey, job);
    ensureSpawnAsyncRunner();
    return promise;
}

// this generates the center spawn chunk right away and queues the outer rings
export function generateSpawnTerrain(dimension, chunkCenterX = 0, chunkCenterZ = 0, chunkRadius = 2) {
    if (!dimension || typeof dimension.placeFeature !== "function") return;
    const dimId = dimension.id;
    const config = PLANET_WORLDGEN_CONFIG[dimId];
    if (!config) return;

    const cx0 = Math.floor(chunkCenterX);
    const cz0 = Math.floor(chunkCenterZ);
    const maxRadius = Math.max(0, Math.floor(chunkRadius));

    // generate the center chunk now so the landing spot is solid
    if (isChunkGenerated(dimId, cx0, cz0)) {
        if (!config.isVoidWorld && isChunkPhysicallyMissing(dimension, cx0, cz0)) {
            unmarkChunkGenerated(dimId, cx0, cz0);
            generateChunk(dimension, cx0, cz0);
        }
    } else {
        generateChunk(dimension, cx0, cz0);
    }

    // generate the surrounding rings in the background
    if (maxRadius >= 1) {
        generateSpawnTerrainAsync(dimension, cx0, cz0, maxRadius);
    }
}

// this tracks each player's last chunk and idle backoff state
export const playerChunkPositions = new Map();

// this wakes up idle players in a dimension so chunk scanning resumes
function wakePlayersInDimension(dimId) {
    for (const state of playerChunkPositions.values()) {
        if (dimId === null || state.dimId === dimId) {
            state.allLoadedDone = false;
            state.nextScanTick = 0;
            state.scanRing = 0;
            state.scanIndex = 0;
        }
    }
}

// scratch arrays reused each tick when scoring candidate chunks
const _ringCandidates = [];
let _candidateScores = new Float64Array(64);

function ensureScoreBuffer(size) {
    if (_candidateScores.length < size) {
        _candidateScores = new Float64Array(size);
    }
}

// this blends the player's look and movement direction into one heading
function resolvePlayerHeading(player) {
    let viewX = 0;
    let viewZ = 0;
    let hasView = false;
    try {
        if (typeof player.getViewDirection === "function") {
            const v = player.getViewDirection();
            if (v) {
                const hLen = Math.hypot(v.x, v.z);
                if (hLen > 0.05) {
                    viewX = v.x / hLen;
                    viewZ = v.z / hLen;
                    hasView = true;
                }
            }
        }
    } catch {}

    let moveX = 0;
    let moveZ = 0;
    let isMoving = false;
    try {
        if (typeof player.getVelocity === "function") {
            const vel = player.getVelocity();
            if (vel) {
                const speedSq = vel.x * vel.x + vel.z * vel.z;
                if (speedSq > 0.005) {
                    const speed = Math.sqrt(speedSq);
                    moveX = vel.x / speed;
                    moveZ = vel.z / speed;
                    isMoving = true;
                }
            }
        }
    } catch {}

    if (isMoving && hasView) {
        const dx = moveX * 0.65 + viewX * 0.35;
        const dz = moveZ * 0.65 + viewZ * 0.35;
        const len = Math.hypot(dx, dz);
        if (len > 0.05) {
            return { x: dx / len, z: dz / len, valid: true };
        }
    }
    if (hasView) return { x: viewX, z: viewZ, valid: true };
    if (isMoving) return { x: moveX, z: moveZ, valid: true };
    return { x: 0, z: 0, valid: false };
}

// this scans rings around one player and generates the closest needed chunks
function updatePlayerChunksInternal(player, radius, tickStart, maxPlacements, maxBudgetMs, checkBudget) {
    if (!player || player.isValid === false || !player.dimension || !player.location) return 0;
    const dim = player.dimension;
    const dimId = dim.id;
    const config = PLANET_WORLDGEN_CONFIG[dimId];
    if (!config) return 0;

    if (!legacyMigrationDone) ensureLegacyMigration();

    const centerChunkX = Math.floor(player.location.x / 16);
    const centerChunkZ = Math.floor(player.location.z / 16);
    const playerId = player.id || player.name;
    const nowTick = getCurrentTick();

    // pause scanning for a bit when the player has not moved and nearby chunks are done
    let state = playerChunkPositions.get(playerId);
    if (state !== undefined) {
        if (state.dimId === dimId && state.cx === centerChunkX && state.cz === centerChunkZ) {
            if (state.allLoadedDone && nowTick < state.nextScanTick) {
                return 0;
            }
        } else {
            state.dimId = dimId;
            state.cx = centerChunkX;
            state.cz = centerChunkZ;
            state.allLoadedDone = false;
            state.nextScanTick = 0;
            state.scanRing = 0;
            state.scanIndex = 0;
        }
    } else {
        state = {
            dimId,
            cx: centerChunkX,
            cz: centerChunkZ,
            nextScanTick: 0,
            allLoadedDone: false,
            scanRing: 0,
            scanIndex: 0
        };
        playerChunkPositions.set(playerId, state);
    }

    // check the player's current chunk once per session in case terrain went missing
    if (!config.isVoidWorld && !isSessionVerified(dimId, centerChunkX, centerChunkZ)) {
        if (isChunkLoadedAt(dim, centerChunkX, centerChunkZ)) {
            markSessionVerified(dimId, centerChunkX, centerChunkZ);
            if (isChunkGenerated(dimId, centerChunkX, centerChunkZ) && isChunkPhysicallyMissing(dim, centerChunkX, centerChunkZ)) {
                unmarkChunkGenerated(dimId, centerChunkX, centerChunkZ);
            }
        }
    }

    const maxRadius = Math.max(0, Math.floor(radius));
    const startRing = (state.scanRing >= 0 && state.scanRing <= maxRadius) ? state.scanRing : 0;
    let foundRing = -1;
    let hitCap = false;
    let resumeRing = 0;
    let resumeIndex = 0;

    // scan outward ring by ring and stop at the first ring with missing chunks
    for (let r = startRing; r <= maxRadius; r++) {
        if (getHighResNow() - tickStart >= maxBudgetMs) {
            hitCap = true;
            resumeRing = r;
            resumeIndex = (r === startRing) ? state.scanIndex : 0;
            break;
        }

        const offsets = getRingOffsets(r);
        const startIdx = (r === startRing && state.scanIndex < offsets.length) ? state.scanIndex : 0;
        _ringCandidates.length = 0;

        for (let i = startIdx; i < offsets.length; i++) {
            const off = offsets[i];
            const cx = centerChunkX + off.dx;
            const cz = centerChunkZ + off.dz;

            if (isChunkGenerated(dimId, cx, cz)) continue;

            // stop if we hit the per-tick chunk check cap
            if (checkBudget.remaining <= 0) {
                hitCap = true;
                resumeRing = r;
                resumeIndex = i;
                break;
            }
            checkBudget.remaining--;

            // skip chunks that are not loaded yet
            if (!isChunkLoadedAt(dim, cx, cz)) continue;

            _ringCandidates[_ringCandidates.length] = off;
        }

        if (_ringCandidates.length > 0) {
            foundRing = r;
            break;
        }
        if (hitCap) break;
    }

    const candidateCount = _ringCandidates.length;
    if (foundRing === -1 || candidateCount === 0) {
        _ringCandidates.length = 0;
        if (hitCap) {
            state.scanRing = resumeRing;
            state.scanIndex = resumeIndex;
        } else {
            state.scanRing = 0;
            state.scanIndex = 0;
            state.allLoadedDone = true;
            state.nextScanTick = nowTick + STATIONARY_BACKOFF_TICKS;
        }
        return 0;
    }

    state.scanRing = 0;
    state.scanIndex = 0;
    state.allLoadedDone = false;
    state.nextScanTick = 0;

    // place directly when only one chunk is left in this ring
    if (candidateCount === 1) {
        const off = _ringCandidates[0];
        _ringCandidates.length = 0;
        if (maxPlacements <= 0 || getHighResNow() - tickStart >= maxBudgetMs) {
            return 0;
        }
        return generateChunk(dim, centerChunkX + off.dx, centerChunkZ + off.dz) ? 1 : 0;
    }

    // favor chunks in front of where the player is looking or moving
    const heading = resolvePlayerHeading(player);
    ensureScoreBuffer(candidateCount);

    for (let i = 0; i < candidateCount; i++) {
        const off = _ringCandidates[i];
        let score = off.rawDistSq;
        if (heading.valid) {
            const dot = off.nx * heading.x + off.nz * heading.z;
            score -= dot * 60;
        }
        _candidateScores[i] = score;
    }

    // pick the best scoring chunks up to the tick limit
    let placedCount = 0;
    const limit = Math.min(maxPlacements, candidateCount);
    for (let p = 0; p < limit; p++) {
        if (getHighResNow() - tickStart >= maxBudgetMs) break;

        let bestIdx = -1;
        let bestScore = Infinity;
        for (let i = 0; i < candidateCount; i++) {
            const s = _candidateScores[i];
            if (s < bestScore) {
                bestScore = s;
                bestIdx = i;
            }
        }
        if (bestIdx === -1) break;
        _candidateScores[bestIdx] = Infinity;

        const off = _ringCandidates[bestIdx];
        if (generateChunk(dim, centerChunkX + off.dx, centerChunkZ + off.dz)) {
            placedCount++;
        }
    }

    _ringCandidates.length = 0;
    return placedCount;
}

// this scans and generates nearby chunks around a single player
export function updatePlayerChunks(
    player,
    radius = DEFAULT_RENDER_RADIUS,
    tickStart = getHighResNow(),
    maxPlacements = undefined,
    maxBudgetMs = MAX_TICK_BUDGET_MS,
    maxChecks = MAX_CHECKS_PER_TICK
) {
    const resolvedMaxPlacements = typeof maxPlacements === "number"
        ? maxPlacements
        : getDimensionMaxPlacements(player?.dimension?.id);
    return updatePlayerChunksInternal(
        player,
        radius,
        tickStart,
        resolvedMaxPlacements,
        maxBudgetMs,
        { remaining: maxChecks }
    );
}

let isCoordinatorRunning = false;
let coordinatorRunId = null;
let playerCursor = 0;
let cachedRenderRadius = DEFAULT_RENDER_RADIUS;
let lastHousekeepingTick = -DIRTY_FLUSH_INTERVAL_TICKS;

// this refreshes the chunk render radius from the world property
function refreshRenderRadius() {
    try {
        if (!world || typeof world.getDynamicProperty !== "function") return;
        const raw = world.getDynamicProperty("render_distance");
        if (typeof raw === "number" && Number.isFinite(raw)) {
            const clamped = Math.max(MIN_RENDER_RADIUS, Math.min(MAX_RENDER_RADIUS, Math.floor(raw)));
            if (clamped !== cachedRenderRadius) {
                cachedRenderRadius = clamped;
                wakePlayersInDimension(null);
            }
        }
    } catch {}
}

// this starts the main worldgen loop that shares ticks across all players
export function startWorldgenCoordinator() {
    if (isCoordinatorRunning) return coordinatorRunId;
    isCoordinatorRunning = true;

    wireWorldLoadMigration();

    try {
        world.afterEvents.playerLeave?.subscribe?.((event) => {
            if (event && event.playerId) {
                playerChunkPositions.delete(event.playerId);
            }
        });
    } catch {}

    coordinatorRunId = system.runInterval(() => {
        if (!legacyMigrationDone) {
            ensureLegacyMigration();
        }

        const nowTick = getCurrentTick();
        if (nowTick - lastHousekeepingTick >= DIRTY_FLUSH_INTERVAL_TICKS) {
            lastHousekeepingTick = nowTick;
            if (dirtyRegions.size > 0) {
                flushDirtyRegions();
            }
            refreshRenderRadius();
        }

        const players = world.getAllPlayers();
        const playerCount = players.length;
        if (playerCount === 0) return;

        const startTime = getHighResNow();
        let remainingUnits = Math.max(0, MAX_TICK_BUDGET_UNITS - getSharedUnitsThisTick(nowTick));
        if (remainingUnits <= 0) return;
        const checkBudget = { remaining: MAX_CHECKS_PER_TICK };

        if (playerCursor >= playerCount) {
            playerCursor = 0;
        }
        const startIndex = playerCursor;

        for (let step = 0; step < playerCount; step++) {
            const idx = (startIndex + step) % playerCount;
            const player = players[idx];
            if (!player || player.isValid === false || !player.dimension || !player.location) continue;
            const dimId = player.dimension.id;
            const config = PLANET_WORLDGEN_CONFIG[dimId];
            if (!config) continue;

            if (remainingUnits <= 0 || checkBudget.remaining <= 0) break;
            if (getHighResNow() - startTime >= MAX_TICK_BUDGET_MS) break;

            const weight = config.tickWeight ?? MAX_TICK_BUDGET_UNITS;
            const dimMax = config.maxPlacementsPerTick ?? MAX_PLACEMENTS_PER_TICK;
            const allowedPlacements = Math.min(dimMax, Math.floor(remainingUnits / weight));
            if (allowedPlacements <= 0) continue;

            const placed = updatePlayerChunksInternal(
                player,
                cachedRenderRadius,
                startTime,
                allowedPlacements,
                MAX_TICK_BUDGET_MS,
                checkBudget
            );
            if (placed > 0) {
                const spent = placed * weight;
                remainingUnits -= spent;
                recordSharedUnits(nowTick, spent);
            }

            // move to the next player for the next tick
            playerCursor = (idx + 1) % playerCount;

            if (remainingUnits <= 0) break;
            if (checkBudget.remaining <= 0) break;
            if (getHighResNow() - startTime >= MAX_TICK_BUDGET_MS) break;
        }
    }, COORDINATOR_INTERVAL_TICKS);

    return coordinatorRunId;
}
