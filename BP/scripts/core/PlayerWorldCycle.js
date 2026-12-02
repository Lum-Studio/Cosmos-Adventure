import { world, system } from "@minecraft/server";
import { coords_loop } from "../planets/GalacticraftPlanets.js";
import { getPlanetByLocation } from "../api/utils.js";
import { spawn_footprint } from "../planets/events/footprint.js";
import { throw_meteors } from "../planets/events/meteor_event.js";
import { dungeon_finder_loop } from "./items/dungeon_finder.js";
import { oxygen_spending, is_entity_in_a_bubble } from "../api/player/oxygen.js";
import { launch_to_earth } from "../planets/dimensions/Overworld.js";
import { player_gravity } from "../planets/gravity.js";
import { COSMOS_DIMENSION_SET } from "../planets/dimensions.js";
import { clearAllCosmosFogs } from "../planets/fog_manager.js";

function space_tags_removing(player){
    player.removeTag("oxygen_hunger");
    player.removeTag("in_space");
    player.removeTag("ableToOxygen");
}
//the main player cycle
world.afterEvents.worldLoad.subscribe(() => {
    system.runInterval(() => {
        const players = world.getAllPlayers();
        const currentTick = system.currentTick;
        const coords_enabled = world.gameRules.showCoordinates;
        const tick4 = (currentTick % 4) === 0;
        const tick10 = (currentTick % 10) === 0;
        const tick20 = (currentTick % 20) === 0;

        for (let i = 0; i < players.length; i++) {
            const player = players[i];
            if (!player || !player.isValid) continue;
            const planet = player.getPlanet();

            //manage oxygen
            if (tick20 && player.hasTag("ableToOxygen") && !player.hasTag("oxygen_hunger") && player.getGameMode() == "Survival" && !is_entity_in_a_bubble(player)) {
                oxygen_spending(player);
            }
            //manage asteroids falling in the moon
            if (planet?.type == "moon" && player.hasTag("in_space")) {
                throw_meteors(player);
            }
            //manage dungeon finder
            if (tick4) {
                dungeon_finder_loop(player);
            }
            //manage coordinates
            if (coords_enabled) {
                coords_loop(player, planet);
            }
            //manage footprints in the moon
            if (tick10 && player.hasTag("in_space") && !player.getComponent("minecraft:riding")) {
                spawn_footprint(player, player.location);
            }

            if (tick10 && planet?.type == "stations" && player.location.y < 10) {
                launch_to_earth(player, { type: "overworld" }, false);
            }
        }
        //manage gravity
        player_gravity(players);
    });
});

//removes space tags and sets standart permissions to default
world.afterEvents.playerSpawn.subscribe(({player}) => {
    if (!COSMOS_DIMENSION_SET.has(player.dimension.id)) {
        space_tags_removing(player);
    }
    player.removeTag("gravity_falling");
    player.removeTag("oxygen_hunger");
    player.setDynamicProperty("in_celestial_selector");

    player.inputPermissions.setPermissionCategory(6, true);
    player.inputPermissions.setPermissionCategory(7, true);
    player.inputPermissions.setPermissionCategory(8, true);
});

world.afterEvents.playerDimensionChange.subscribe((data) => {
    if (COSMOS_DIMENSION_SET.has(data.toDimension.id)) {
        const planet = data.player.getPlanet() || getPlanetByLocation(data.toLocation, data.toDimension);
        if (!planet) return;
        data.player.addTag("in_space");
        data.player.addTag("ableToOxygen");
    } else if (COSMOS_DIMENSION_SET.has(data.fromDimension.id)) {
        clearAllCosmosFogs(data.player);
        space_tags_removing(data.player);
        data.player.removeTag("gravity_falling");
    }
});
