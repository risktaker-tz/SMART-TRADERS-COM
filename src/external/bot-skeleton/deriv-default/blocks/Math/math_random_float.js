// Copyright (c) 2024 deriv.com — MIT; see deriv-default/LICENSE and source-manifest.json.
// Upstream body retained; registration is deferred to protect Advanced mode.
import { localize } from "@deriv-com/translations";
import { modifyContextMenu } from "@/external/bot-skeleton/scratch/utils";

export default function register() {
window.Blockly.Blocks.math_random_float = {
    init() {
        this.jsonInit(this.definition());
    },
    definition() {
        return {
            message0: localize('random fraction'),
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('This block gives you a random fraction between 0.0 to 1.0'),
            category: window.Blockly.Categories.Mathematical,
        };
    },
    meta() {
        return {
            display_name: localize('Random fraction number'),
            description: localize('This block gives you a random fraction between 0.0 to 1.0.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.math_random_float = () => [
    'Math.random()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_FUNCTION_CALL,
];
}
