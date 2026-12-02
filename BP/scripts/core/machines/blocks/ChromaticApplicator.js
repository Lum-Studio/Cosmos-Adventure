import { machine_buttons, setup_ui_button } from "../MachineButtons";
import { load_dynamic_object, save_dynamic_object } from "../../../api/utils";

const DYE_COLORS = {
    "minecraft:white_dye": [249, 255, 254],
    "minecraft:orange_dye": [249, 128, 29],
    "minecraft:magenta_dye": [199, 78, 189],
    "minecraft:light_blue_dye": [58, 179, 218],
    "minecraft:yellow_dye": [254, 216, 61],
    "minecraft:lime_dye": [128, 199, 31],
    "minecraft:pink_dye": [243, 139, 170],
    "minecraft:gray_dye": [71, 79, 82],
    "minecraft:light_gray_dye": [157, 157, 151],
    "minecraft:cyan_dye": [22, 156, 156],
    "minecraft:purple_dye": [137, 50, 184],
    "minecraft:blue_dye": [60, 68, 170],
    "minecraft:brown_dye": [131, 84, 50],
    "minecraft:green_dye": [94, 124, 22],
    "minecraft:red_dye": [176, 46, 38],
    "minecraft:black_dye": [29, 29, 33],
    "minecraft:bone_meal": [249, 255, 254],
    "minecraft:ink_sac": [29, 29, 33],
    "minecraft:cocoa_beans": [131, 84, 50],
    "minecraft:lapis_lazuli": [60, 68, 170],
};

// this looks up the rgb color for a dye item
function get_color(item) {
    if (!item) return null;
    if (DYE_COLORS[item.typeId]) return DYE_COLORS[item.typeId];
    return [255, 255, 255];
}

// this turns an rgb array into an uppercase hex string
function color_to_hex(color) {
    return `${color[0].toString(16).padStart(2, '0')}${color[1].toString(16).padStart(2, '0')}${color[2].toString(16).padStart(2, '0')}`.toUpperCase();
}

// this updates the color preview slot in the ui
function update_color_display(container, color) {
    const hex = color_to_hex(color);
    container.add_ui_display(ColorDisplay, `§rCurrent Color:\n§7RGB: ${color[0]}, ${color[1]}, ${color[2]}\n§7Hex: #${hex}`, 0);
}

const ColorDisplay = 2;
const ButtonApply = 3;
const ButtonMix = 4;
const ButtonReset = 5;

// this sets up the apply, mix, and reset buttons
function init_buttons(entity) {
    entity.setDynamicProperty("ui_initialized", true);
    setup_ui_button(entity, ButtonApply, "Apply");
    setup_ui_button(entity, ButtonMix, "Mix");
    setup_ui_button(entity, ButtonReset, "Reset");
}

// this defines the chromatic applicator machine hooks
const data = {
    items: {
        top_input: [0],
        side_input: [1],
        output: []
    },
    onPlace(entity) {
        init_buttons(entity);
    },
    onTick(entity, block) {
        const container = entity.getComponent('minecraft:inventory').container;

        if (!entity.getDynamicProperty("ui_initialized")) {
            init_buttons(entity);
        }

        const variables = load_dynamic_object(entity, "machine_data");
        const color = variables.color || [255, 255, 255];
        update_color_display(container, color);
    }
};

export default data;

const buttons = [];
machine_buttons.set("cosmos:chromatic_applicator", buttons);

// this applies the mixed color onto the item in slot 0
buttons[ButtonApply] = function (entity, buttonItem) {
    const container = entity.getComponent('minecraft:inventory').container;
    const item = container.getItem(0);
    if (item) {
        const variables = load_dynamic_object(entity, "machine_data");
        const color = variables.color || [255, 255, 255];
        const intColor = (color[0] << 16) | (color[1] << 8) | color[2];
        try {
            item.setDynamicProperty("cosmos:color", intColor);
        } catch {}

        const lore = item.getLore();
        const colorLore = `§r§7Color: #${color_to_hex(color)}`;
        const newLore = lore.filter(l => !l.startsWith('§r§7Color:'));
        newLore.push(colorLore);
        item.setLore(newLore);
        container.setItem(0, item);
    }
    buttonItem.nameTag = "Apply";
    container.setItem(ButtonApply, buttonItem);
};

// this handles dye mixing and saves the blended color
buttons[ButtonMix] = function (entity, buttonItem) {
    const container = entity.getComponent('minecraft:inventory').container;
    const dye = container.getItem(1);
    if (dye) {
        const addedColor = get_color(dye);
        if (addedColor) {
            const variables = load_dynamic_object(entity, "machine_data");
            let currentColor = variables.color;
            if (!currentColor) {
                currentColor = addedColor;
            } else {
                currentColor = [
                    Math.floor((currentColor[0] + addedColor[0]) / 2),
                    Math.floor((currentColor[1] + addedColor[1]) / 2),
                    Math.floor((currentColor[2] + addedColor[2]) / 2),
                ];
            }
            variables.color = currentColor;
            save_dynamic_object(entity, variables, "machine_data");
            update_color_display(container, currentColor);
            container.setItem(1, dye.decrementStack());
        }
    }
    buttonItem.nameTag = "Mix";
    container.setItem(ButtonMix, buttonItem);
};

// this resets the mixed color back to white
buttons[ButtonReset] = function (entity, buttonItem) {
    const container = entity.getComponent('minecraft:inventory').container;
    const variables = load_dynamic_object(entity, "machine_data");
    variables.color = [255, 255, 255];
    save_dynamic_object(entity, variables, "machine_data");
    update_color_display(container, variables.color);
    buttonItem.nameTag = "Reset";
    container.setItem(ButtonReset, buttonItem);
};
