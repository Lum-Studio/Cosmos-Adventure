import { world, system } from "@minecraft/server";
import { Planet } from "../GalacticraftPlanets.js";
import { saved_rocket_items, rocket_nametags, dismount } from "../../api/player/liftoff.js";
import { set_items_to_vehicle } from "../../core/vehicles/Vehicle.js";
import { save_dynamic_object } from "../../api/utils.js";
import { COSMOS_DIMENSIONS } from "../dimensions.js";
import { applySpaceClearFog } from "../fog_manager.js";
import {
    prepareLandingZone,
    findNearestSolidSurface,
    buildLandingPlatform,
    makeTravelAreaId
} from "../platform.js";

export class Asteroids extends Planet {
    constructor() {
        super();
        this._type = "asteroids";
        this._dimensionId = COSMOS_DIMENSIONS.ASTEROIDS;
        this._range = { start: { x: -30000000, z: -30000000 }, end: { x: 30000000, z: 30000000 } };
        this._gravity = 0.05;
        this._center = { x: 0, z: 0 };
        this._time = { length: 24000, day: 12000 };
        this._fuelMultiplier = 0.9;
        this._solarEnergyMultiplier = 0.77;
    }

    async launching(player, data = {}, loaded = false) {
        if (!player || !player.isValid) return;

        applySpaceClearFog(player);

        if (loaded) {
            asteroids_entry_pod(player, data);
            return;
        }

        const targetDim = world.getDimension(COSMOS_DIMENSIONS.ASTEROIDS);
        if (!targetDim) return;

        const baseX = Math.round(Math.random() * 16 - 8);
        const baseZ = Math.round(Math.random() * 16 - 8);

        let landing = { x: baseX + 0.5, y: 80, z: baseZ + 0.5, foundTerrain: false };
        try {
            landing = await prepareLandingZone(targetDim, baseX, baseZ, {
                areaId: makeTravelAreaId(player.id),
                chunkRadius: 1,
                releaseDelayTicks: 60,
                fallbackY: 80,
                fallbackBlock: ["cosmos:asteroids_rock", "minecraft:deepslate", "minecraft:stone"],
                buildFallbackPlatform: true,
                searchSolidRadius: 12,
                clearHeadroom: true
            });
        } catch (e) {}

        if (!player.isValid) return;

        data.landingPos = { x: landing.x, y: landing.y, z: landing.z };

        const maxY = targetDim.heightRange?.max ?? 320;
        const entryLoc = {
            x: landing.x,
            y: Math.min(240, Math.min(maxY - 12, landing.y + 110)),
            z: landing.z
        };

        if (player.dimension.id === COSMOS_DIMENSIONS.ASTEROIDS) {
            player.setDynamicProperty("dimension", undefined);
            player.teleport(entryLoc, { dimension: targetDim });
            system.runTimeout(() => {
                if (player?.isValid) asteroids_entry_pod(player, data);
            }, 5);
            return;
        }

        player.setDynamicProperty("dimension", JSON.stringify(data));
        player.teleport(entryLoc, { dimension: targetDim });
    }
}

