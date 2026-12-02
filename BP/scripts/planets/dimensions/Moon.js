import { world, system } from "@minecraft/server";
import { Planet } from "../GalacticraftPlanets.js";
import { dismount, rocket_nametags, saved_rocket_items } from "../../api/player/liftoff.js";
import { set_items_to_vehicle } from "../../core/vehicles/Vehicle.js";
import { save_dynamic_object } from "../../api/utils.js";
import { COSMOS_DIMENSIONS } from "../dimensions.js";
import { applySpaceClearFog } from "../fog_manager.js";
import { prepareLandingZone, findSolidSurfaceY, makeTravelAreaId } from "../platform.js";

export class Moon extends Planet {
    constructor() {
        super();
        this._type = "moon";
        this._dimensionId = COSMOS_DIMENSIONS.MOON;
        this._range = { start: { x: -30000000, z: -30000000 }, end: { x: 30000000, z: 30000000 } };
        this._gravity = 1.62;
        this._center = { x: 0, z: 0 };
        this._time = { length: 192000, day: 96000 };
        this._fuelMultiplier = 0.7;
        this._solarEnergyMultiplier = 1.4;
    }

    async launching(player, data = {}, loaded = false) {
        if (!player || !player.isValid) return;

        applySpaceClearFog(player);

        if (loaded) {
            moon_lander(player, data);
            return;
        }

        const targetDim = world.getDimension(COSMOS_DIMENSIONS.MOON);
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
                fallbackY: 90,
                fallbackBlock: ["cosmos:moon_rock", "minecraft:stone"],
                buildFallbackPlatform: true
            });
        } catch (e) {}

        if (!player.isValid) return;

        if (player.dimension.id === COSMOS_DIMENSIONS.MOON) {
            player.setDynamicProperty("dimension", undefined);
            player.teleport(loc, { dimension: targetDim });
            system.runTimeout(() => {
                if (player?.isValid) moon_lander(player, data);
            }, 5);
            return;
        }

        player.setDynamicProperty("dimension", JSON.stringify(data));
        player.teleport(loc, { dimension: targetDim });
    }
}

function lander_rotation(player, lander) {
    let final_rotation_x = lander.getProperty("cosmos:rotation_x");
    let final_rotation_y = lander.getProperty("cosmos:rotation_y");

    let input = player.inputInfo.getMovementVector();
    input = { x: Math.round(input.x), y: Math.round(input.y) };
    final_rotation_x = Math.min(Math.max(final_rotation_x + (input.y * 2), -45), 45);
    final_rotation_y = final_rotation_y + (input.x * 2);

    final_rotation_y = (final_rotation_y > 360) ? 2 :
        (final_rotation_y < 0) ? 358 :
        final_rotation_y;
    return [final_rotation_x, final_rotation_y];
}

function moon_lander(player, data = {}, load = true) {
    if (!player || !player.isValid) return;

    let speed = 0;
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
    const rocketTypeId = data?.typeId ?? "cosmos:rocket_tier_1";

    const spawnY = Math.min(250, (player.dimension.heightRange?.max ?? 320) - 10);
    const lander = player.dimension.spawnEntity("cosmos:lander", {
        x: player.location.x,
        y: spawnY,
        z: player.location.z
    });

    player.teleport({ x: player.location.x, y: 1000, z: player.location.z });
    lander.triggerEvent("cosmos:lander_gravity_disable");
    lander.teleport({ x: player.location.x, y: 1000, z: player.location.z });
    lander.getComponent("minecraft:rideable").addRider(player);
    player.camera.setCamera("minecraft:follow_orbit", { radius: 20 });
    player.setDynamicProperty("dimension", undefined);
    player.removeTag("ableToOxygen");

    let is_load = load;
    let loadTicks = 0;
    let landerConfigured = false;
    const camera = player.getRotation();

    const lander_flight = system.runInterval(() => {
        if (!player || !player.isValid) {
            system.clearRun(lander_flight);
            return;
        }
        if (!lander || !lander.isValid) {
            dismount(player);
            system.clearRun(lander_flight);
            return;
        }
        if (!landerConfigured) {
            landerConfigured = true;
            lander.triggerEvent(group);
            lander.nameTag = "§f§u§e§l§_§c§h§e§s§t§" + rocket_nametags[invKey];
        }
        if (is_load) {
            loadTicks++;
            const new_camera = player.getRotation();
            if (new_camera.x != camera.x || new_camera.y != camera.y || loadTicks > 60) {
                is_load = false;
            }
            return;
        }

        // Void safety recovery if lander drifted beyond preloaded zone
        if (lander.location.y < 10) {
            const safeY = findSolidSurfaceY(lander.dimension, lander.location.x, lander.location.z, 1, 200) ?? 92;
            lander.teleport({ x: lander.location.x, y: safeY + 1, z: lander.location.z });
            speed = -0.3;
        }

        if (player.inputInfo.getButtonState("Jump") == "Pressed") {
            speed = Math.min(speed + 0.03, lander.location.y < 115 ? -0.15 : -1.0);
        } else {
            speed = Math.min(speed - 0.022, -1.0);
        }
        speed -= 0.008;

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

        const rotation = lander_rotation(player, lander);
        lander.setProperty("cosmos:rotation_x", rotation[0]);
        lander.setProperty("cosmos:rotation_y", rotation[1]);

        const motY = Math.sin(rotation[0] / 57.2957795147);
        const motX = Math.cos(rotation[1] / 57.2957795147) * motY;
        const motZ = Math.sin(rotation[1] / 57.2957795147) * motY;
        const speedX = motX / 2.0;
        const speedZ = motZ / 2.0;

        lander.clearVelocity();
        lander.applyImpulse({ x: speedX, y: speed, z: speedZ });

        if (lander.location.y < 500 && lander.getVelocity().y === 0) {
            if (Math.abs(speed) > 2) {
                player.addTag("ableToOxygen");
                player.addTag("in_space");
                dismount(player);

                lander.setProperty("cosmos:rotation_x", 0);
                lander.dimension.createExplosion(lander.location, 10, { causesFire: false, breaksBlocks: true });
                lander.remove();
                system.clearRun(lander_flight);
            } else {
                lander.setProperty("cosmos:rotation_x", 0);
                player.inputPermissions.setPermissionCategory(2, true);
                player.addTag("ableToOxygen");
                player.addTag("in_space");
                dismount(player);
                lander.getComponent("minecraft:rideable").ejectRider(player);
                lander.triggerEvent("cosmos:rideable_false");

                save_dynamic_object(lander, { fuel }, "vehicle_data");
                set_items_to_vehicle(lander, invKey, items_to_set, rocketTypeId);

                lander.triggerEvent("cosmos:lander_gravity_enable");
                system.clearRun(lander_flight);
            }
        }
    });
}
