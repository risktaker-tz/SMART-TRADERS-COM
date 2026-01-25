## Adding custom Blockly blocks (Blicky)

This guide explains how to add your own Blockly blocks to the bot builder in this repository. It covers where block files live, how to register blocks and generators, how to expose them in the toolbox, and how to test them.

### Overview
- Define a block: shape, fields, inputs, tooltip, and metadata.
- Define a generator: how the block turns into JavaScript.
- Register the block so it loads with the app.
- Add the block to the toolbox so users can drag it.
- Test: drag it into the workspace and ensure code generation works.

### Key locations in this repo
- Block implementations: `src/external/bot-skeleton/scratch/blocks/**`
- Blocks loader: `src/external/bot-skeleton/scratch/blocks/index.js`
- Blockly loader: `src/external/bot-skeleton/scratch/blockly.js`
- Toolbox XML (rendered via React): `src/pages/bot-builder/toolbox/toolbox-items.tsx`
- Workspace initialization and code generation: `src/external/bot-skeleton/scratch/dbot.js`

### Block anatomy (what you implement)
At minimum you implement two parts:
1) The block definition under `window.Blockly.Blocks.your_type`
2) The JavaScript generator under `window.Blockly.JavaScript.javascriptGenerator.forBlock.your_type`

Recommended: include a `meta()` method so search can surface your block, and use `localize(...)` for user-facing strings.

### Step-by-step: add a custom block
1. Create the block file
   - Pick the appropriate category folder under `src/external/bot-skeleton/scratch/blocks/` (or create a new subfolder if needed).
   - Example path: `src/external/bot-skeleton/scratch/blocks/Utility/my_custom_block.js`

2. Define the block JSON and meta, and implement the generator
```javascript
// src/external/bot-skeleton/scratch/blocks/Utility/my_custom_block.js
import { localize } from '@deriv-com/translations';

window.Blockly.Blocks.my_custom_block = {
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
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Example custom block'),
            category: window.Blockly.Categories.Text,
        };
    },
    meta() {
        return {
            display_name: localize('My custom block'),
            description: localize('Returns the entered text.'),
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.my_custom_block = block => {
    const text = block.getFieldValue('TEXT') || '';
    const code = window.Blockly.JavaScript.javascriptGenerator.quote_(text);
    return [code, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};
```

3. Register it in the category `index.js`
   - Import your block so it’s bundled when Blockly loads. For example, if you created it under `Utility/` and that folder has an `index.js`, add:
```javascript
import './my_custom_block';
```
   - Ensure the category `index.js` is itself imported by `src/external/bot-skeleton/scratch/blocks/index.js` (this file already imports all major categories).

4. Expose the block in the toolbox
   - Edit `src/pages/bot-builder/toolbox/toolbox-items.tsx` and add a `<Block type='my_custom_block'/>` entry inside the desired `<Category ...>` node. For example, under Text:
```tsx
// Inside the <Category name={localize('Text')} id='text'> ...
<Block type='my_custom_block'>
    <Field name='TEXT'>hello</Field>
    {/* Optional: default nested shadow blocks or fields */}
    {/* <Value name='SOME_INPUT'><Shadow type='math_number'><Field name='NUM'>1</Field></Shadow></Value> */}
</Block>
```

5. Test the block
- Start the app and open the bot builder.
- Find your block in the toolbox, drag it into the workspace.
- Open “View generated code” (or run a simple flow that uses your block) and verify the generator output.
- Use search with your block’s display name/description to confirm it appears.

### Practical examples in this repo
Minimal text block and generator (for reference):
- Block: `src/external/bot-skeleton/scratch/blocks/Text/text.js`
- Generator: in the same file (`forBlock.text`)

### Generator tips
- Value inputs: `valueToCode(block, 'INPUT_NAME', ORDER_ATOMIC)`
- Statement stacks: `statementToCode(block, 'STACK_NAME')`
- Literals/strings: use `quote_(...)` helpers and appropriate `ORDER_*` to avoid precedence issues.

### i18n and search
- Wrap user-facing strings with `localize(...)`.
- Implement `meta()` and return `{ display_name, description }` so the toolbox search can list your block more reliably.

### Common patterns
- Numbers with defaults: use shadow blocks in toolbox XML.
- Dropdowns: `field_dropdown` in `args0` with `options: [[label, value], ...]`.
- Booleans: `field_checkbox` in `args0`.

### Advanced topics (optional)
- Dynamic/mutating inputs: Blockly mutators let you add/remove inputs at runtime.
- Validation and error highlighting: use custom validators and integrate with required value inputs to drive the red highlight behavior.

### Checklist
- Unique `type` name for the block.
- Block file added and imported in its category `index.js`.
- Toolbox entry added in `toolbox-items.tsx` under a suitable category.
- Strings localized; `meta()` implemented.
- Drag, generate, and run tested successfully.


