// promethean tech
import {
    world,
    system,
    CommandPermissionLevel,
    CustomCommandParamType,
    CustomCommandStatus
} from "@minecraft/server";

const SKYBOX_ENTITY_ID = "cosmos:sky_box";
const PROP_SKY = "cosmos:sky";
const PROP_SKY_K = "cosmos:sky_k";
const OWNER_TAG_PREFIX = "cosmos_sky_owner:";
const NO_GRAVITY_TAG = "cosmos_no_gravity";

const SKY_VERTICAL_DEADBAND = 10.0;
const SKY_VERTICAL_SNAP_THRESHOLD = 96.0;
const SKY_HORIZONTAL_SNAP_THRESHOLD = 64.0;
const SKY_TELEPORT_EPSILON = 0.05;

const MIN_SKY_K = 1.0;
const MAX_SKY_K = 32.0;

// sky names in order matching cosmos:sky property values 1..5
export const SKIES = ["moon", "mars", "venus", "asteroids", "space_stations"];

// maps space dimensions to their sky name
export const DIMENSION_SKIES = Object.freeze({
    "cosmos:moon": "moon",
    "cosmos:mars": "mars",
    "cosmos:venus": "venus",
    "cosmos:asteroids": "asteroids",
    "cosmos:space_stations": "space_stations"
});

const CLEANUP_DIMENSION_IDS = [
    "minecraft:overworld",
    "minecraft:nether",
    "minecraft:the_end",
    ...Object.keys(DIMENSION_SKIES)
];

// this tracks each player's active skybox entity, anchor position, and overrides
const boxes = new Map();
const activeBoxIds = new Set();
const wanted = new Map();
const anchors = new Map();
const lastTeleportPos = new Map();
const lastDimensionId = new Map();
const skyKOverrides = new Map();

let isStarted = false;
let isCommandsRegistered = false;

// this returns the player's active sky name or null
export function getSky(player) {
    if (!player) return null;
    return wanted.get(player.id) ?? null;
}

// this sets per-player sky properties so only the owner sees their dome
function applyPropertyOverrides(player, box, skyIndex) {
    if (!player?.isValid || !box?.isValid) return;
    try {
        player.setPropertyOverrideForEntity(box, PROP_SKY, skyIndex);
    } catch {}
    const customK = skyKOverrides.get(player.id);
    if (customK !== undefined) {
        try {
            player.setPropertyOverrideForEntity(box, PROP_SKY_K, customK);
        } catch {}
    }
}

// this removes a player's skybox entity and clears its cached anchor
function removeBox(playerId, ownerPlayer = null) {
    const box = boxes.get(playerId);
    boxes.delete(playerId);
    anchors.delete(playerId);
    lastTeleportPos.delete(playerId);
    if (!box) return;
    activeBoxIds.delete(box.id);
    if (box.isValid) {
        if (ownerPlayer?.isValid) {
            try {
                ownerPlayer.setPropertyOverrideForEntity(box, PROP_SKY, 0);
            } catch {}
        }
        try {
            box.remove();
        } catch {}
    }
}

// this keeps the skybox anchor steady vertically during small jumps
function getStableLocation(player) {
    const at = player.getHeadLocation();
    const pid = player.id;
    const dimId = player.dimension.id;
    const prev = anchors.get(pid);

    if (
        !prev ||
        prev.dimId !== dimId ||
        Math.abs(at.y - prev.y) >= SKY_VERTICAL_SNAP_THRESHOLD ||
        Math.hypot(at.x - prev.x, at.z - prev.z) >= SKY_HORIZONTAL_SNAP_THRESHOLD
    ) {
        anchors.set(pid, { x: at.x, y: at.y, z: at.z, dimId });
        return { x: at.x, y: at.y, z: at.z };
    }

    let anchorY = prev.y;
    const dy = at.y - anchorY;
    if (Math.abs(dy) > SKY_VERTICAL_DEADBAND) {
        anchorY = dy > 0 ? at.y - SKY_VERTICAL_DEADBAND : at.y + SKY_VERTICAL_DEADBAND;
    }

    prev.x = at.x;
    prev.y = anchorY;
    prev.z = at.z;
    return { x: at.x, y: anchorY, z: at.z };
}

