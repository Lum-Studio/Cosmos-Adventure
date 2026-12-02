import { ActionFormData, ModalFormData, FormCancelationReason } from "@minecraft/server-ui";
import { world, system, GameMode } from "@minecraft/server";
import { get_rocket_data, saved_rocket_items } from "./liftoff";
import { launch_to_earth } from "../../planets/dimensions/Overworld";
import {
	CELESTIAL_RENAME_TITLE,
	MAX_STATIONS,
	encodeCelestialTitle,
	decodeButtonAction,
} from "./celestial_protocol";

// this tracks players who already have a celestial form open
const formPending = new Set();
const formShownTick = new Map();
const OPENING_CLICK_TICKS = 4;

// this shows a form and retries if the player is still busy
function showFormWithRetry(form, player, retries = 20) {
	if (!player || !player.isValid) {
		return Promise.resolve({ canceled: true, cancelationReason: FormCancelationReason.UserClosed });
	}
	if (formPending.has(player.id)) {
		return Promise.resolve({ canceled: true, cancelationReason: FormCancelationReason.UserBusy });
	}
	formPending.add(player.id);
	const attempt = (left) => {
		if (!player || !player.isValid) {
			return Promise.resolve({ canceled: true, cancelationReason: FormCancelationReason.UserClosed });
		}
		formShownTick.set(player.id, system.currentTick);
		return form.show(player).then((resp) => {
			if (resp?.canceled && resp?.cancelationReason === FormCancelationReason.UserBusy && left > 0 && player.isValid) {
				return new Promise((resolve) => system.runTimeout(() => resolve(attempt(left - 1)), 2));
			}
			return resp;
		});
	};
	return attempt(retries).finally(() => formPending.delete(player.id));
}

