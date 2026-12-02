import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { world, system, GameMode } from "@minecraft/server";
import { get_rocket_data, saved_rocket_items } from "./liftoff";
import { launch_to_earth } from "../../planets/dimensions/Overworld";
import {
	CELESTIAL_TITLE,
	CELESTIAL_RENAME_TITLE,
	STATION_PAGE_SIZE,
	BTN,
	BODIES,
	encodeCelestialPayload,
	decodeButtonAction,
} from "./celestial_protocol";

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

function canBodyLaunch(bodyId, tier, stationSelected) {
	if (!bodyId || !BODIES[bodyId]) return false;
	const body = BODIES[bodyId];
	if (!body.reachable) return false;
	if (body.isSatellite) return Boolean(stationSelected) && tier >= body.tier;
	return body.tier > 0 && tier >= body.tier;
}

function truncateStationName(name) {
	const clean = String(name ?? "").replace(/[\r\n]/g, " ").trim();
	if (clean.length <= 18) return clean;
	return clean.slice(0, 15) + "...";
}

function showCelestialScreen(player, uiState) {
	if (!player || !player.isValid) return;

	const tier = Math.max(1, Math.min(3, Math.floor(Number(uiState.tier) || 1)));
	const calledViaCommand = Boolean(uiState.calledViaCommand);
	const mapMode = Boolean(uiState.mapMode);

	const spaceStations = loadSpaceStations();
	const stationOwners = Object.keys(spaceStations);
	const hasStations = stationOwners.length > 0;
	const playerHasStation = player.nameTag in spaceStations;

	// Sanitize state against current world stations
	let sel = uiState.sel && BODIES[uiState.sel] ? uiState.sel : null;
	let state = sel ? (uiState.state === 2 ? 2 : 1) : 0;
	let zoom = uiState.zoom && BODIES[uiState.zoom] && !BODIES[uiState.zoom].isChild ? uiState.zoom : null;
	let selectedStationOwner = uiState.selectedStationOwner || "";
	let stationOffset = Math.max(0, Number(uiState.stationOffset) || 0);

	if (sel === "station" && !hasStations) {
		sel = "overworld";
		zoom = "overworld";
		state = 2;
		selectedStationOwner = "";
	}
	if (selectedStationOwner && !(selectedStationOwner in spaceStations)) {
		selectedStationOwner = "";
	}
	if (sel === "station" && !selectedStationOwner && stationOwners.length === 1) {
		// Java GuiCelestialSelection.java L1030-1034: auto-select the sole station
		selectedStationOwner = stationOwners[0];
	}
	const maxOffset = Math.max(0, stationOwners.length - STATION_PAGE_SIZE);
	if (stationOffset > maxOffset) stationOffset = maxOffset;

	const visibleOwners = stationOwners.slice(stationOffset, stationOffset + STATION_PAGE_SIZE);
	const stationSelSlot = sel === "station" && selectedStationOwner
		? visibleOwners.indexOf(selectedStationOwner)
		: -1;
	const stationSel = sel === "station" && Boolean(selectedStationOwner) && (selectedStationOwner in spaceStations);
	const ownsStation = stationSel && selectedStationOwner === player.nameTag;

	const inv = readInventory(player);
	const canAfford = inv.aluminum && inv.wafer && inv.tin && inv.iron;
	const canCreate = sel === "overworld" && !playerHasStation && !mapMode;
	const canLaunch = !mapMode && canBodyLaunch(sel, tier, stationSel);
	const canScrollUp = stationOffset > 0;
	const canScrollDown = stationOffset + STATION_PAGE_SIZE < stationOwners.length;

	const payload = encodeCelestialPayload({
		tier,
		sel,
		state,
		zoom,
		mapMode,
		canLaunch,
		canCreate,
		hasAl: inv.aluminum,
		hasWf: inv.wafer,
		hasTn: inv.tin,
		hasIr: inv.iron,
		canAfford,
		hasStations,
		stationSel,
		ownsStation,
		canScrollUp,
		canScrollDown,
		stationPageCount: visibleOwners.length,
		stationSelSlot,
		ownerName: stationSel ? selectedStationOwner : "",
	});

	const nextBase = {
		tier,
		calledViaCommand,
		mapMode,
		sel,
		state,
		zoom,
		selectedStationOwner,
		stationOffset,
	};

	const form = new ActionFormData()
		.title(CELESTIAL_TITLE)
		.body(payload);

	// Populate fixed button indices 0..38 matching celestial_protocol.js
	for (let i = 0; i < BTN.stationSlotBase; i++) {
		form.button(`b${i}`);
	}
	for (let slot = 0; slot < STATION_PAGE_SIZE; slot++) {
		const ownerKey = visibleOwners[slot];
		const stName = ownerKey ? truncateStationName(spaceStations[ownerKey]?.name || `${ownerKey}'s Space Station`) : "";
		form.button(stName);
	}

	form.show(player).then((response) => {
		if (!player || !player.isValid) return;

		if (response.canceled || response.selection === undefined) {
			if (calledViaCommand || mapMode) {
				player.setDynamicProperty("in_celestial_selector", undefined);
				return;
			}
			const riding = player.getComponent("minecraft:riding");
			if (riding?.entityRidingOn?.isValid) {
				showCelestialScreen(player, nextBase);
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

			case "unselect":
				showCelestialScreen(player, {
					...nextBase,
					sel: null,
					state: 0,
					zoom: null,
					selectedStationOwner: "",
					stationOffset: 0,
				});
				return;

			case "grandparent_back":
				showCelestialScreen(player, {
					...nextBase,
					sel: null,
					state: 0,
					zoom: null,
					selectedStationOwner: "",
					stationOffset: 0,
				});
				return;

			case "parent_select":
				showCelestialScreen(player, {
					...nextBase,
					sel: "overworld",
					state: 2,
					zoom: "overworld",
					selectedStationOwner: "",
				});
				return;

			case "body": {
				const target = BODIES[action.id];
				if (!target) {
					showCelestialScreen(player, nextBase);
					return;
				}
				if (target.isChild) {
					if (target.isSatellite && !hasStations) {
						showCelestialScreen(player, nextBase);
						return;
					}
					let nextOwner = target.isSatellite ? selectedStationOwner : "";
					if (target.isSatellite && !nextOwner && stationOwners.length === 1) {
						nextOwner = stationOwners[0];
					}
					showCelestialScreen(player, {
						...nextBase,
						sel: target.id,
						state: 2,
						zoom: target.parent,
						selectedStationOwner: nextOwner,
						stationOffset: target.isSatellite ? stationOffset : 0,
					});
					return;
				}
				// Planet click: first click selects, second click zooms (Java L1096-1114)
				if (zoom === target.id) {
					showCelestialScreen(player, {
						...nextBase,
						sel: target.id,
						state: 2,
						zoom: target.id,
						selectedStationOwner: "",
					});
				} else if (sel === target.id && state === 1) {
					showCelestialScreen(player, {
						...nextBase,
						sel: target.id,
						state: 2,
						zoom: target.id,
						selectedStationOwner: "",
					});
				} else {
					showCelestialScreen(player, {
						...nextBase,
						sel: target.id,
						state: 1,
						zoom: null,
						selectedStationOwner: "",
					});
				}
				return;
			}

			case "select_station": {
				const pickedOwner = visibleOwners[action.slot];
				if (pickedOwner && pickedOwner in spaceStations) {
					showCelestialScreen(player, {
						...nextBase,
						sel: "station",
						state: 2,
						zoom: "overworld",
						selectedStationOwner: pickedOwner,
					});
				} else {
					showCelestialScreen(player, nextBase);
				}
				return;
			}

			case "scroll_up":
				showCelestialScreen(player, {
					...nextBase,
					stationOffset: Math.max(0, stationOffset - 1),
				});
				return;

			case "scroll_down":
				showCelestialScreen(player, {
					...nextBase,
					stationOffset: Math.min(maxOffset, stationOffset + 1),
				});
				return;

			case "create_station":
				if (canCreate && canAfford) {
					create_station(player);
					showCelestialScreen(player, {
						...nextBase,
						sel: "overworld",
						state: 2,
						zoom: "overworld",
						selectedStationOwner: player.nameTag,
					});
				} else {
					showCelestialScreen(player, nextBase);
				}
				return;

			case "rename_station":
				if (ownsStation && spaceStations[selectedStationOwner]) {
					openRenameModal(player, nextBase, selectedStationOwner, spaceStations[selectedStationOwner].name);
				} else {
					showCelestialScreen(player, nextBase);
				}
				return;

			case "launch":
				if (!canLaunch) {
					showCelestialScreen(player, nextBase);
					return;
				}
				if (sel === "station") {
					const st = spaceStations[selectedStationOwner];
					if (st) {
						launch_to_station(player, st, spaceStations, calledViaCommand);
						return;
					}
					showCelestialScreen(player, nextBase);
					return;
				}
				if (sel && BODIES[sel]) {
					launch(player, BODIES[sel].name, calledViaCommand);
					return;
				}
				showCelestialScreen(player, nextBase);
				return;

			default:
				showCelestialScreen(player, nextBase);
		}
	});
}

function openRenameModal(player, uiState, ownerKey, currentName) {
	if (!player || !player.isValid) return;
	if (ownerKey !== player.nameTag) {
		showCelestialScreen(player, uiState);
		return;
	}

	const modal = new ModalFormData()
		.title(CELESTIAL_RENAME_TITLE)
		.textField("", "Station Name", { defaultValue: String(currentName ?? "") })
		.toggle("Cancel", { defaultValue: false });

	modal.show(player).then((response) => {
		if (!player || !player.isValid) return;
		if (response.canceled || !response.formValues) {
			showCelestialScreen(player, uiState);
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
		showCelestialScreen(player, uiState);
	});
}

export function select_solar_system(player, tier = 1, calledViaCommand = false, mapMode = false) {
	showCelestialScreen(player, {
		tier,
		calledViaCommand,
		mapMode,
		sel: null,
		state: 0,
		zoom: null,
		selectedStationOwner: "",
		stationOffset: 0,
	});
}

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
