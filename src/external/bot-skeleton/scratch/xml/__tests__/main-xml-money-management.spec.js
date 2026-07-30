import { DOMParser } from '@xmldom/xmldom';
import fs from 'fs';
import path from 'path';

describe('default XML bot compatibility', () => {
    const mainXml = fs.readFileSync(path.resolve(__dirname, '../main.xml'), 'utf8').replace(/^\uFEFF/, '');
    const document = new DOMParser().parseFromString(mainXml, 'text/xml');
    const blocks = Array.from(document.getElementsByTagName('block'));
    const findBlock = type => blocks.find(block => block.getAttribute('type') === type);

    it('keeps fixed stake and disabled money management as defaults', () => {
        const stakeModule = findBlock('trade_definition_stake');
        const moneyManagement = findBlock('money_management_config');

        expect(stakeModule).toBeTruthy();
        expect(stakeModule.getElementsByTagName('field')[0].textContent).toBe('fixed');
        expect(stakeModule.getElementsByTagName('field')[1].textContent).toBe('1');
        expect(moneyManagement).toBeTruthy();
        expect(moneyManagement.getElementsByTagName('field')[0].textContent).toBe('none');
        expect(moneyManagement.getAttribute('collapsed')).toBeNull();
        expect(findBlock('money_stake_module')).toBeFalsy();
    });

    it('declares the managed stake configuration variables globally', () => {
        const variableNames = Array.from(document.getElementsByTagName('variable')).map(
            variable => variable.textContent
        );

        expect(variableNames).toEqual(expect.arrayContaining([
            'Smart Traders: Stake Mode',
            'Smart Traders: Base Stake',
            'Smart Traders: Balance Percentage',
            'Smart Traders: Current Stake',
            'Smart Traders: Money Management',
            'Smart Traders: MM Trigger',
            'Smart Traders: MM Trigger Count',
            'Smart Traders: MM Parameter',
        ]));
    });
});
