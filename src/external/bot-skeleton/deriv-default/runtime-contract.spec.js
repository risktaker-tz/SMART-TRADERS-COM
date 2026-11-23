import fs from 'fs';
import path from 'path';
import Interface from '../services/tradeEngine/Interface';
import { prepareBuilderInterpreterInterface } from '../utils/builder-interpreter-interface';

jest.mock('../services/api/api-base', () => ({ api_base: {} }));
jest.mock('../services/api/api-helpers', () => ({ instance: {} }));
jest.mock('../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn() } }));
// Inspect the actual engine methods without invoking its constructor or opening
// subscriptions. Interface providers and the interpreter adapter remain real.
jest.mock('../services/tradeEngine/trade', () => ({ __esModule: true, default: function () {
    return Object.create(jest.requireActual('../services/tradeEngine/trade').default.prototype);
} }));

it('provides callable runtime bindings for every Bot method emitted by the pinned native generators', () => {
    const bot = Interface({ observer: { emit: jest.fn() } });
    bot.tradeEngine.strategyRunSnapshot = { mode: 'deriv_default' };
    const raw = bot.getInterface();
    expect(typeof raw.console).toBe('object');
    const prepared = prepareBuilderInterpreterInterface(raw, bot.tradeEngine);
    const api = { ...prepared.botInterface, ...prepared.botInterface.getTicksInterface };
    const required = new Set();
    const blocks = path.join(__dirname, 'blocks');
    for (const entry of fs.readdirSync(blocks, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const text = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
        for (const match of text.matchAll(/\bBot\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) required.add(match[1]);
    }
    expect(required.size).toBeGreaterThan(40);
    const missing = [...required].filter(name => typeof api[name] !== 'function');
    expect(missing).toEqual([]);
    const missingDelegates = [];
    for (const name of required) {
        for (const match of String(api[name]).matchAll(/tradeEngine\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) {
            if (typeof bot.tradeEngine[match[1]] !== 'function') missingDelegates.push(`${name} -> ${match[1]}`);
        }
    }
    expect(missingDelegates).toEqual([]);
    expect(prepared.globalConsole).toBe(raw.console);
    expect(typeof prepared.globalConsole.log).toBe('function');
});

it('preserves the Advanced interface identity and separates native console calls from global console.log', () => {
    const bot = Interface({ observer: { emit: jest.fn() } });
    const raw = bot.getInterface();
    expect(prepareBuilderInterpreterInterface(raw, bot.tradeEngine).botInterface).toBe(raw);
    bot.tradeEngine.strategyRunSnapshot = { mode: 'deriv_default' };
    const native = prepareBuilderInterpreterInterface(raw, bot.tradeEngine);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
        native.botInterface.console({ type: 'warn', message: 'Native fixture' });
        expect(warn).toHaveBeenCalledWith('Native fixture');
        expect(native.globalConsole).toBe(raw.console);
    } finally { warn.mockRestore(); }
});