function asteroids_entry_pod(player, data = {}, load = true) {
    if (!player || !player.isValid) return;

    const dim = player.dimension;

    // make sure there is solid rock or a pad under the entry pod
    let targetPos = data?.landingPos;
    if (!targetPos || typeof targetPos.y !== "number") {
        const found = findNearestSolidSurface(dim, player.location.x, player.location.z, 12);
        if (found) {
            targetPos = found;
        } else {
            const fx = Math.floor(player.location.x);
            const fz = Math.floor(player.location.z);
            buildLandingPlatform(dim, fx, 79, fz, ["cosmos:asteroids_rock", "minecraft:deepslate", "minecraft:stone"]);
            targetPos = { x: fx + 0.5, y: 80, z: fz + 0.5 };
        }
    } else {
        // Double-check the target column still has a solid floor
        const check = findNearestSolidSurface(dim, targetPos.x, targetPos.z, 0);
        if (!check) {
            buildLandingPlatform(
                dim,
                Math.floor(targetPos.x),
                Math.floor(targetPos.y) - 1,
                Math.floor(targetPos.z),
                ["cosmos:asteroids_rock", "minecraft:deepslate", "minecraft:stone"]
            );
        } else {
            targetPos = { x: targetPos.x, y: check.y, z: targetPos.z };
        }
    }

    player.inputPermissions.setPermissionCategory(2, false);
    player.inputPermissions.setPermissionCategory(6, false);
    player.setProperty("cosmos:rotation_x", 90);

    const items_to_set = data?.id !== undefined ? saved_rocket_items.get(data.id) : undefined;
    if (data?.id !== undefined) saved_rocket_items.delete(data.id);

    const rawSize = typeof data?.size === "number" ? data.size : 2;
    const size = Math.max(0, rawSize - 2);
    const invKey = rocket_nametags[size] !== undefined ? size : 0;
    const group = "cosmos:inv" + invKey;
    const fuel = data?.fuel ?? 0;
    const rocketTypeId = data?.typeId ?? "cosmos:rocket_tier_3";

    const maxY = dim.heightRange?.max ?? 320;
    const spawnY = Math.min(240, Math.min(maxY - 12, targetPos.y + 90));

    const pod = dim.spawnEntity("cosmos:lander", {
        x: targetPos.x,
        y: spawnY,
        z: targetPos.z
    });

    pod.triggerEvent("cosmos:lander_gravity_disable");
    player.teleport({ x: targetPos.x, y: spawnY, z: targetPos.z });
    pod.teleport({ x: targetPos.x, y: spawnY, z: targetPos.z });
    pod.getComponent("minecraft:rideable").addRider(player);
    player.camera.setCamera("minecraft:follow_orbit", { radius: 20 });
    player.setDynamicProperty("dimension", undefined);
    player.removeTag("ableToOxygen");

    let is_load = load;
    let loadTicks = 0;
    let podConfigured = false;
    let speed = -0.75;
    let ticks = 0;
    const camera = player.getRotation();

    const finishLanding = (landLoc) => {
        if (pod?.isValid) {
            pod.setProperty("cosmos:rotation_x", 0);
            pod.clearVelocity();
            pod.getComponent("minecraft:rideable")?.ejectRider(player);
            pod.triggerEvent("cosmos:rideable_false");
            save_dynamic_object(pod, { fuel }, "vehicle_data");
            set_items_to_vehicle(pod, invKey, items_to_set, rocketTypeId);
            pod.triggerEvent("cosmos:lander_gravity_enable");
        }
        if (player?.isValid) {
            player.inputPermissions.setPermissionCategory(2, true);
            player.addTag("ableToOxygen");
            player.addTag("in_space");
            dismount(player);
            if (landLoc) {
                try {
                    player.teleport({ x: landLoc.x, y: landLoc.y + 0.5, z: landLoc.z }, { dimension: dim });
                } catch (e) {}
            }
        }
    };

    const pod_flight = system.runInterval(() => {
        if (!player || !player.isValid) {
            system.clearRun(pod_flight);
            return;
        }
        if (!pod || !pod.isValid) {
            dismount(player);
            system.clearRun(pod_flight);
            return;
        }
        if (!podConfigured) {
            podConfigured = true;
            pod.triggerEvent(group);
            pod.nameTag = "§f§u§e§l§_§c§h§e§s§t§" + rocket_nametags[invKey];
        }
        if (is_load) {
            loadTicks++;
            const new_camera = player.getRotation();
            if (new_camera.x != camera.x || new_camera.y != camera.y || loadTicks > 60) {
                is_load = false;
            }
            return;
        }

        ticks++;

        const heightAboveTarget = pod.location.y - targetPos.y;

        // handle jump thrusters and slow down near the landing pad
        if (player.inputInfo.getButtonState("Jump") == "Pressed") {
            speed = Math.min(speed + 0.035, -0.15);
        } else if (heightAboveTarget < 16) {
            speed = Math.max(-0.35, Math.min(speed + 0.025, -0.22));
        } else {
            speed = Math.max(speed - 0.012, -1.1);
        }

        const translatedSpeed = {
            rawtext: [
                { translate: "gui.lander.velocity" },
                { text: ": " },
                { text: `${Math.round(speed * 1000) / 100}` },
                { text: " " },
                { translate: "gui.lander.velocityu" }
            ]
        };
        player.onScreenDisplay.setTitle(" ", { fadeInDuration: 0, fadeOutDuration: 0, stayDuration: 2, subtitle: translatedSpeed });

        // steer the pod back toward the landing pad
        const dx = targetPos.x - pod.location.x;
        const dz = targetPos.z - pod.location.z;
        const steerX = Math.max(-0.15, Math.min(0.15, dx * 0.12));
        const steerZ = Math.max(-0.15, Math.min(0.15, dz * 0.12));

        pod.setProperty("cosmos:rotation_x", 0);
        pod.setProperty("cosmos:rotation_y", Math.floor((ticks * 2) % 360));
        pod.clearVelocity();
        pod.applyImpulse({ x: steerX, y: speed, z: steerZ });

        // Guard against overshooting an asteroid edge into void
        if (pod.location.y < Math.max(12, targetPos.y - 16)) {
            pod.teleport({ x: targetPos.x, y: targetPos.y + 1, z: targetPos.z });
            finishLanding(targetPos);
            system.clearRun(pod_flight);
            return;
        }

        // Touchdown detection
        const velY = pod.getVelocity().y;
        if ((ticks > 15 && velY === 0) || pod.location.y <= targetPos.y + 1.2 || ticks > 500) {
            const safeLandY = Math.max(pod.location.y, targetPos.y);
            const landLoc = { x: pod.location.x, y: safeLandY, z: pod.location.z };
            finishLanding(landLoc);
            system.clearRun(pod_flight);
        }
    });
}
