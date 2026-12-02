import { world, system } from "@minecraft/server";
import { Planet } from "../GalacticraftPlanets.js";
import { saved_rocket_items, rocket_nametags, dismount } from "../../api/player/liftoff.js";
import { set_items_to_vehicle } from "../../core/vehicles/Vehicle.js";
import { save_dynamic_object } from "../../api/utils.js";
import { COSMOS_DIMENSIONS } from "../dimensions.js";
import { applyVenusFog } from "../fog_manager.js";
import { prepareLandingZone, findSolidSurfaceY, makeTravelAreaId } from "../platform.js";

export class Venus extends Planet {
    constructor() {
        super();
        this._type = "venus";
        this._dimensionId = COSMOS_DIMENSIONS.VENUS;
        this._range = { start: { x: -30000000, z: -30000000 }, end: { x: 30000000, z: 30000000 } };
        this._gravity = 8.87;
        this._center = { x: 0, z: 0 };
        this._time = { length: 24000, day: 12000 };
        this._fuelMultiplier = 0.9;
        this._solarEnergyMultiplier = 2.37;
    }

    async launching(player, data = {}, loaded = false) {
        if (!player || !player.isValid) return;

        applyVenusFog(player);

        if (loaded) {
            venus_balloons_descent(player, data);
            return;
        }

        const targetDim = world.getDimension(COSMOS_DIMENSIONS.VENUS);
        if (!targetDim) return;

        const loc = {
            x: Math.round(Math.random() * 20 - 10) + 0.5,
            y: 260,
            z: Math.round(Math.random() * 20 - 10) + 0.5
        };

        try {
            await prepareLandingZone(targetDim, loc.x, loc.z, {
                areaId: makeTravelAreaId(player.id),
                chunkRadius: 1,
                releaseDelayTicks: 60,
                fallbackY: 80,
                fallbackBlock: ["cosmos:venus_soft_rock", "cosmos:venus_hard_rock", "minecraft:basalt", "minecraft:stone"],
                buildFallbackPlatform: true
            });
        } catch (e) {}

        if (!player.isValid) return;

        if (player.dimension.id === COSMOS_DIMENSIONS.VENUS) {
            player.setDynamicProperty("dimension", undefined);
            player.teleport(loc, { dimension: targetDim });
            system.runTimeout(() => {
                if (player?.isValid) venus_balloons_descent(player, data);
            }, 5);
            return;
        }

        player.setDynamicProperty("dimension", JSON.stringify(data));
        player.teleport(loc, { dimension: targetDim });
    }
}

function get_venus_bounce_motion(motion, hits) {
    // venus slows down bounces faster than mars
    const mag = (1 / hits) * 2.6;
    motion.x = (Math.random() - 0.5) * (mag / 3.5);
    motion.y = Math.min(mag, 1.4);
    motion.z = (Math.random() - 0.5) * (mag / 3.5);
    return motion;
}

