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
        const tradeDefinition = findBlock('trade_definition');
        const initialization = Array.from(tradeDefinition.getElementsByTagName('statement')).find(
            statement => statement.getAttribute('name') === 'INITIALIZATION'
        );
        const tradeOptions = Array.from(tradeDefinition.getElementsByTagName('statement')).find(
            statement => statement.getAttribute('name') === 'SUBMARKET'
        );

        expect(stakeModule).toBeTruthy();
        expect(stakeModule.getElementsByTagName('field')[0].textContent).toBe('fixed');
        expect(stakeModule.getElementsByTagName('field')[1].textContent).toBe('1');
        expect(initialization.getElementsByTagName('block')[0].getAttribute('type')).toBe('trade_definition_stake');
        expect(initialization.getElementsByTagName('block')[1].getAttribute('type')).toBe('money_management_config');
        expect(
            Array.from(tradeOptions.getElementsByTagName('block')).some(
                block => block.getAttribute('type') === 'money_current_stake'
            )
        ).toBe(true);
        expect(moneyManagement).toBeTruthy();
        expect(moneyManagement.getElementsByTagName('field')[0].textContent).toBe('none');
        expect(moneyManagement.getAttribute('collapsed')).toBeNull();
        expect(findBlock('money_stake_module')).toBeFalsy();
    });

    it('keeps prediction and entry extensions disabled by default', () => {
        const predictionMode = findBlock('trade_definition_prediction_mode');
        const entryTrigger = findBlock('trade_definition_entry_trigger');

        expect(predictionMode).toBeTruthy();
        expect(predictionMode.getElementsByTagName('field')[0].textContent).toBe('standard');
        expect(predictionMode.getElementsByTagName('field')[1].textContent).toBe('none');
        expect(entryTrigger).toBeTruthy();
        expect(entryTrigger.getElementsByTagName('field')[0].textContent).toBe('none');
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
            'Smart Traders: Hedge Leg A Stake',
            'Smart Traders: Hedge Leg B Stake',
            'Smart Traders: Hedge Leg A Money Management',
            'Smart Traders: Hedge Leg B Money Management',
        ]));
    });
});
