import { world, system } from "@minecraft/server";
import { Planet } from "../GalacticraftPlanets.js";
import { place_parachest } from "../../core/machines/blocks/Parachest.js";
import { set_items_to_vehicle } from "../../core/vehicles/Vehicle.js";
import { saved_rocket_items, dismount } from "../../api/player/liftoff.js";
import { COSMOS_DIMENSIONS } from "../dimensions.js";
import { applySpaceClearFog } from "../fog_manager.js";
import { prepareLandingZone, findSolidSurfaceY, makeTravelAreaId } from "../platform.js";

export class SpaceStations extends Planet {
    constructor() {
        super();
        this._type = "stations";
        this._dimensionId = COSMOS_DIMENSIONS.SPACE_STATIONS;
        this._range = { start: { x: -30000000, z: -30000000 }, end: { x: 30000000, z: 30000000 } };
        this._gravity = 0.0;
        this._center = { x: 0, z: 0 };
        this._time = { length: 1, day: 1 };
        this._fuelMultiplier = 0.9;
        this._solarEnergyMultiplier = 2;
    }

    async launching(player, data = {}, loaded = false) {
        if (!player || !player.isValid) return;

        const stations_dimension = world.getDimension(COSMOS_DIMENSIONS.SPACE_STATIONS);
        if (!stations_dimension) return;

        applySpaceClearFog(player);

        const stationLoc = data?.station?.location || { x: 0, y: 70, z: 0 };
        const { x, y, z } = stationLoc;
        const travelAreaId = makeTravelAreaId(player.id);

        if (loaded) {
            player.setDynamicProperty("dimension", undefined);
            // Release any rocket launch input/camera locks cleanly upon arriving at station
            try {
                dismount(player);
            } catch (e) {}
            player.addTag("in_space");
            player.addTag("ableToOxygen");

            // Ensure station structure is placed inside a loaded ticking area if not already generated
            if (!data?.station?.is_generated) {
                try {
                    await prepareLandingZone(stations_dimension, x - 6, z - 4, {
                        areaId: travelAreaId,
                        chunkRadius: 1,
                        releaseDelayTicks: 60,
                        stationLocation: stationLoc,
                        stationAlreadyGenerated: false,
                        buildFallbackPlatform: true,
                        fallbackY: (y ?? 70) + 1,
                        fallbackBlock: ["minecraft:iron_block", "minecraft:smooth_stone"]
                    });
                } catch (e) {}
                if (data.station) data.station.is_generated = true;
            }

            if (!player.isValid) return;
            spawnStationParachest(stations_dimension, stationLoc, data);
            return;
        }

        // Pre-allocate ticking area and place station_feature BEFORE teleporting player into void
        let prepResult = null;
        try {
            prepResult = await prepareLandingZone(stations_dimension, x - 6, z - 4, {
                areaId: travelAreaId,
                chunkRadius: 1,
                releaseDelayTicks: 60,
                stationLocation: stationLoc,
                stationAlreadyGenerated: data?.station?.is_generated === true,
                buildFallbackPlatform: true,
                fallbackY: (y ?? 70) + 1,
                fallbackBlock: ["minecraft:iron_block", "minecraft:smooth_stone"]
            });
            if (data.station) data.station.is_generated = true;
        } catch (e) {}

        if (!player.isValid) return;

        const targetLoc = {
            x: x - 3,
            y: prepResult?.y ?? ((y ?? 70) + 2),
            z: z - 3
        };

        if (player.dimension.id === COSMOS_DIMENSIONS.SPACE_STATIONS) {
            player.setDynamicProperty("dimension", undefined);
            player.teleport(targetLoc, { dimension: stations_dimension });
            system.runTimeout(() => {
                if (player?.isValid) this.launching(player, data, true);
            }, 5);
            return;
        }

        player.setDynamicProperty("dimension", JSON.stringify(data));
        player.teleport(targetLoc, { dimension: stations_dimension });
    }
}

// this spawns the station parachest and lowers it down onto the deck
function spawnStationParachest(dimension, stationLoc, data) {
    const dropX = stationLoc.x - 11.5;
    const dropZ = stationLoc.z - 4.5;
    const deckY = findSolidSurfaceY(dimension, dropX, dropZ, 1, 180) ?? ((stationLoc.y ?? 70) + 1);
    const maxY = dimension.heightRange?.max ?? 320;
    const startY = Math.min(maxY - 12, Math.max(deckY + 45, (stationLoc.y ?? 70) + 70));

    let parachest;
    try {
        parachest = dimension.spawnEntity("cosmos:parachute_chest_entity", {
            x: dropX,
            y: startY,
            z: dropZ
        });
        parachest.setProperty("cosmos:parachute", 11);
    } catch (e) {
        // Fallback: place parachest directly on the station deck if entity spawn fails
        finalizeStationParachest(dimension, { x: dropX, y: deckY, z: dropZ }, data);
        return;
    }

    let ticks = 0;
    const parachest_falling = system.runInterval(() => {
        ticks++;
        if (!parachest || !parachest.isValid) {
            system.clearRun(parachest_falling);
            return;
        }

        const loc = parachest.location;
        let hitSolid = false;
        try {
            const below = dimension.getBlock({
                x: Math.floor(loc.x),
                y: Math.floor(loc.y - 0.2),
                z: Math.floor(loc.z)
            });
            if (below && below.isValid && !below.isAir) {
                hitSolid = true;
            }
        } catch (e) {}

        const landed = hitSolid || parachest.isOnGround || loc.y <= deckY + 0.2 || ticks > 400;
        if (landed) {
            system.clearRun(parachest_falling);
            const finalY = Math.max(Math.floor(loc.y), Math.floor(deckY), -64);
            const placeLoc = {
                x: Math.floor(loc.x) + 0.5,
                y: finalY,
                z: Math.floor(loc.z) + 0.5
            };
            try {
                parachest.remove();
            } catch (e) {}
            finalizeStationParachest(dimension, placeLoc, data);
            return;
        }

        // Smooth controlled descent overriding 0-G counter-gravity drift
        try {
            parachest.clearVelocity();
            parachest.applyImpulse({ x: 0, y: -0.35, z: 0 });
        } catch (e) {}
    });
}

function finalizeStationParachest(dimension, placeLoc, data) {
    const rawSize = typeof data?.size === "number" ? data.size : 2;
    const invSize = Math.max(0, rawSize - 2);
    const fuel = data?.fuel ?? 0;
    const rocketTypeId = data?.typeId ?? "cosmos:rocket_tier_1";
    const items = data?.id !== undefined ? saved_rocket_items.get(data.id) : undefined;
    if (data?.id !== undefined) saved_rocket_items.delete(data.id);

    try {
        const parachest_block = place_parachest(fuel, dimension, placeLoc, invSize, 11);
        system.runTimeout(() => {
            try {
                if (parachest_block && parachest_block.isValid) {
                    set_items_to_vehicle(parachest_block, invSize, items, rocketTypeId);
                }
            } catch (e) {}
        }, 5);
    } catch (e) {}
}
