import fs from 'fs';
import path from 'path';
import { ToolboxItems } from './toolbox-items';
import manifest from './source-manifest.json';

// The repository's global server-renderer mock returns placeholder XML. This
// acceptance test must render the real pinned toolbox instead.
jest.mock('react-dom/server', () => jest.requireActual(jest.requireActual('path').join(
    require.resolve('react-dom/package.json'), '..', 'cjs', 'react-dom-server-legacy.node.development.js'
)));

it('retains the genuine six-category upstream toolbox and exposes only registered official block types', () => {
    const toolbox = new DOMParser().parseFromString(ToolboxItems(), 'application/xml').documentElement;
    if (toolbox.tagName !== 'xml') throw new Error(toolbox.outerHTML);
    expect(toolbox.querySelector('parsererror')).toBeNull();
    const categories = Array.from(toolbox.children).filter(node => node.tagName.toLowerCase() === 'category');
    expect(categories.map(category => category.getAttribute('id'))).toEqual([
        'trade_parameters', 'purchase_conditions', 'sell_conditions', 'trade_results', 'analysis', 'utility',
    ]);
    const missing = Array.from(toolbox.querySelectorAll('block, shadow'))
        .map(block => block.getAttribute('type'))
        .filter(type => !manifest.blockTypes.includes(type!));
    expect([...new Set(missing)]).toEqual([]);
});

it('uses the official scratch starter and native sections without Advanced controls', () => {
    const xml = fs.readFileSync(path.join(__dirname, 'starter.xml'), 'utf8');
    const source = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect(source.querySelector('parsererror')).toBeNull();
    const top = Array.from(source.children).filter(node => node.tagName === 'block').map(node => node.getAttribute('type'));
    expect(top).toEqual(['trade_definition', 'during_purchase', 'after_purchase', 'before_purchase']);
    expect(source.querySelector('block[type="trade_again"]')).not.toBeNull();
    expect(source.querySelector('block[type="purchase"]')).not.toBeNull();
    expect(source.querySelector('field[name="PREDICTION_MODE"]')).toBeNull();
    expect(source.querySelector('field[name="MARKET_CYCLING_ENABLED"]')).toBeNull();
    expect(Array.from(source.querySelectorAll('block, shadow')).every(block =>
        manifest.blockTypes.includes(block.getAttribute('type')!))).toBe(true);
});
