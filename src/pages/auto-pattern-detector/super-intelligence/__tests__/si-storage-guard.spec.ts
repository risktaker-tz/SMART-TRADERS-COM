/**
 * Static safety net: the Super Intelligence layer — above all its virtual
 * sandbox — must be structurally incapable of touching purchase endpoints,
 * the trading engine's API surface or raw account balances.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const MODULE_DIR = join(__dirname, '..');
const FORBIDDEN = [/digit-trading-engine/, /api_base/, /purchaseDigitContract/, /subscribeToContractSettlement/];

const walk = (directory: string): string[] => {
    const files: string[] = [];
    readdirSync(directory).forEach(entry => {
        const full = join(directory, entry);
        if (statSync(full).isDirectory()) {
            if (!entry.includes('__tests__')) files.push(...walk(full));
        } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) {
            files.push(full);
        }
    });
    return files;
};

describe('Super Intelligence — structural isolation guards', () => {
    it('never imports the trading engine, API base or any purchase/settlement function', () => {
        const offenders: string[] = [];
        walk(MODULE_DIR).forEach(file => {
            const content = readFileSync(file, 'utf8');
            FORBIDDEN.forEach(pattern => {
                const lines = content.split('\n');
                lines.forEach((line, index) => {
                    if (/^\s*(import|export)\b/.test(line) && pattern.test(line)) {
                        offenders.push(`${file}:${index + 1} → ${line.trim()}`);
                    }
                });
            });
        });
        expect(offenders).toEqual([]);
    });

    it('sandbox modules contain no network vocabulary at all', () => {
        const sandboxDir = join(MODULE_DIR, 'sandbox');
        walk(sandboxDir).forEach(file => {
            const content = readFileSync(file, 'utf8').toLowerCase();
            ['websocket', 'fetch(', 'xmlhttprequest', 'api.send', 'buy_contract', 'buycontract'].forEach(token => {
                expect(content.includes(token)).toBe(false);
            });
        });
    });
});
