// this handles planetary fog when players switch dimensions
import { world, system } from "@minecraft/server";
import { COSMOS_DIMENSIONS } from "./dimensions.js";

export const MARS_FOG_ID = "cosmos:mars_fog";
export const MARS_FOG_TAG = "mars";

export const VENUS_FOG_ID = "cosmos:venus_fog";
export const VENUS_FOG_TAG = "venus";

export const SPACE_CLEAR_FOG_ID = "cosmos:space_clear_fog";
export const SPACE_CLEAR_FOG_TAG = "cosmos_space_clear";

export const DIMENSION_FOG_MAP = {
    [COSMOS_DIMENSIONS.MARS]: { fogId: MARS_FOG_ID, tag: MARS_FOG_TAG },
    [COSMOS_DIMENSIONS.VENUS]: { fogId: VENUS_FOG_ID, tag: VENUS_FOG_TAG },
    [COSMOS_DIMENSIONS.MOON]: { fogId: SPACE_CLEAR_FOG_ID, tag: SPACE_CLEAR_FOG_TAG },
    [COSMOS_DIMENSIONS.ASTEROIDS]: { fogId: SPACE_CLEAR_FOG_ID, tag: SPACE_CLEAR_FOG_TAG },
    [COSMOS_DIMENSIONS.SPACE_STATIONS]: { fogId: SPACE_CLEAR_FOG_ID, tag: SPACE_CLEAR_FOG_TAG }
};

export const ALL_COSMOS_FOG_TAGS = [
    MARS_FOG_TAG,
    VENUS_FOG_TAG,
    SPACE_CLEAR_FOG_TAG
];

// this tracks each player's current fog tag and pending resync timers
export const activePlayerFogTag = new Map();
export const activeMarsFogPlayers = new Set();
const syncedPlayers = new Set();
const pendingFogResyncTimers = new Map();

// this reads, pushes, and removes fog tags on a player
function readActiveFogTags(player) {
    try {
        if (player.fogSettings && typeof player.fogSettings.getTags === "function") {
            return player.fogSettings.getTags();
        }
    } catch (e) {}
    return null;
}

function pushFogNative(player, fogId, tag) {
    if (player.fogSettings && typeof player.fogSettings.push === "function") {
        try {
            player.fogSettings.push(fogId, tag);
            return true;
        } catch (e) {
            return false;
        }
    }

    try {
        if (typeof player.runCommand === "function") {
            player.runCommand(`fog @s push ${fogId} ${tag}`);
            return true;
        }
    } catch (e) {}

    return false;
}

function removeFogTagNative(player, tag, preFetchedTags = undefined) {
    if (player.fogSettings && typeof player.fogSettings.remove === "function") {
        const activeTags = preFetchedTags !== undefined ? preFetchedTags : readActiveFogTags(player);
        if (activeTags !== null && !activeTags.includes(tag)) {
            return true;
        }
        try {
            player.fogSettings.remove(tag);
            return true;
        } catch (e) {
            return false;
        }
    }

    try {
        if (typeof player.runCommand === "function") {
            player.runCommand(`fog @s remove ${tag}`);
            return true;
        }
    } catch (e) {}

    return false;
}

// this cancels a pending delayed fog resync for a player
export function cancelPendingFogResync(playerId) {
    const existing = pendingFogResyncTimers.get(playerId);
    if (existing !== undefined) {
        try {
            system.clearRun(existing);
        } catch (e) {}
        pendingFogResyncTimers.delete(playerId);
    }
}

// this schedules one delayed fog resync after a dimension swap or spawn
export function scheduleFogResync(player, delayTicks = 5) {
    if (!player || !player.isValid) return;
    const playerId = player.id;
    cancelPendingFogResync(playerId);
    const handle = system.runTimeout(() => {
        pendingFogResyncTimers.delete(playerId);
        if (player?.isValid) syncPlayerFog(player);
    }, Math.max(1, delayTicks));
    pendingFogResyncTimers.set(playerId, handle);
}

// this removes all cosmos fog tags from a player
export function clearAllCosmosFogs(player) {
    if (!player || !player.isValid) return;
    const activeTags = readActiveFogTags(player);
    for (const tag of ALL_COSMOS_FOG_TAGS) {
        removeFogTagNative(player, tag, activeTags);
    }
    activePlayerFogTag.delete(player.id);
    activeMarsFogPlayers.delete(player.id);
}

export const removeDimensionFog = clearAllCosmosFogs;

// this swaps a player onto one cosmos fog layer and clears the rest
export function applyFogLayer(player, fogId, tag) {
    if (!player || !player.isValid) return;

    const activeTags = readActiveFogTags(player);
    if (activeTags !== null) {
        const hasDesired = activeTags.includes(tag);
        const hasWrongCosmosTag = ALL_COSMOS_FOG_TAGS.some(t => t !== tag && activeTags.includes(t));
        if (hasDesired && !hasWrongCosmosTag) {
            activePlayerFogTag.set(player.id, tag);
            if (tag === MARS_FOG_TAG) {
                activeMarsFogPlayers.add(player.id);
            } else {
                activeMarsFogPlayers.delete(player.id);
            }
            return;
        }
    }

    for (const otherTag of ALL_COSMOS_FOG_TAGS) {
        removeFogTagNative(player, otherTag, activeTags);
    }

    if (pushFogNative(player, fogId, tag)) {
        activePlayerFogTag.set(player.id, tag);
        if (tag === MARS_FOG_TAG) {
            activeMarsFogPlayers.add(player.id);
        } else {
            activeMarsFogPlayers.delete(player.id);
        }
    }
}

