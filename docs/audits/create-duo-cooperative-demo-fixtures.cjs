const fs = require('node:fs');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const base = fs.readFileSync('docs/audits/duo-broad-advanced_synchronized.xml', 'utf8');
const fields = (block, name, value) => {
    let field = [...block.childNodes].find(n => n.nodeName === 'field' && n.getAttribute('name') === name);
    if (!field) { field = block.ownerDocument.createElement('field'); field.setAttribute('name', name); block.appendChild(field); }
    field.textContent = String(value);
};
for (const qualified of [false, true]) {
    const doc = new DOMParser().parseFromString(base, 'text/xml');
    const blocks = [...doc.getElementsByTagName('block')];
    const options = blocks.find(b => b.getAttribute('type') === 'trade_definition_tradeoptions');
    fields(options, 'ADVANCED_SYNCHRONIZED_CHECK_CONDITIONS_EACH_TRADE', 'TRUE');
    fields(options, 'ADVANCED_SYNCHRONIZED_RECOVER_FIRST_ENABLED', 'TRUE');
    fields(options, 'DEFAULT_AUTO_MARKET_MONITOR_ENABLED', 'TRUE');
    for (const group of ['CONTINUOUS_INDICES', 'DAILY_RESET_INDICES', 'CRASH_BOOM', 'JUMP_INDICES', 'RANGE_BREAK_INDICES', 'STEP_INDICES', 'FOREX_BASKET', 'COMMODITY_BASKET']) {
        fields(options, `DEFAULT_AUTO_MARKET_GROUP_${group}`, group === 'CONTINUOUS_INDICES' ? 'TRUE' : 'FALSE');
    }
    fields(options, 'DEFAULT_AUTO_MARKET_INCLUDE_1S', 'TRUE');
    const condition = blocks.find(b => b.getAttribute('type') === 'default_bot_strategy_condition');
    fields(condition, 'DIGIT_OPERATOR', qualified ? 'range' : 'over');
    fields(condition, 'DIGIT_VALUE_NUMBER', qualified ? 0 : 9);
    fields(condition, 'DIGIT_VALUE_MAX', 9);
    if (blocks.some(b => b.getAttribute('type') === 'trade_again')) throw new Error('Repeating fixture rejected');
    const output = `docs/audits/duo-controls-${qualified ? 'qualified' : 'unqualified'}.xml`;
    fs.writeFileSync(output, new XMLSerializer().serializeToString(doc));
    console.log(JSON.stringify({ output, qualified, maxContracts: qualified ? 1 : 0, stake: 1, durationTicks: 3,
        checkEachTrade: true, recoverFirst: true, autoMarket: true, providerSelectedSymbols: 'Continuous Indices', repeat: false }));
}
