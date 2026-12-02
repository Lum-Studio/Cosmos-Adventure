import { world, system } from "@minecraft/server";
import { isUnderground } from "../api/utils.js";
import { COSMOS_DIMENSION_SET } from "./dimensions.js";
import { return_to_earth } from "./dimensions/Overworld.js";

export class Planet {
    constructor() {
        this._type = "";
        this._dimensionId = "";
        this._gravity = 9.8;
        this._range = { start: { x: -30000000, z: -30000000 }, end: { x: 30000000, z: 30000000 } };
        this._time = { length: 24000, day: 12000 };
        this._center = { x: 0, z: 0 };
        this._fuelMultiplier = 1.0;
        this._solarEnergyMultiplier = 1.0;
    }
    get type() {
        return this._type;
    }
    get dimensionId() {
        return this._dimensionId;
    }
    get range() {
        return {
            start: { x: this._range.start.x, z: this._range.start.z },
            end: { x: this._range.end.x, z: this._range.end.z }
        };
    }
    get center() {
        return {
            x: this._center.x,
            z: this._center.z
        };
    }
    get time() {
        return this._time;
    }
    get gravity() {
        return this._gravity;
    }
    get fuelMultiplier() {
        return this._fuelMultiplier;
    }
    get solarEnergyMultiplier() {
        return this._solarEnergyMultiplier;
    }
    offset(location) {
        return {
            x: location.x - this._center.x,
            y: location.y,
            z: location.z - this._center.z
        };
    }
    getTimeOfDay() {
        return world.getAbsoluteTime() % (this._time?.length || 24000);
    }
}

// this caches player coords so standing still does not spam the actionbar
const COORDS_KEEPALIVE_TICKS = 35;
const lastDisplayedCoords = new Map();

// Returns the coordinates that should be displayed on the screen
function planet_coords(entity, planetOverride, hasPlanetOverride = false) {
    const planet = hasPlanetOverride ? planetOverride : entity.getPlanet();
    return planet?.offset(entity.location) || entity.location;
}

export function coords_loop(player, ...rest) {
    if (!player || !player.isValid || !player.location) return;
    const hasPlanet = rest.length > 0;
    let { x, y, z } = planet_coords(player, hasPlanet ? rest[0] : undefined, hasPlanet);
    x = Math.floor(x);
    y = Math.floor(y + 0.000001);
    z = Math.floor(z);

    const dimId = player.dimension?.id || "";
    const tick = system.currentTick;
    const prev = lastDisplayedCoords.get(player.id);
    if (
        prev &&
        prev.x === x &&
        prev.y === y &&
        prev.z === z &&
        prev.dimId === dimId &&
        (tick - prev.tick) < COORDS_KEEPALIVE_TICKS
    ) {
        return;
    }

    lastDisplayedCoords.set(player.id, { x, y, z, dimId, tick });
    player.onScreenDisplay.setActionBar(`Position: ${x}, ${y}, ${z}`);
}

world.afterEvents.playerLeave?.subscribe?.((event) => {
    if (event?.playerId) {
        lastDisplayedCoords.delete(event.playerId);
    }
});

world.afterEvents.gameRuleChange.subscribe(({ rule, value }) => {
    if (rule === "showCoordinates") {
        lastDisplayedCoords.clear();
        if (value === false) {
            world.getAllPlayers().forEach(player => {
                if (player?.isValid) player.onScreenDisplay.setActionBar(`§.`);
            });
        }
    }
});

world.afterEvents.playerDimensionChange.subscribe((data) => {
    const player = data?.player;
    if (!player || !player.isValid) return;
    lastDisplayedCoords.delete(player.id);

    const raw = player.getDynamicProperty("dimension");
    if (!raw || typeof raw !== "string") return;
    player.setDynamicProperty("dimension", undefined);

    let player_data;
    try {
        player_data = JSON.parse(raw);
    } catch (e) {
        return;
    }
    if (!player_data || !player_data.type) return;

    if (player_data.type !== "overworld") {
        const planet = world.getPlanet(player_data.type) || player.getPlanet();
        if (planet && typeof planet.launching === "function") {
            planet.launching(player, player_data, true);
        }
    } else {
        return_to_earth(player, player_data, player_data.place_parachest ?? true);
    }
});

// System of cleaning evolved space mobs spawned during planetary daylight
const evolved_mobs = [
    "cosmos:evolved_zombie",
    "cosmos:evolved_creeper",
    "cosmos:evolved_skeleton",
    "cosmos:evolved_spider"
];

world.afterEvents.entitySpawn.subscribe(({ entity, cause }) => {
    try {
        if (!entity || !entity.isValid) return;
        if (cause !== "Spawned" || !evolved_mobs.includes(entity.typeId)) return;

        const planet = entity.getPlanet();
        if (!planet) return;

        if (planet.getTimeOfDay() < (planet.time?.day ?? 12000) && !isUnderground(entity)) {
            entity.remove();
        } else if (entity.typeId !== "cosmos:evolved_creeper" && entity.typeId !== "cosmos:evolved_spider") {
            entity.addTag("hostile_space_mob");
        }
    } catch (e) {}
});

world.afterEvents.worldLoad.subscribe(() => {
    system.runInterval(() => {
        let activeCosmosDims;
        try {
            const players = world.getAllPlayers();
            if (!players || players.length === 0) return;
            activeCosmosDims = new Set();
            for (let i = 0; i < players.length; i++) {
                const player = players[i];
                if (!player || !player.isValid) continue;
                const dimId = player.dimension?.id;
                if (dimId && COSMOS_DIMENSION_SET.has(dimId)) {
                    activeCosmosDims.add(dimId);
                }
            }
        } catch (e) {
            return;
        }

        if (activeCosmosDims.size === 0) return;

        for (const dimId of activeCosmosDims) {
            try {
                const dim = world.getDimension(dimId);
                if (!dim) continue;
                const mobs = dim.getEntities({ tags: ["hostile_space_mob"] });
                for (const mob of mobs) {
                    if (!mob || !mob.isValid) continue;
                    const planet = mob.getPlanet();
                    if (planet && !isUnderground(mob) && planet.getTimeOfDay() < (planet.time?.day ?? 12000)) {
                        mob.setOnFire(10);
                    }
                }
            } catch (e) {}
        }
    }, 100);
});
