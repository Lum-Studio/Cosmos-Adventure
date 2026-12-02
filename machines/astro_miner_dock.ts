import { MachineRegistry, gui } from "../ui_datagen";

export function register(reg: MachineRegistry) {
	const m = reg.add(gui("astro_miner_dock", "Astro Miner Dock", 221, 256));
	m.routeName = "astro_miner_base";

	// dock background texture
	m.drawImage("textures/ui/cosmos/machines/gui_astro_miner_dock", 0, 0, 256, 221, { name: "bg", layer: -1 });

	m.drawTitle();

	// dock storage grid comes first so it gets slots 0-71
	m.slotGrid(7, 17, 12, 6, { name: "dock_slots" });

	// battery slot (slot 72)
	m.slot(229, 107, { name: "battery_slot", ghost: "power" });

	// vertical energy bar (slot 73)
	m.drawVerticalEnergyBar(233, 28);

	// status and delta text (slots 74-75)
	m.drawStatusText(176, 140, { name: "status", layer: 10 });
	m.drawStatusText(180, 139, { name: "delta", layer: 10 });

	// player inventory and hotbar
	m.drawPlayerInventory(-1, 128, {
		size: [176, 90],
		controls: [
			{ "inventory_panel@inventory_panel": {} },
			{
				"inventory_label@section_heading_label": {
					anchor_from: "top_left",
					anchor_to: "top_left",
					offset: [7, -1],
					layer: 2,
					text: "container.inventory",
				},
			},
		],
	});
	m.drawHotbar(6, 196, { size: [162, 18] });

	// recall button (slot 76)
	m.addButton(173, 195, { name: "recall_button" });
}
