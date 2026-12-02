// this prepares landing zones, ticking areas, and fallback pads
import { world, system, BlockPermutation, BlockVolume } from "@minecraft/server";
import { COSMOS_DIMENSIONS } from "./dimensions.js";
import {
    generateSpawnTerrain,
    PLANET_WORLDGEN_CONFIG
} from "./worldgen.js";

export { generateSpawnTerrain };

export const SPAWN_COORDINATES = {
    "minecraft:overworld": { x: 0.5, y: 75, z: 0.5 },
    [COSMOS_DIMENSIONS.MOON]: { x: 0.5, y: 92, z: 0.5 },
    [COSMOS_DIMENSIONS.MARS]: { x: 0.5, y: 95, z: 0.5 },
    [COSMOS_DIMENSIONS.VENUS]: { x: 0.5, y: 80, z: 0.5 },
    [COSMOS_DIMENSIONS.ASTEROIDS]: { x: 0.5, y: 80, z: 0.5 },
    [COSMOS_DIMENSIONS.SPACE_STATIONS]: { x: -3.5, y: 72, z: -3.5 }
};

export const PLANET_DEFAULT_FLOORS = {
    [COSMOS_DIMENSIONS.MOON]: ["cosmos:moon_rock", "minecraft:stone"],
    [COSMOS_DIMENSIONS.MARS]: ["cosmos:mars_stone", "minecraft:red_sandstone", "minecraft:stone"],
    [COSMOS_DIMENSIONS.VENUS]: ["cosmos:venus_soft_rock", "cosmos:venus_hard_rock", "minecraft:basalt", "minecraft:stone"],
    [COSMOS_DIMENSIONS.ASTEROIDS]: ["cosmos:asteroids_rock", "minecraft:deepslate", "minecraft:stone"],
    [COSMOS_DIMENSIONS.SPACE_STATIONS]: ["minecraft:iron_block", "minecraft:smooth_stone"]
};

const spawnPlatformBuilt = new Set();
const activeSpawnPromises = new Map();
export const pendingAreaCleanups = new Map();

// this caches resolved block permutations so fill calls stay fast
const permutationCache = new Map();
const AIR_ONLY_FILTER = Object.freeze({ includeTypes: ["minecraft:air"] });
const NON_AIR_FILTER = Object.freeze({ excludeTypes: ["minecraft:air"] });

function resolveSinglePermutation(typeId) {
    if (!typeId) return null;
    if (permutationCache.has(typeId)) {
        return permutationCache.get(typeId);
    }
    try {
        const perm = BlockPermutation.resolve(typeId);
        if (perm) {
            permutationCache.set(typeId, perm);
            return perm;
        }
    } catch (e) {}
    return null;
}

function resolvePermutation(typeIds) {
    const candidates = Array.isArray(typeIds) ? typeIds : [typeIds];
    for (const typeId of candidates) {
        const perm = resolveSinglePermutation(typeId);
        if (perm) return perm;
    }
    return null;
}

// this builds one reusable ticking area id per player or dimension
export function makeTravelAreaId(contextId) {
    const safeId = String(contextId || "shared").replace(/[^a-zA-Z0-9_]/g, "_");
    return `cosmos_travel_${safeId}`;
}

// this finds the standing y coordinate above solid ground at x, z
export function findSolidSurfaceY(dimension, x, z, minY = 1, maxY = 200) {
    if (!dimension) return null;
    const bx = Math.floor(x);
    const bz = Math.floor(z);

    if (typeof dimension.isChunkLoaded === "function") {
        try {
            if (!dimension.isChunkLoaded({ x: bx, y: 0, z: bz })) return null;
        } catch (e) {
            return null;
        }
    }

    if (typeof dimension.getTopmostBlock === "function") {
        try {
            const top = dimension.getTopmostBlock({ x: bx, z: bz });
            return (top && top.isValid !== false && !top.isAir && top.location && top.location.y >= minY)
                ? top.location.y + 1
                : null;
        } catch (e) {
            // fall back to scanning downward if getTopmostBlock fails
        }
    }

    for (let y = maxY; y >= minY; y--) {
        try {
            const b = dimension.getBlock({ x: bx, y, z: bz });
            if (b && b.isValid && !b.isAir) {
                return y + 1;
            }
        } catch (e) {}
    }

    return null;
}

