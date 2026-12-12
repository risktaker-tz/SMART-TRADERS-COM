// Copyright (c) 2024 deriv.com — MIT; see deriv-default/LICENSE and source-manifest.json.
// Upstream body retained; registration is deferred to protect Advanced mode.
import { localize } from "@deriv-com/translations";
import { modifyContextMenu } from "@/external/bot-skeleton/scratch/utils";

export default function register() {
window.Blockly.Blocks.text = {
    init() {
        this.jsonInit(this.definition());
    },
    definition() {
        return {
            message0: '%1',
            args0: [
                {
                    type: 'field_input',
                    name: 'TEXT',
                },
            ],
            inputsInline: true,
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Enter some text here'),
            category: window.Blockly.Categories.Text,
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    meta() {
        return {
            display_name: localize('Text'),
            description: localize('A  block that can contain text.'),
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.text = block => {
    // eslint-disable-next-line no-underscore-dangle
    const code = window.Blockly.JavaScript.javascriptGenerator.quote_(block.getFieldValue('TEXT'));
    return [code, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};
}