// this spawns or reuses the player's skybox entity in their current dimension
function ensureBox(player) {
    if (!player?.isValid || !player.dimension) return null;

    const existing = boxes.get(player.id);
    if (existing) {
        if (existing.isValid && existing.dimension.id === player.dimension.id) {
            return existing;
        }
        removeBox(player.id, player);
    }

    const spawnLoc = getStableLocation(player);
    let box;
    try {
        box = player.dimension.spawnEntity(SKYBOX_ENTITY_ID, spawnLoc);
    } catch {
        return null;
    }

    try {
        box.addTag(NO_GRAVITY_TAG);
    } catch {}
    try {
        box.addTag(OWNER_TAG_PREFIX + player.id);
    } catch {}
    try {
        box.setRotation({ x: 0, y: 0 });
    } catch {}

    boxes.set(player.id, box);
    activeBoxIds.add(box.id);
    lastTeleportPos.set(player.id, { x: spawnLoc.x, y: spawnLoc.y, z: spawnLoc.z });

    const skyName = wanted.get(player.id) ?? null;
    const skyIdx = skyName ? SKIES.indexOf(skyName) + 1 : 0;
    applyPropertyOverrides(player, box, skyIdx);
    return box;
}

// this switches a player's skybox or removes it when passed null
export function setSky(player, nameOrNull) {
    if (!player?.isValid) return;

    const name = nameOrNull ?? null;
    if (name !== null && !SKIES.includes(name)) {
        throw new Error(`[cosmos skybox] unknown sky "${name}"; valid skies: ${SKIES.join(", ")}`);
    }

    if (player.dimension?.id) {
        lastDimensionId.set(player.id, player.dimension.id);
    }
    wanted.set(player.id, name);

    if (name === null) {
        removeBox(player.id, player);
        return;
    }

    const skyIdx = SKIES.indexOf(name) + 1;
    const box = ensureBox(player);
    if (box?.isValid) {
        applyPropertyOverrides(player, box, skyIdx);
    }
}

// this adjusts the skybox scale per render-distance chunk for a player
export function setSkyRadiusPerChunk(player, k) {
    if (!player?.isValid || typeof k !== "number" || !Number.isFinite(k)) return;
    const clamped = Math.min(MAX_SKY_K, Math.max(MIN_SKY_K, k));
    skyKOverrides.set(player.id, clamped);
    const box = boxes.get(player.id);
    if (box?.isValid) {
        try {
            player.setPropertyOverrideForEntity(box, PROP_SKY_K, clamped);
        } catch {}
    }
}

// this matches a player's skybox to whatever dimension they are in
export function syncPlayerSky(player) {
    if (!player?.isValid || !player.dimension) return;
    const dimId = player.dimension.id;
    lastDimensionId.set(player.id, dimId);
    const skyName = Object.prototype.hasOwnProperty.call(DIMENSION_SKIES, dimId)
        ? DIMENSION_SKIES[dimId]
        : null;
    setSky(player, skyName);
}

// this removes leftover untracked skybox entities across dimensions
function cleanupOrphanSkyboxes() {
    for (const dimId of CLEANUP_DIMENSION_IDS) {
        let dim;
        try {
            dim = world.getDimension(dimId);
        } catch {
            continue;
        }
        let entities;
        try {
            entities = dim.getEntities({ type: SKYBOX_ENTITY_ID });
        } catch {
            continue;
        }
        for (const entity of entities) {
            if (entity?.isValid && !activeBoxIds.has(entity.id)) {
                try {
                    entity.remove();
                } catch {}
            }
        }
    }
}

// this syncs skies for every online player
function syncAllPlayers() {
    for (const player of world.getAllPlayers()) {
        if (player?.isValid) {
            syncPlayerSky(player);
        }
    }
}

