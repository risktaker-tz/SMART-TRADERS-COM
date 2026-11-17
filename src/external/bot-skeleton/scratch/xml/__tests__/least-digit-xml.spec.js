import fs from 'fs';
import path from 'path';
import { DOMParser } from '@xmldom/xmldom';
import JSInterpreter from '@deriv/js-interpreter/lib/js-interpreter.js';

const root = process.cwd();
const toolbox = fs.readFileSync(path.join(root, 'src/pages/bot-builder/toolbox/toolbox-items.tsx'), 'utf8');
const readXml = name => new DOMParser().parseFromString(
    fs.readFileSync(path.join(root, 'public/generated-bots', name), 'utf8'),
    'text/xml'
);

beforeEach(() => {
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: { forBlock: {} } } };
    jest.isolateModules(() => require('../../blocks/Binary/Before Purchase/least_digit_bot'));
});

it.each([
    ['least-digit-differs-recovery.xml', undefined],
    ['least-digit-differs-recovery-v2.xml', { ticks: 1000, over: 3, under: 6 }],
])('%s restores its shipped settings and executes purchase and settlement in the Builder interpreter', (file, finalRecovery) => {
    const xml = readXml(file);
    const blocks = window.Blockly.JavaScript.javascriptGenerator.forBlock;
    const customBlocks = Array.from(xml.getElementsByTagName('block')).filter(
        block => block.getAttribute('type').startsWith('least_digit_')
    );
    expect(customBlocks.map(block => block.getAttribute('type'))).toEqual([
        'least_digit_settings',
        ...(finalRecovery ? ['least_digit_final_recovery'] : []),
        'least_digit_purchase',
        'least_digit_settlement',
    ]);

    const generate = block => {
        const type = block.getAttribute('type');
        expect(window.Blockly.Blocks[type]).toBeDefined();
        expect(toolbox).toContain("<Block type='" + type + "' />");
        return blocks[type]({
            getFieldValue: name => Array.from(block.childNodes).find(
                child => child.nodeName === 'field' && child.getAttribute('name') === name
            )?.textContent,
        });
    };

    const generated = customBlocks.map(generate);
    const settlement = generated.pop();
    const purchase = generated.pop();
    const calls = [];
    const code = [
        "var window = {BinaryBotPrivateOriginalSymbol: 'A', BinaryBotPrivateMarketCyclingEnabled: true, BinaryBotPrivateMarketList: ['A', 'B']};",
        ...generated,
        purchase,
        'function settle() { ' + settlement + ' }',
        'settle();',
    ].join('\n');
    const interpreter = new JSInterpreter(code, (js, scope) => {
        const bot = js.nativeToPseudo({
            settleLeastDigit: () => { calls.push('settle'); return true; },
            getTotalProfit: () => 0,
            take_profit_threshold: 10,
            stop_loss_threshold: 100,
            isTradeAgain: value => calls.push(['continue', value]),
        });
        js.setProperty(bot, 'startLeastDigitMonitor', js.createAsyncFunction((config, markets, market, done) => {
            calls.push(['start', js.pseudoToNative(config), js.pseudoToNative(markets), market]);
            done(true);
        }));
        js.setProperty(bot, 'purchaseLeastDigit', js.createAsyncFunction(done => {
            calls.push('purchase');
            done(true);
        }));
        js.setProperty(scope, 'Bot', bot);
    });
    expect(interpreter.run()).toBe(false);
    expect(calls).toEqual([
        ['start', { ticks: 1000, over: 2, under: 7, ...(finalRecovery ? { finalRecovery } : {}) }, ['A', 'B'], 'A'],
        'purchase', 'settle', ['continue', true],
    ]);
});