// this searches outward in a square spiral to find solid ground
export function findNearestSolidSurface(dimension, centerX, centerZ, searchRadius = 0) {
    const cx = Math.floor(centerX);
    const cz = Math.floor(centerZ);

    const directY = findSolidSurfaceY(dimension, cx, cz);
    if (directY !== null) {
        return { x: cx + 0.5, y: directY, z: cz + 0.5 };
    }

    if (searchRadius <= 0) return null;

    for (let r = 2; r <= searchRadius; r += 2) {
        for (let dx = -r; dx <= r; dx += 2) {
            for (let dz = -r; dz <= r; dz += 2) {
                if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                const y = findSolidSurfaceY(dimension, cx + dx, cz + dz);
                if (y !== null) {
                    return { x: cx + dx + 0.5, y, z: cz + dz + 0.5 };
                }
            }
        }
    }

    return null;
}

// this clears a 3x4x3 air pocket above the landing spot
function clearHeadroom(dimension, cx, floorY, cz) {
    const airPerm = resolveSinglePermutation("minecraft:air");
    if (!airPerm || !dimension) return;
    const bx0 = Math.floor(cx);
    const by0 = Math.floor(floorY);
    const bz0 = Math.floor(cz);
    const minH = dimension.heightRange?.min ?? -64;
    const maxH = (dimension.heightRange?.max ?? 320) - 1;
    const yFrom = Math.max(minH, by0 + 1);
    const yTo = Math.min(maxH, by0 + 4);
    if (yFrom > yTo) return;

    try {
        dimension.fillBlocks(
            new BlockVolume(
                { x: bx0 - 1, y: yFrom, z: bz0 - 1 },
                { x: bx0 + 1, y: yTo, z: bz0 + 1 }
            ),
            airPerm,
            { blockFilter: NON_AIR_FILTER, ignoreChunkBoundErrors: true }
        );
    } catch (e) {}
}

// this builds a 5x5 landing pad and clears space above it
export function buildLandingPlatform(dimension, cx = 0, floorY = 65, cz = 0, blockType = "minecraft:smooth_stone") {
    if (!dimension) return;

    const floorPerm = resolvePermutation(blockType) || resolveSinglePermutation("minecraft:stone");
    const airPerm = resolveSinglePermutation("minecraft:air");
    const baseX = Math.floor(cx);
    const baseY = Math.floor(floorY);
    const baseZ = Math.floor(cz);
    const minH = dimension.heightRange?.min ?? -64;
    const maxH = (dimension.heightRange?.max ?? 320) - 1;

    if (floorPerm && baseY >= minH && baseY <= maxH) {
        try {
            dimension.fillBlocks(
                new BlockVolume(
                    { x: baseX - 2, y: baseY, z: baseZ - 2 },
                    { x: baseX + 2, y: baseY, z: baseZ + 2 }
                ),
                floorPerm,
                { blockFilter: AIR_ONLY_FILTER, ignoreChunkBoundErrors: true }
            );
        } catch (e) {}
    }

    if (airPerm) {
        const yFrom = Math.max(minH, baseY + 1);
        const yTo = Math.min(maxH, baseY + 4);
        if (yFrom <= yTo) {
            try {
                dimension.fillBlocks(
                    new BlockVolume(
                        { x: baseX - 2, y: yFrom, z: baseZ - 2 },
                        { x: baseX + 2, y: yTo, z: baseZ + 2 }
                    ),
                    airPerm,
                    { blockFilter: NON_AIR_FILTER, ignoreChunkBoundErrors: true }
                );
            } catch (e) {}
        }
    }
}

// this removes a temporary ticking area if it exists
export function removeTickingAreaSafe(dimension, areaId) {
    if (!areaId) return;
    if (world.tickingAreaManager) {
        try {
            if (world.tickingAreaManager.hasTickingArea(areaId)) {
                world.tickingAreaManager.removeTickingArea(areaId);
            }
        } catch (e) {}
        return;
    }
    try {
        dimension?.runCommand?.(`tickingarea remove ${areaId}`);
    } catch (e) {}
}

export function cancelTickingAreaCleanup(areaId) {
    if (!areaId || !pendingAreaCleanups.has(areaId)) return;
    try {
        system.clearRun(pendingAreaCleanups.get(areaId));
    } catch (e) {}
    pendingAreaCleanups.delete(areaId);
}