// this registers the /cosmos:sky and /cosmos:skyk debug commands
function registerSkyCommands(customCommandRegistry) {
    if (!customCommandRegistry || isCommandsRegistered) return;
    isCommandsRegistered = true;

    try {
        customCommandRegistry.registerEnum("cosmos:sky_name", [...SKIES, "off"]);
    } catch {}

    try {
        customCommandRegistry.registerCommand(
            {
                name: "cosmos:sky",
                description: "Set your per-player Cosmos skybox (or 'off' to restore vanilla sky).",
                permissionLevel: CommandPermissionLevel.GameDirectors,
                mandatoryParameters: [
                    { name: "cosmos:sky_name", type: CustomCommandParamType.Enum }
                ]
            },
            (origin, name) => {
                const p = origin.sourceEntity;
                if (p?.typeId !== "minecraft:player") {
                    return { status: CustomCommandStatus.Failure, message: "Players only." };
                }
                const target = name === "off" ? null : name;
                system.run(() => {
                    if (p?.isValid) setSky(p, target);
                });
                return { status: CustomCommandStatus.Success };
            }
        );
    } catch {}

    try {
        customCommandRegistry.registerCommand(
            {
                name: "cosmos:skyk",
                description: "Calibrate skybox scale factor (blocks per render-distance chunk, 1.0..32.0).",
                permissionLevel: CommandPermissionLevel.GameDirectors,
                mandatoryParameters: [
                    { name: "k", type: CustomCommandParamType.Float }
                ]
            },
            (origin, k) => {
                const p = origin.sourceEntity;
                if (p?.typeId !== "minecraft:player") {
                    return { status: CustomCommandStatus.Failure, message: "Players only." };
                }
                system.run(() => {
                    if (p?.isValid) setSkyRadiusPerChunk(p, k);
                });
                return { status: CustomCommandStatus.Success };
            }
        );
    } catch {}
}

// this starts the skybox events and follow loop
export function startSkyboxManager() {
    if (isStarted) return;
    isStarted = true;

    try {
        system.beforeEvents.startup.subscribe((event) => {
            registerSkyCommands(event?.customCommandRegistry);
        });
    } catch {}

    // clean up leftover skyboxes when the world loads
    try {
        world.afterEvents.worldLoad.subscribe(() => {
            cleanupOrphanSkyboxes();
            syncAllPlayers();
        });
    } catch {}

    // run once on the first tick too in case scripts reloaded
    system.run(() => {
        cleanupOrphanSkyboxes();
        syncAllPlayers();
    });

    // remove stray skybox entities when old chunks load back in
    try {
        world.afterEvents.entityLoad.subscribe((event) => {
            const entity = event?.entity;
            if (!entity || entity.typeId !== SKYBOX_ENTITY_ID) return;
            if (activeBoxIds.has(entity.id)) return;
            system.run(() => {
                if (entity.isValid && !activeBoxIds.has(entity.id)) {
                    try {
                        entity.remove();
                    } catch {}
                }
            });
        });
    } catch {}

    world.afterEvents.playerSpawn.subscribe((event) => {
        const player = event?.player;
        if (!player?.isValid) return;
        const currentDimId = player.dimension?.id;
        const prevDimId = lastDimensionId.get(player.id);
        if (currentDimId && prevDimId && prevDimId === currentDimId && wanted.has(player.id)) {
            setSky(player, wanted.get(player.id));
        } else {
            syncPlayerSky(player);
        }
    });

    world.afterEvents.playerDimensionChange.subscribe((event) => {
        const player = event?.player;
        if (!player) return;
        system.run(() => {
            if (player?.isValid) {
                syncPlayerSky(player);
            }
        });
    });

    world.afterEvents.playerLeave.subscribe((event) => {
        const playerId = event?.playerId;
        if (!playerId) return;
        removeBox(playerId);
        wanted.delete(playerId);
        lastDimensionId.delete(playerId);
        skyKOverrides.delete(playerId);
    });

    // this moves each player's sky sphere with them every tick
    system.runInterval(() => {
        for (const player of world.getAllPlayers()) {
            if (!player?.isValid || !player.dimension) continue;

            const currentDimId = player.dimension.id;
            if (lastDimensionId.get(player.id) !== currentDimId) {
                syncPlayerSky(player);
            }

            const skyName = wanted.get(player.id) ?? null;
            if (!skyName) {
                if (boxes.has(player.id)) {
                    removeBox(player.id, player);
                }
                continue;
            }

            const box = ensureBox(player);
            if (!box?.isValid) continue;

            const target = getStableLocation(player);
            const lastPos = lastTeleportPos.get(player.id);
            if (
                lastPos &&
                Math.abs(target.x - lastPos.x) < SKY_TELEPORT_EPSILON &&
                Math.abs(target.y - lastPos.y) < SKY_TELEPORT_EPSILON &&
                Math.abs(target.z - lastPos.z) < SKY_TELEPORT_EPSILON
            ) {
                continue;
            }

            try {
                // keep same-dimension teleports without the dimension option so the sky does not bounce
                box.teleport(target, { rotation: { x: 0, y: 0 } });
                lastTeleportPos.set(player.id, { x: target.x, y: target.y, z: target.z });
            } catch {
                removeBox(player.id, player);
            }
        }
    }, 1);
}
