// Bounded, owned acceptance fixtures. Never upload these to the bot catalog.
const fs = require('node:fs');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const base = fs.readFileSync('docs/audits/duo-demo-once-advanced.xml', 'utf8');
const find = (doc, type) => Array.from(doc.getElementsByTagName('block')).find(b => b.getAttribute('type') === type);
const field = (block, name, value) => {
    let node = Array.from(block.childNodes).find(n => n.nodeName === 'field' && n.getAttribute('name') === name);
    if (!node) { node = block.ownerDocument.createElement('field'); node.setAttribute('name', name); block.appendChild(node); }
    node.textContent = String(value);
};
const manifest = [];
for (const mode of ['normal', 'hedging', 'synchronized', 'strategy_builder', 'advanced_synchronized']) {
    const doc = new DOMParser().parseFromString(base, 'text/xml');
    const options = find(doc, 'trade_definition_tradeoptions');
    const mutation = options.getElementsByTagName('mutation')[0];
    mutation.setAttribute('prediction_mode', mode);
    mutation.setAttribute('hedge_mode', mode === 'hedging' ? 'custom' : 'standard');
    field(options, 'PREDICTION_MODE', mode);
    field(options, 'HEDGE_MODE', mode === 'hedging' ? 'custom' : 'standard');
    field(options, 'DEFAULT_AUTO_MARKET_MONITOR_ENABLED', 'FALSE');
    field(options, 'HEDGE_AUTO_MARKET_MONITOR_ENABLED', 'FALSE');
    field(options, 'HEDGE_RECOVER_FIRST_ENABLED', 'FALSE');
    field(options, 'HEDGE_ENTRY_TRIGGER_MODE', 'none');
    for (const prefix of ['SYNCHRONIZED', 'STRATEGY', 'ADVANCED_SYNCHRONIZED']) {
        field(options, `${prefix}_RECOVER_FIRST_ENABLED`, 'FALSE');
        field(options, `${prefix}_CHECK_CONDITIONS_EACH_TRADE`, 'TRUE');
    }
    field(options, 'SYNCHRONIZED_ENTRY_TIMEFRAME', 'CUSTOM');
    field(options, 'SYNCHRONIZED_ENTRY_CUSTOM_SECONDS', 5);
    field(options, 'SYNCHRONIZED_SNIPER_ENABLED', 'FALSE');
    if (mode === 'hedging') {
        field(options, 'HEDGE_LEG_A_CONTRACT', 'CALL');
        field(options, 'HEDGE_LEG_B_CONTRACT', 'PUT');
        field(options, 'HEDGE_LEG_A_DURATION', 3);
        field(options, 'HEDGE_LEG_B_DURATION', 3);
        field(options, 'HEDGE_CHECK_CONDITIONS_EACH_TRADE', 'TRUE');
    }
    if (['strategy_builder', 'advanced_synchronized'].includes(mode)) {
        const statement = doc.createElement('statement');
        statement.setAttribute('name', mode === 'strategy_builder' ? 'DEFAULT_STRATEGY_PATHS' : 'ADVANCED_SYNCHRONIZED_PATHS');
        const tree = new DOMParser().parseFromString(`<block type="default_bot_strategy_path">
          <field name="CHAIN_MODE">sequential</field>
          <statement name="CONDITIONS"><block type="default_bot_strategy_condition">
            <field name="SOURCE">digits</field><field name="DIGIT_LOOKBACK">1</field>
            <field name="DIGIT_COUNT_MODE">at_least</field><field name="DIGIT_OPERATOR">range</field>
            <field name="DIGIT_VALUE_NUMBER">0</field><field name="DIGIT_VALUE_MAX">9</field>
            <field name="CONFIRMATION_MODE">none</field>
          </block></statement>
          <statement name="ACTIONS"><block type="default_bot_strategy_action"><field name="CONTRACT">CALL</field></block></statement>
        </block>`, 'text/xml').documentElement;
        statement.appendChild(doc.importNode(tree, true));
        options.appendChild(statement);
    }
    find(doc, 'before_purchase').setAttribute('y', '3000');
    if (Array.from(doc.getElementsByTagName('block')).some(b => b.getAttribute('type') === 'trade_again')) throw new Error('Unbounded fixture');
    const output = `docs/audits/duo-broad-${mode}.xml`;
    fs.writeFileSync(output, new XMLSerializer().serializeToString(doc));
    manifest.push({ mode, output, symbol: 'R_100', stakePerContract: 1, durationTicks: 3, maxInitialContracts: mode === 'hedging' ? 2 : 1, repeating: false, recovery: false });
}
const negative = new DOMParser().parseFromString(fs.readFileSync('docs/audits/duo-broad-strategy_builder.xml', 'utf8'), 'text/xml');
const condition = find(negative, 'default_bot_strategy_condition');
field(condition, 'DIGIT_OPERATOR', 'over');
field(condition, 'DIGIT_VALUE_NUMBER', 9);
const negativeOutput = 'docs/audits/duo-broad-negative-stop.xml';
fs.writeFileSync(negativeOutput, new XMLSerializer().serializeToString(negative));
manifest.push({ mode: 'strategy_builder', output: negativeOutput, condition: 'last digit strictly over 9 (valid configuration, never true)', maxInitialContracts: 0, repeating: false, recovery: false });
fs.writeFileSync('docs/audits/duo-broad-demo-fixtures.json', JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
