import { world, system } from "@minecraft/server";
import { place_parachest } from "../../core/machines/blocks/Parachest";
import { set_items_to_vehicle } from "../../core/vehicles/Vehicle";
import { saved_rocket_items } from "../../api/player/liftoff";
import { clearAllCosmosFogs } from "../fog_manager.js";

const parachutes = {
    "cosmos:parachute_black": 0,
    "cosmos:parachute_blue": 1,
    "cosmos:parachute_brown": 2,
    "cosmos:parachute_darkblue": 3,
    "cosmos:parachute_darkgray": 4,
    "cosmos:parachute_darkgreen": 5,
    "cosmos:parachute_gray": 6,
    "cosmos:parachute_lime": 7,
    "cosmos:parachute_magenta": 8,
    "cosmos:parachute_orange": 9,
    "cosmos:parachute_pink": 10,
    "cosmos:parachute_plain": 11,
    "cosmos:parachute_purple": 12,
    "cosmos:parachute_red": 13,
    "cosmos:parachute_teal": 14,
    "cosmos:parachute_yellow": 15
};

export function return_to_earth(player, player_data = {}, should_place_parachest = true) {
    if (!player || !player.isValid) return;

    clearAllCosmosFogs(player);

    player.inputPermissions.setPermissionCategory(2, true);
    player.inputPermissions.setPermissionCategory(6, true);
    player.setDynamicProperty("in_the_rocket", undefined);

    let player_not_on_ground = true;
    const overworld = world.getDimension("minecraft:overworld");

    let space_gear = {};
    try {
        space_gear = JSON.parse(player.getDynamicProperty("space_gear") ?? "{}");
    } catch (e) {}

    let parachute_color = undefined;
    let parachest = undefined;

    if (space_gear.parachute) {
        const [item_id] = space_gear.parachute.split(" ");
        parachute_color = parachutes[item_id];
        if (parachute_color !== undefined) {
            player.setProperty("cosmos:parachute", parachute_color);
        }
        player.addEffect("slow_falling", 9999, { showParticles: false });
    }

    if (should_place_parachest) {
        if (player.dimension?.id !== "minecraft:overworld") {
            player.teleport(player.location, { dimension: overworld });
        }
        parachest = overworld.spawnEntity("cosmos:parachute_chest_entity", {
            x: Math.round(player.location.x) + 5.5,
            y: 255,
            z: Math.round(player.location.z) + 5.5
        });
        parachest.setProperty("cosmos:parachute", parachute_color ?? 11);
        parachest.addEffect("slow_falling", 9999, { showParticles: false, amplifier: 3 });
    }

    let parachest_done = !parachest;

    const player_falling = system.runInterval(() => {
        if (!player || !player.isValid) {
            player_not_on_ground = false;
        } else if (player_not_on_ground && player.getVelocity().y >= 0 && player.location.y < 250) {
            player.removeEffect("slow_falling");
            player.setProperty("cosmos:parachute", 16);
            player_not_on_ground = false;
        }

        if (!parachest_done) {
            if (!parachest || !parachest.isValid) {
                parachest_done = true;
            } else if ((parachest.getVelocity().y >= 0 && parachest.location.y < 250) || parachest.location.y < -64) {
                parachest_done = true;
                const activeParachest = parachest;
                system.runTimeout(() => {
                    if (!activeParachest || !activeParachest.isValid) return;
                    const parachest_loc = {
                        x: activeParachest.location.x,
                        y: Math.max(activeParachest.location.y, -64),
                        z: activeParachest.location.z
                    };
                    const dimension = activeParachest.dimension;
                    activeParachest.remove();

                    const invSize = Math.max(0, (player_data?.size ?? 2) - 2);
                    const fuel = player_data?.fuel ?? 0;
                    const typeId = player_data?.typeId ?? "cosmos:rocket_tier_1";
                    const items = player_data?.id !== undefined ? saved_rocket_items.get(player_data.id) : undefined;
                    if (player_data?.id !== undefined) saved_rocket_items.delete(player_data.id);

                    const parachest_block = place_parachest(fuel, dimension, parachest_loc, invSize, parachute_color);
                    system.runTimeout(() => {
                        try {
                            if (parachest_block && parachest_block.isValid) {
                                set_items_to_vehicle(parachest_block, invSize, items, typeId);
                            }
                        } catch (e) {}
                    }, 5);
                }, 10);
            }
        }

        if (!player_not_on_ground && parachest_done) {
            system.clearRun(player_falling);
        }
    });
}

export function launch_to_earth(player, rocket_data = {}, place_parachest = true) {
    if (!player || !player.isValid) return;

    clearAllCosmosFogs(player);

    const location = { x: Math.random() * 20, y: 255, z: Math.random() * 20 };
    if (rocket_data?.items && rocket_data?.id !== undefined) {
        saved_rocket_items.set(rocket_data.id, rocket_data.items);
    }
    rocket_data.type = "overworld";
    rocket_data.place_parachest = place_parachest;

    const overworld = world.getDimension("minecraft:overworld");

    if (player.dimension.id === "minecraft:overworld") {
        player.setDynamicProperty("dimension", undefined);
        player.teleport(location, { dimension: overworld });
        system.runTimeout(() => {
            if (player?.isValid) return_to_earth(player, rocket_data, place_parachest);
        }, 5);
        return;
    }

    player.setDynamicProperty("dimension", JSON.stringify(rocket_data));
    player.teleport(location, { dimension: overworld });
}
