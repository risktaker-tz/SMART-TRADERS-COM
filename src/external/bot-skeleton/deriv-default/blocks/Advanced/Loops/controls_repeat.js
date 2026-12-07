// Copyright (c) 2024 deriv.com — MIT; see deriv-default/LICENSE and source-manifest.json.
// Upstream body retained; registration is deferred to protect Advanced mode.
import { localize } from "@deriv-com/translations";
import { modifyContextMenu } from "@/external/bot-skeleton/scratch/utils";

export default function register() {
window.Blockly.Blocks.controls_repeat = {
    init() {
        this.jsonInit(this.definition());
    },
    definition() {
        return {
            type: 'controls_repeat',
            message0: localize('repeat {{ number }} times', { number: '%1' }),
            args0: [
                {
                    type: 'field_number',
                    name: 'TIMES',
                    value: 10,
                    min: 0,
                    precision: 1,
                },
            ],
            message1: localize('do %1'),
            args1: [
                {
                    type: 'input_statement',
                    name: 'DO',
                },
            ],
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            inputsInline: true,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            previousStatement: null,
            nextStatement: null,
            tooltip: localize('Repeats inside instructions specified number of times'),
            category: window.Blockly.Categories.Loop,
        };
    },
    meta() {
        return {
            display_name: localize('Repeat (1)'),
            description: localize(
                'This block repeats the instructions contained within for a specific number of times.'
            ),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.controls_repeat =
    window.Blockly.JavaScript.javascriptGenerator.forBlock.controls_repeat_ext;
}