function venus_balloons_descent(player, data = {}, load = true) {
    if (!player || !player.isValid) return;

    let ground_hits = 0;
    let ground_tick = 0;
    const max_bounces = 8;
    const rotation_pitch_speed = (Math.random() - 0.5) * 1.4;
    const rotation_yaw_speed = Math.random() * 1.5;

    let rotation_pitch = 0;
    let rotation_yaw = 0;
    let motion = { x: 0, y: 0, z: 0 };

    player.inputPermissions.setPermissionCategory(2, false);
    player.inputPermissions.setPermissionCategory(6, false);

    const items_to_set = data?.id !== undefined ? saved_rocket_items.get(data.id) : undefined;
    if (data?.id !== undefined) saved_rocket_items.delete(data.id);

    const rawSize = typeof data?.size === "number" ? data.size : 2;
    const size = Math.max(0, rawSize - 2);
    const invKey = rocket_nametags[size] !== undefined ? size : 0;
    const group = "cosmos:inv" + invKey;
    const fuel = data?.fuel ?? 0;
    const rocketTypeId = data?.typeId ?? "cosmos:rocket_tier_3";

    const spawnY = Math.min(250, (player.dimension.heightRange?.max ?? 320) - 10);
    const landing_balloons = player.dimension.spawnEntity("cosmos:landing_balloons", {
        x: player.location.x,
        y: spawnY,
        z: player.location.z
    });

    const entryAltitude = 650;
    landing_balloons.triggerEvent("cosmos:lander_gravity_disable");
    player.teleport({ x: player.location.x, y: entryAltitude, z: player.location.z });
    landing_balloons.teleport({ x: player.location.x, y: entryAltitude, z: player.location.z });
    landing_balloons.getComponent("minecraft:rideable").addRider(player);
    player.camera.setCamera("minecraft:follow_orbit", { radius: 20 });
    player.setDynamicProperty("dimension", undefined);
    player.removeTag("ableToOxygen");

    let is_load = load;
    let loadTicks = 0;
    let balloonsConfigured = false;
    const camera = player.getRotation();
    let t = 0;

    const descent_loop = system.runInterval(() => {
        if (!player || !player.isValid) {
            system.clearRun(descent_loop);
            return;
        }
        if (!landing_balloons || !landing_balloons.isValid) {
            dismount(player);
            system.clearRun(descent_loop);
            return;
        }
        if (!balloonsConfigured) {
            balloonsConfigured = true;
            landing_balloons.triggerEvent(group);
            landing_balloons.nameTag = "§f§u§e§l§_§c§h§e§s§t§" + rocket_nametags[invKey];
        }
        if (is_load) {
            loadTicks++;
            const new_camera = player.getRotation();
            if (new_camera.x != camera.x || new_camera.y != camera.y || loadTicks > 60) {
                is_load = false;
            }
            return;
        }

        t++;
        if (t < 30) return;

        // Void safety recovery
        if (landing_balloons.location.y < 10) {
            const safeY = findSolidSurfaceY(landing_balloons.dimension, landing_balloons.location.x, landing_balloons.location.z, 1, 200) ?? 80;
            landing_balloons.teleport({ x: landing_balloons.location.x, y: safeY + 1, z: landing_balloons.location.z });
            motion.y = -0.2;
        }

        rotation_pitch += rotation_pitch_speed;
        rotation_yaw += rotation_yaw_speed;
        if (rotation_pitch > 20) rotation_pitch = 20;
        if (rotation_pitch < -20) rotation_pitch = -20;
        if (rotation_yaw > 360) rotation_yaw -= 360;
        if (rotation_yaw < 0) rotation_yaw += 360;

        if (ground_hits === 0 && ground_tick === 0) {
            // cap falling speed in venus atmosphere
            motion.y = -Math.min(Math.max(landing_balloons.location.y / 65, 0.35), 2.2);
        } else if (ground_hits < max_bounces && ground_tick === 0) {
            motion.x *= 0.92;
            motion.z *= 0.92;
            motion.y = motion.y * 0.92 - 0.11;
        }

        if (landing_balloons.location.y < 480 && landing_balloons.getVelocity().y === 0) {
            ground_tick++;
        }

        if (ground_tick >= 2) {
            ground_tick = 0;
            ground_hits++;
            if (ground_hits >= max_bounces) {
                player.inputPermissions.setPermissionCategory(2, true);
                landing_balloons.clearVelocity();
                player.addTag("ableToOxygen");
                player.addTag("in_space");
                dismount(player);
                landing_balloons.getComponent("minecraft:rideable").ejectRider(player);
                landing_balloons.triggerEvent("cosmos:rideable_false");
                save_dynamic_object(landing_balloons, { fuel }, "vehicle_data");
                set_items_to_vehicle(landing_balloons, invKey, items_to_set, rocketTypeId);

                landing_balloons.triggerEvent("cosmos:lander_gravity_enable");
                system.clearRun(descent_loop);
                return;
            } else {
                motion = get_venus_bounce_motion(motion, ground_hits);
            }
        }

        landing_balloons.setProperty("cosmos:rotation_x", rotation_pitch);
        landing_balloons.setProperty("cosmos:rotation_y", rotation_yaw);
        landing_balloons.clearVelocity();
        landing_balloons.applyImpulse({ x: motion.x, y: motion.y, z: motion.z });
    });
}
