// Explicitly bounded loop for cooperative-control Demo verification, not a catalog bot.
const fs = require('node:fs');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const doc = new DOMParser().parseFromString(fs.readFileSync('docs/audits/duo-controls-qualified.xml', 'utf8'), 'text/xml');
const direct = (parent, tag, name) => [...parent.childNodes].find(n => n.nodeName === tag && (!name || n.getAttribute('name') === name));
const blocks = [...doc.getElementsByTagName('block')];
const init = direct(blocks.find(b => b.getAttribute('type') === 'trade_definition'), 'statement', 'INITIALIZATION');
let tail = direct(init, 'block');
while (direct(tail, 'next')) tail = direct(direct(tail, 'next'), 'block');
const variable = doc.createElement('variable');
variable.setAttribute('id', 'duo_bounded_counter');
variable.textContent = 'Duo audit completed trades';
direct(doc.documentElement, 'variables').appendChild(variable);
const importXml = text => doc.importNode(new DOMParser().parseFromString(text, 'text/xml').documentElement, true);
tail.appendChild(importXml(`<next><block type="variables_set"><field name="VAR" id="duo_bounded_counter">Duo audit completed trades</field>
  <value name="VALUE"><shadow type="math_number"><field name="NUM">0</field></shadow></value></block></next>`));
const after = blocks.find(b => b.getAttribute('type') === 'after_purchase');
after.appendChild(importXml(`<statement name="AFTERPURCHASE_STACK"><block type="math_change">
  <field name="VAR" id="duo_bounded_counter">Duo audit completed trades</field>
  <value name="DELTA"><shadow type="math_number"><field name="NUM">1</field></shadow></value>
  <next><block type="controls_if"><value name="IF0"><block type="logic_compare"><field name="OP">LT</field>
    <value name="A"><block type="variables_get"><field name="VAR" id="duo_bounded_counter">Duo audit completed trades</field></block></value>
    <value name="B"><shadow type="math_number"><field name="NUM">2</field></shadow></value>
  </block></value><statement name="DO0"><block type="trade_again"/></statement></block></next>
</block></statement>`));
fs.writeFileSync('docs/audits/duo-controls-two-trades.xml', new XMLSerializer().serializeToString(doc));
console.log('Created bounded two-trade Demo fixture; stake 1 per contract, all three controls enabled.');