export function scheduleTickingAreaCleanup(dimension, areaId, delayTicks) {
    if (!areaId) return;
    cancelTickingAreaCleanup(areaId);

    const handle = system.runTimeout(() => {
        pendingAreaCleanups.delete(areaId);
        removeTickingAreaSafe(dimension, areaId);
    }, Math.max(1, delayTicks));

    pendingAreaCleanups.set(areaId, handle);
}

// this loads chunks around a landing spot, generates terrain or a station, and finds solid ground
export async function prepareLandingZone(dimension, centerX = 0, centerZ = 0, options = {}) {
    const dim = typeof dimension === "string" ? world.getDimension(dimension) : dimension;
    const fallbackY = options.fallbackY ?? 80;
    if (!dim) {
        return { x: Math.floor(centerX) + 0.5, y: fallbackY, z: Math.floor(centerZ) + 0.5, foundTerrain: false, areaId: "" };
    }

    const dimId = dim.id;
    const chunkRadius = Math.max(0, Math.min(2, options.chunkRadius ?? 1));
    const releaseDelayTicks = options.releaseDelayTicks ?? 50;
    const centerChunkX = Math.floor(centerX / 16);
    const centerChunkZ = Math.floor(centerZ / 16);
    const areaId = options.areaId || makeTravelAreaId(options.playerId || dimId);

    cancelTickingAreaCleanup(areaId);
    removeTickingAreaSafe(dim, areaId);

    // this creates a temporary ticking area and shrinks the radius if capacity is low
    let createdArea = false;
    const radiiToTry = chunkRadius >= 2 ? [2, 1, 0] : chunkRadius === 1 ? [1, 0] : [0];
    if (world.tickingAreaManager?.createTickingArea) {
        for (const r of radiiToTry) {
            const from = {
                x: (centerChunkX - r) * 16,
                y: 0,
                z: (centerChunkZ - r) * 16
            };
            const to = {
                x: (centerChunkX + r + 1) * 16 - 1,
                y: 160,
                z: (centerChunkZ + r + 1) * 16 - 1
            };
            const areaOpts = { dimension: dim, from, to };
            try {
                if (typeof world.tickingAreaManager.hasCapacity === "function" && !world.tickingAreaManager.hasCapacity(areaOpts)) {
                    continue;
                }
                await world.tickingAreaManager.createTickingArea(areaId, areaOpts);
                createdArea = true;
                break;
            } catch (e) {}
        }
    }
    if (!createdArea && !world.tickingAreaManager && typeof dim.runCommand === "function") {
        try {
            const cx = Math.floor(centerX);
            const cz = Math.floor(centerZ);
            dim.runCommand(`tickingarea add circle ${cx} 80 ${cz} ${Math.max(1, chunkRadius)} ${areaId}`);
        } catch (e) {}
    }

    try {
        // this handles placing and checking the orbital space station
        if (dimId === COSMOS_DIMENSIONS.SPACE_STATIONS) {
            const stLoc = options.stationLocation || { x: 0, y: 65, z: 0 };
            const deckCheckX = Math.floor(stLoc.x) - 3;
            const deckCheckZ = Math.floor(stLoc.z) - 3;

            let existingSurfaceY = findSolidSurfaceY(dim, deckCheckX, deckCheckZ, 1, 160);
            if (!options.stationAlreadyGenerated && existingSurfaceY === null) {
                try {
                    dim.placeFeature("cosmos:station_feature", {
                        x: Math.floor(stLoc.x),
                        y: Math.floor(stLoc.y),
                        z: Math.floor(stLoc.z)
                    });
                } catch (e) {}
                existingSurfaceY = findSolidSurfaceY(dim, deckCheckX, deckCheckZ, 1, 160);
            }

            if (existingSurfaceY !== null) {
                return {
                    x: deckCheckX + 0.5,
                    y: Math.max(existingSurfaceY, Math.floor(stLoc.y) + 2),
                    z: deckCheckZ + 0.5,
                    foundTerrain: true,
                    areaId
                };
            }

            const safeFloorY = Math.floor(stLoc.y) + 1;
            if (options.buildFallbackPlatform !== false) {
                buildLandingPlatform(dim, deckCheckX, safeFloorY, deckCheckZ, options.fallbackBlock || PLANET_DEFAULT_FLOORS[dimId]);
            }
            return {
                x: deckCheckX + 0.5,
                y: safeFloorY + 1,
                z: deckCheckZ + 0.5,
                foundTerrain: false,
                areaId
            };
        }

        // this generates planetary terrain around the landing spot
        try {
            generateSpawnTerrain(dim, centerChunkX, centerChunkZ, chunkRadius);
        } catch (e) {}

        const config = PLANET_WORLDGEN_CONFIG[dimId];

        // this looks for the generated ground surface
        const searchRadius = options.searchSolidRadius ?? (dimId === COSMOS_DIMENSIONS.ASTEROIDS ? 12 : 0);
        const surface = findNearestSolidSurface(dim, centerX, centerZ, searchRadius);
        const floorPalette = options.fallbackBlock || PLANET_DEFAULT_FLOORS[dimId] || ["minecraft:smooth_stone"];

        if (surface) {
            if (options.forcePlatform) {
                buildLandingPlatform(dim, Math.floor(surface.x), Math.floor(surface.y) - 1, Math.floor(surface.z), floorPalette);
            } else if (options.clearHeadroom) {
                clearHeadroom(dim, Math.floor(surface.x), Math.floor(surface.y) - 1, Math.floor(surface.z));
            }
            return {
                x: surface.x,
                y: surface.y,
                z: surface.z,
                foundTerrain: true,
                areaId
            };
        }

        // this builds a fallback pad if the column is still empty void
        const targetX = Math.floor(centerX);
        const targetZ = Math.floor(centerZ);
        const resolvedFallbackY = config?.surfaceFallbackY ?? fallbackY;
        if (options.buildFallbackPlatform !== false) {
            buildLandingPlatform(dim, targetX, resolvedFallbackY - 1, targetZ, floorPalette);
        }

        return {
            x: targetX + 0.5,
            y: resolvedFallbackY,
            z: targetZ + 0.5,
            foundTerrain: false,
            areaId
        };
    } finally {
        scheduleTickingAreaCleanup(dim, areaId, releaseDelayTicks);
    }
}

