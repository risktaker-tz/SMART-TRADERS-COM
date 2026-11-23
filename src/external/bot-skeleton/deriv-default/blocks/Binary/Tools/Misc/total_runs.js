// Copyright (c) 2024 deriv.com — MIT; see deriv-default/LICENSE and source-manifest.json.
// Upstream body retained; registration is deferred to protect Advanced mode.
import { localize } from "@deriv-com/translations";
import { modifyContextMenu } from "@/external/bot-skeleton/scratch/utils";

export default function register() {
window.Blockly.Blocks.total_runs = {
    init() {
        this.jsonInit(this.definition());
    },
    definition() {
        return {
            message0: localize('Number of runs'),
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the number of runs'),
            category: window.Blockly.Categories.Miscellaneous,
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    meta() {
        return {
            display_name: localize('Number of runs'),
            description: localize(
                'This block gives you the total number of times your bot has run. You can reset this by clicking “Clear stats” on the Transaction Stats window, or by refreshing this page in your browser.'
            ),
        };
    },
    onchange: window.Blockly.Blocks.total_profit.onchange,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.total_runs = () => [
    'Bot.getTotalRuns()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];
}
