// this handles safe planet teleports and void fall recovery
import { world, system } from "@minecraft/server";
import { COSMOS_DIMENSIONS, COSMOS_DIMENSION_SET } from "./dimensions.js";
import {
    SPAWN_COORDINATES,
    findSolidSurfaceY,
    makeTravelAreaId,
    removeTickingAreaSafe,
    cancelTickingAreaCleanup,
    scheduleTickingAreaCleanup,
    pendingAreaCleanups
} from "./platform.js";
import { syncPlayerFog, scheduleFogResync } from "./fog_manager.js";
import {
    generateChunk,
    generatedChunks,
    unmarkChunkGenerated,
    PLANET_WORLDGEN_CONFIG
} from "./worldgen.js";

export const activeTravelTimeouts = pendingAreaCleanups;

// this loads a ticking area around the target and teleports the player safely
export async function teleportPlayerSafely(player, targetDimId, targetLocation, options = {}) {
    if (!player || !player.isValid) return;

    const dimension = typeof targetDimId === "string" ? world.getDimension(targetDimId) : targetDimId;
    if (!dimension) return;

    const areaId = options.areaId || makeTravelAreaId(player.id);
    const skipTickingArea = Boolean(options.skipTickingArea);
    const releaseDelayTicks = options.releaseDelayTicks ?? 50;

    if (!skipTickingArea) {
        cancelTickingAreaCleanup(areaId);
        removeTickingAreaSafe(dimension, areaId);

        const centerChunkX = Math.floor(Math.floor(targetLocation.x) / 16);
        const centerChunkZ = Math.floor(Math.floor(targetLocation.z) / 16);
        const chunkRadius = Math.max(0, Math.min(1, options.chunkRadius ?? 1));
        const radii = chunkRadius >= 1 ? [1, 0] : [0];

        if (world.tickingAreaManager?.createTickingArea) {
            for (const r of radii) {
                const opts = {
                    dimension,
                    from: { x: (centerChunkX - r) * 16, y: 0, z: (centerChunkZ - r) * 16 },
                    to: { x: (centerChunkX + r + 1) * 16 - 1, y: 160, z: (centerChunkZ + r + 1) * 16 - 1 }
                };
                try {
                    if (typeof world.tickingAreaManager.hasCapacity === "function" && !world.tickingAreaManager.hasCapacity(opts)) {
                        continue;
                    }
                    await world.tickingAreaManager.createTickingArea(areaId, opts);
                    break;
                } catch (areaErr) {}
            }
        }
    }

    try {
        if (!player.isValid) return;

        if (typeof player.addEffect === "function") {
            try {
                player.addEffect("slow_falling", 50, { showParticles: false, amplifier: 0 });
                player.addEffect("resistance", 50, { showParticles: false, amplifier: 4 });
            } catch (e) {}
        }

        try {
            player.teleport(targetLocation, { dimension });
        } catch (teleportErr) {
            try {
                player.teleport(targetLocation);
            } catch (e) {}
        }

        try {
            syncPlayerFog(player, dimension.id);
            scheduleFogResync(player, 5);
        } catch (e) {}

        if (typeof player.playSound === "function") {
            try {
                player.playSound("portal.travel", { pitch: 1.2, volume: 1.0 });
            } catch (e) {}
        }
    } finally {
        if (!skipTickingArea) {
            scheduleTickingAreaCleanup(dimension, areaId, releaseDelayTicks);
        }
    }
}

// this catches players falling below y=0 and warps them back to solid ground
export function checkAndRecoverVoidFall(player) {
    if (!player || !player.isValid || !player.dimension || !player.location) return false;

    try {
        const dim = player.dimension;
        const dimId = dim.id;
        if (!COSMOS_DIMENSION_SET.has(dimId)) return false;

        // space stations let players fall back to earth instead
        if (dimId === COSMOS_DIMENSIONS.SPACE_STATIONS) return false;

        if (player.location.y < 0) {
            try {
                const cx = Math.floor(player.location.x / 16);
                const cz = Math.floor(player.location.z / 16);

                if (PLANET_WORLDGEN_CONFIG[dimId]) {
                    unmarkChunkGenerated?.(dimId, cx, cz);
                    generatedChunks.delete(`${dimId}:${cx},${cz}`);
                    try {
                        generateChunk(dim, cx, cz);
                    } catch (e) {}
                }

                let recoverLoc = SPAWN_COORDINATES[dimId] || { x: 0.5, y: 92, z: 0.5 };
                const surfaceY = findSolidSurfaceY(dim, player.location.x, player.location.z, 1, 200);
                if (surfaceY !== null) {
                    recoverLoc = { x: player.location.x, y: surfaceY, z: player.location.z };
                }

                try {
                    if (typeof player.clearVelocity === "function") {
                        player.clearVelocity();
                    }
                } catch (e) {}

                if (typeof player.addEffect === "function") {
                    player.addEffect("slow_falling", 50, { showParticles: false, amplifier: 0 });
                    player.addEffect("resistance", 50, { showParticles: false, amplifier: 4 });
                }

                player.teleport(recoverLoc, { dimension: dim });

                if (typeof player.playSound === "function") {
                    player.playSound("portal.travel", { pitch: 1.5, volume: 1.0 });
                }

                if (typeof player.onScreenDisplay?.setActionBar === "function") {
                    player.onScreenDisplay.setActionBar("[Cosmos] Void Boundary Recovery");
                }

                return true;
            } catch (e) {
                return false;
            }
        }
    } catch (e) {
        return false;
    }

    return false;
}

let isVoidLoopRunning = false;

// this starts the loop that watches for players falling into the void
export function startVoidRecoveryLoop() {
    if (isVoidLoopRunning) return;
    isVoidLoopRunning = true;

    try {
        world.afterEvents.playerLeave?.subscribe?.((event) => {
            const areaId = makeTravelAreaId(event.playerId);
            cancelTickingAreaCleanup(areaId);
            removeTickingAreaSafe(null, areaId);
        });
    } catch (e) {}

    return system.runInterval(() => {
        try {
            for (const player of world.getAllPlayers()) {
                try {
                    checkAndRecoverVoidFall(player);
                } catch (e) {}
            }
        } catch (e) {}
    }, 10);
}