// this prepares the default spawn platform once per dimension
export async function ensureDimensionSpawn(dimension, options = {}) {
    const dim = typeof dimension === "string" ? world.getDimension(dimension) : dimension;
    if (!dim) return { x: 0.5, y: 90, z: 0.5 };

    const dimId = dim.id;
    if (spawnPlatformBuilt.has(dimId)) {
        return SPAWN_COORDINATES[dimId] || { x: 0.5, y: 90, z: 0.5 };
    }
    if (activeSpawnPromises.has(dimId)) {
        return activeSpawnPromises.get(dimId);
    }

    if (dimId === "minecraft:overworld") {
        let surfaceY = 75;
        const foundY = findSolidSurfaceY(dim, 0, 0, 1, 200);
        if (foundY !== null) surfaceY = foundY;
        const coords = { x: 0.5, y: surfaceY, z: 0.5 };
        SPAWN_COORDINATES[dimId] = coords;
        spawnPlatformBuilt.add(dimId);
        return coords;
    }

    const promise = (async () => {
        try {
            const isStation = dimId === COSMOS_DIMENSIONS.SPACE_STATIONS;
            const defaultSpawn = SPAWN_COORDINATES[dimId] || { x: 0.5, y: 80, z: 0.5 };
            const areaId = options.areaId || makeTravelAreaId(options.playerId || dimId);
            const result = await prepareLandingZone(dim, 0, 0, {
                areaId,
                chunkRadius: options.chunkRadius ?? 1,
                releaseDelayTicks: options.releaseDelayTicks ?? 50,
                fallbackY: defaultSpawn.y,
                fallbackBlock: PLANET_DEFAULT_FLOORS[dimId] || ["minecraft:smooth_stone"],
                stationLocation: isStation ? { x: 0, y: 65, z: 0 } : undefined,
                buildFallbackPlatform: true,
                forcePlatform: !isStation,
                clearHeadroom: true,
                searchSolidRadius: dimId === COSMOS_DIMENSIONS.ASTEROIDS ? 12 : 0
            });

            const spawnCoords = { x: result.x, y: result.y, z: result.z };
            SPAWN_COORDINATES[dimId] = spawnCoords;
            spawnPlatformBuilt.add(dimId);
            return spawnCoords;
        } finally {
            activeSpawnPromises.delete(dimId);
        }
    })();

    activeSpawnPromises.set(dimId, promise);
    return promise;
}