// this loads all saved space stations from world properties
function loadSpaceStations() {
	try {
		const raw = world.getDynamicProperty("all_space_stations");
		if (!raw || typeof raw !== "string") return {};
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
}

// this checks if the player has enough items to build a space station
function readInventory(player) {
	if (player.getGameMode() === GameMode.Creative) {
		return { aluminum: true, wafer: true, tin: true, iron: true };
	}
	let aluminum = 0;
	let wafer = 0;
	let tin = 0;
	let iron = 0;
	const inv = player.getComponent("inventory")?.container;
	if (inv) {
		for (let slot = 0; slot < inv.size; slot++) {
			const item = inv.getItem(slot);
			if (!item) continue;
			switch (item.typeId) {
				case "cosmos:aluminum_ingot": aluminum += item.amount; break;
				case "cosmos:advanced_wafer": wafer += item.amount; break;
				case "cosmos:tin_ingot": tin += item.amount; break;
				case "minecraft:iron_ingot": iron += item.amount; break;
			}
		}
	}
	return {
		aluminum: aluminum >= 16,
		wafer: wafer >= 1,
		tin: tin >= 32,
		iron: iron >= 24,
	};
}

// this trims long station names to fit in the list
function truncateStationName(name) {
	const clean = String(name ?? "").replace(/[\r\n]/g, " ").trim();
	if (clean.length <= 18) return clean;
	return clean.slice(0, 15) + "...";
}

function reopenDeferred(player, nextState) {
	system.run(() => showCelestialScreen(player, nextState));
}

// this builds and opens the celestial selector form
function showCelestialScreen(player, uiState) {
	if (!player || !player.isValid) return;

	const tier = Math.max(1, Math.min(3, Math.floor(Number(uiState.tier) || 1)));
	const calledViaCommand = Boolean(uiState.calledViaCommand);
	const mapMode = Boolean(uiState.mapMode);

	const spaceStations = loadSpaceStations();
	const allOwners = Object.keys(spaceStations);
	const stationOwners = allOwners.slice(0, MAX_STATIONS);
	const playerHasStation = player.nameTag in spaceStations;

	const inv = readInventory(player);
	const canAfford = inv.aluminum && inv.wafer && inv.tin && inv.iron;
	const canCreateOverworld = !playerHasStation && !mapMode && allOwners.length < MAX_STATIONS;

	const slotOwned = Array.from({ length: MAX_STATIONS }, (_, i) =>
		i < stationOwners.length && stationOwners[i] === player.nameTag
	);

	const encodedTitle = encodeCelestialTitle({
		tier,
		mapMode,
		canCreateOverworld,
		hasAl: inv.aluminum,
		hasWf: inv.wafer,
		hasTn: inv.tin,
		hasIr: inv.iron,
		canAfford,
		stationCount: stationOwners.length,
		slotOwned,
	});

	const baseState = { tier, calledViaCommand, mapMode };

	const form = new ActionFormData()
		.title(encodedTitle)
		.body("")
		// planet launch, create station, and exit buttons
		.button("Launch Overworld")
		.button("Launch Moon")
		.button("Launch Mars")
		.button("Launch Venus")
		.button("Launch Asteroids")
		.button("Create Space Station")
		.button("Exit");

	// station launch buttons and list row labels
	for (let slot = 0; slot < MAX_STATIONS; slot++) {
		const ownerKey = stationOwners[slot];
		const stName = ownerKey
			? "§r" + truncateStationName(spaceStations[ownerKey]?.name || `${ownerKey}'s Space Station`)
			: "";
		form.button(stName);
	}

	// station rename buttons and owner labels
	for (let slot = 0; slot < MAX_STATIONS; slot++) {
		const ownerKey = stationOwners[slot];
		form.button(ownerKey ? "§r" + ownerKey : "");
	}

	showFormWithRetry(form, player).then((response) => {
		if (!player || !player.isValid) return;

		if (response.canceled || response.selection === undefined) {
			if (calledViaCommand || mapMode) {
				player.setDynamicProperty("in_celestial_selector", undefined);
				return;
			}
			const riding = player.getComponent("minecraft:riding");
			if (riding?.entityRidingOn?.isValid) {
				reopenDeferred(player, baseState);
			} else {
				player.setDynamicProperty("in_celestial_selector", undefined);
			}
			return;
		}

		const action = decodeButtonAction(response.selection);
		switch (action.kind) {
			case "exit":
				player.setDynamicProperty("in_celestial_selector", undefined);
				return;

			case "launch_body":
				if (!mapMode && tier >= action.tier) {
					launch(player, action.name, calledViaCommand);
					return;
				}
				reopenDeferred(player, baseState);
				return;

			case "launch_station": {
				if (mapMode) {
					reopenDeferred(player, baseState);
					return;
				}
				const ownerKey = stationOwners[action.slot];
				const liveStations = loadSpaceStations();
				const st = ownerKey ? liveStations[ownerKey] : undefined;
				if (st) {
					launch_to_station(player, st, liveStations, calledViaCommand);
					return;
				}
				reopenDeferred(player, baseState);
				return;
			}

			case "create_station":
				if (canCreateOverworld && canAfford) {
					create_station(player);
				}
				reopenDeferred(player, baseState);
				return;

			case "rename_station": {
				const ownerKey = stationOwners[action.slot];
				const liveStations = loadSpaceStations();
				if (ownerKey && ownerKey === player.nameTag && liveStations[ownerKey]) {
					const curName = liveStations[ownerKey].name;
					system.run(() => openRenameModal(player, baseState, ownerKey, curName));
				} else {
					reopenDeferred(player, baseState);
				}
				return;
			}

			default:
				reopenDeferred(player, baseState);
		}
	});
}

// this opens the popup modal to rename a space station
function openRenameModal(player, uiState, ownerKey, currentName) {
	if (!player || !player.isValid) return;
	if (ownerKey !== player.nameTag) {
		reopenDeferred(player, uiState);
		return;
	}

	const modal = new ModalFormData()
		.title(CELESTIAL_RENAME_TITLE)
		.textField("", "Station Name", { defaultValue: String(currentName ?? "") })
		.toggle("Cancel", { defaultValue: false })
		.submitButton("");

	showFormWithRetry(modal, player).then((response) => {
		if (!player || !player.isValid) return;
		if (response.canceled || !response.formValues) {
			reopenDeferred(player, uiState);
			return;
		}
		// ignore instant submits triggered by the click that opened the modal
		if (system.currentTick - (formShownTick.get(player.id) ?? -99) < OPENING_CLICK_TICKS) {
			system.run(() => openRenameModal(player, uiState, ownerKey, currentName));
			return;
		}
		const [rawName, canceled] = response.formValues;
		if (!canceled && typeof rawName === "string") {
			const trimmed = rawName.replace(/[\r\n]/g, " ").trim().slice(0, 32);
			if (trimmed.length > 0) {
				const updated = loadSpaceStations();
				if (updated[ownerKey]) {
					updated[ownerKey].name = trimmed;
					world.setDynamicProperty("all_space_stations", JSON.stringify(updated));
				}
			}
		}
		reopenDeferred(player, uiState);
	});
}

export function select_solar_system(player, tier = 1, calledViaCommand = false, mapMode = false) {
	showCelestialScreen(player, {
		tier,
		calledViaCommand,
		mapMode,
	});
}

// this launches the player and rocket to the selected planet
function launch(player, planet, calledViaCommand) {
	player.setDynamicProperty("in_celestial_selector", undefined);
	planet = planet.toLowerCase();

	const riding = !calledViaCommand ? player.getComponent("minecraft:riding") : undefined;
	if (!calledViaCommand && !riding) return;

	const rocket = riding?.entityRidingOn;
	const rocket_data = get_rocket_data(rocket, calledViaCommand);
	if (rocket_data.items) saved_rocket_items.set(rocket_data.id, rocket_data.items);
	if (rocket) rocket.remove();

	const planet_object = world.getPlanet(planet);
	rocket_data.type = planet === "overworld" ? planet : planet_object?.type;
	if (planet_object) planet_object.launching(player, rocket_data, false);
	else if (planet === "overworld") launch_to_earth(player, rocket_data);
}

// this launches the player to a space station
function launch_to_station(player, station, station_object, calledViaCommand) {
	player.setDynamicProperty("in_celestial_selector", undefined);

	const riding = !calledViaCommand ? player.getComponent("minecraft:riding") : undefined;
	if (!calledViaCommand && !riding) return;

	const rocket = riding?.entityRidingOn;
	const rocket_data = get_rocket_data(rocket, calledViaCommand);
	if (rocket_data.items) saved_rocket_items.set(rocket_data.id, rocket_data.items);
	if (rocket) rocket.remove();

	rocket_data.station = { location: station.location, is_generated: station.is_generated, type: "stations" };
	rocket_data.type = "stations";

	const planet_object = world.getPlanet("stations");
	planet_object.launching(player, rocket_data, false);
	station.is_generated = true;

	world.setDynamicProperty("all_space_stations", JSON.stringify(station_object));
}

// this creates a new space station and clears the crafting materials
function create_station(player) {
	const space_stations = loadSpaceStations();
	if (player.nameTag in space_stations) return;
	const station_location = { x: Object.keys(space_stations).length * 2000, y: 70, z: 0 };
	space_stations[player.nameTag] = {
		name: `${player.nameTag}'s Space Station`,
		location: station_location,
		is_generated: false,
	};
	world.setDynamicProperty("all_space_stations", JSON.stringify(space_stations));
	if (player.getGameMode() !== GameMode.Creative) {
		player.runCommand("clear @s cosmos:aluminum_ingot 0 16");
		player.runCommand("clear @s cosmos:advanced_wafer 0 1");
		player.runCommand("clear @s cosmos:tin_ingot 0 32");
		player.runCommand("clear @s minecraft:iron_ingot 0 24");
	}
}

// this hides the hud, fades the screen, and opens the celestial selector
export function start_celestial_selector(player, tier = 1, calledViaCommand = false) {
	player.setDynamicProperty("in_celestial_selector", true);
	player.runCommand("hud @s hide all");
	const fade = system.runInterval(() => {
		if (!player || !player.isValid) {
			system.clearRun(fade);
			return;
		}
		if (player.getDynamicProperty("in_celestial_selector")) {
			player.camera.fade({ fadeTime: { fadeInTime: 0, fadeOutTime: 0.5, holdTime: 2 } });
		} else {
			player.runCommand("hud @s reset");
			system.clearRun(fade);
		}
	}, 20);
	select_solar_system(player, tier, calledViaCommand);
}