// this applies the right fog for a dimension or clears it in vanilla worlds
export function applyDimensionFog(player, dimId) {
    if (!player || !player.isValid) return;
    const resolvedDimId = dimId || player.dimension?.id;
    const desired = resolvedDimId ? DIMENSION_FOG_MAP[resolvedDimId] : undefined;
    if (!desired) {
        clearAllCosmosFogs(player);
        return;
    }
    applyFogLayer(player, desired.fogId, desired.tag);
}

// this applies mars dust fog
export function applyMarsFog(player) {
    applyFogLayer(player, MARS_FOG_ID, MARS_FOG_TAG);
}

// this removes mars dust fog
export function removeMarsFog(player) {
    if (!player || !player.isValid) return;
    removeFogTagNative(player, MARS_FOG_TAG);
    activeMarsFogPlayers.delete(player.id);
    if (activePlayerFogTag.get(player.id) === MARS_FOG_TAG) {
        activePlayerFogTag.delete(player.id);
    }
}

// this applies thick venus fog
export function applyVenusFog(player) {
    applyFogLayer(player, VENUS_FOG_ID, VENUS_FOG_TAG);
}

// this removes venus fog
export function removeVenusFog(player) {
    if (!player || !player.isValid) return;
    removeFogTagNative(player, VENUS_FOG_TAG);
    if (activePlayerFogTag.get(player.id) === VENUS_FOG_TAG) {
        activePlayerFogTag.delete(player.id);
    }
}

// this applies clear space fog to hide the overworld horizon
export function applySpaceClearFog(player) {
    applyFogLayer(player, SPACE_CLEAR_FOG_ID, SPACE_CLEAR_FOG_TAG);
}

// this removes clear space fog
export function removeSpaceClearFog(player) {
    if (!player || !player.isValid) return;
    removeFogTagNative(player, SPACE_CLEAR_FOG_TAG);
    if (activePlayerFogTag.get(player.id) === SPACE_CLEAR_FOG_TAG) {
        activePlayerFogTag.delete(player.id);
    }
}

// this checks the player's current fog stack and fixes it if it drifted
export function syncPlayerFog(player, overrideDimId) {
    if (!player || !player.isValid) return;
    const dimId = overrideDimId || player.dimension?.id;
    if (!dimId) return;

    const desired = DIMENSION_FOG_MAP[dimId] || null;
    const nativeTags = readActiveFogTags(player);
    const firstSync = !syncedPlayers.has(player.id);
    syncedPlayers.add(player.id);

    if (!desired) {
        const hasAnyCosmosTag = nativeTags
            ? ALL_COSMOS_FOG_TAGS.some(t => nativeTags.includes(t))
            : (activePlayerFogTag.has(player.id) || firstSync);

        if (hasAnyCosmosTag) {
            clearAllCosmosFogs(player);
        } else {
            activePlayerFogTag.delete(player.id);
            activeMarsFogPlayers.delete(player.id);
        }
        return;
    }

    if (nativeTags) {
        const hasDesired = nativeTags.includes(desired.tag);
        const hasWrongCosmosTag = ALL_COSMOS_FOG_TAGS.some(t => t !== desired.tag && nativeTags.includes(t));

        if (!hasDesired || hasWrongCosmosTag) {
            applyFogLayer(player, desired.fogId, desired.tag);
        } else {
            activePlayerFogTag.set(player.id, desired.tag);
            if (desired.tag === MARS_FOG_TAG) {
                activeMarsFogPlayers.add(player.id);
            } else {
                activeMarsFogPlayers.delete(player.id);
            }
        }
        return;
    }

    const currentTag = activePlayerFogTag.get(player.id);
    if (currentTag !== desired.tag || firstSync) {
        applyFogLayer(player, desired.fogId, desired.tag);
    }
}

let isFogManagerStarted = false;

// this starts the fog events and periodic sync loop
export function startFogManager() {
    if (isFogManagerStarted) return;
    isFogManagerStarted = true;

    try {
        world.afterEvents.playerDimensionChange?.subscribe?.((event) => {
            const { player, toDimension } = event;
            if (!player || !player.isValid) return;
            const targetDimId = toDimension?.id;
            applyDimensionFog(player, targetDimId);
            // run a delayed resync in case the client drops fog during dimension load
            scheduleFogResync(player, 5);
        });
    } catch (e) {}

    try {
        world.afterEvents.playerSpawn?.subscribe?.((event) => {
            const { player } = event;
            if (!player) return;
            scheduleFogResync(player, 10);
        });
    } catch (e) {}

    try {
        world.afterEvents.playerLeave?.subscribe?.((event) => {
            cancelPendingFogResync(event.playerId);
            activePlayerFogTag.delete(event.playerId);
            activeMarsFogPlayers.delete(event.playerId);
            syncedPlayers.delete(event.playerId);
        });
    } catch (e) {}

    // this checks all players once a second so fog stays in sync
    system.runInterval(() => {
        try {
            for (const player of world.getAllPlayers()) {
                if (player?.isValid) syncPlayerFog(player);
            }
        } catch (e) {}
    }, 20);
}
