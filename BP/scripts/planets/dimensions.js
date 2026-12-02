// this registers the custom space dimensions
import { system } from "@minecraft/server";

export const COSMOS_DIMENSIONS = {
    MOON: "cosmos:moon",
    MARS: "cosmos:mars",
    VENUS: "cosmos:venus",
    ASTEROIDS: "cosmos:asteroids",
    SPACE_STATIONS: "cosmos:space_stations"
};

export const ALL_COSMOS_DIMENSION_IDS = Object.values(COSMOS_DIMENSIONS);
export const COSMOS_DIMENSION_SET = new Set(ALL_COSMOS_DIMENSION_IDS);

// this checks if a dimension or id belongs to cosmos
export function isCosmosDimension(dimOrId) {
    if (!dimOrId) return false;
    const id = typeof dimOrId === "string" ? dimOrId : dimOrId.id;
    return COSMOS_DIMENSION_SET.has(id);
}

let isDimensionsRegistered = false;

// this registers all custom planet dimensions during startup
export function registerDimensions() {
    if (isDimensionsRegistered) return;
    isDimensionsRegistered = true;

    system.beforeEvents.startup.subscribe((event) => {
        if (!event || !event.dimensionRegistry) return;
        for (const dimId of ALL_COSMOS_DIMENSION_IDS) {
            try {
                event.dimensionRegistry.registerCustomDimension(dimId);
            } catch (e) {
                // skip if already registered
            }
        }
    });
}

// alias for registerDimensions
export const registerCustomDimensions = registerDimensions;

// this auto-registers dimensions when the module loads
registerDimensions();
