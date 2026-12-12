import { localize } from '@deriv-com/translations';

const REQUIRED_SELECTORS = new Set([
    'MARKET_LIST', 'SUBMARKET_LIST', 'SYMBOL_LIST', 'TRADETYPECAT_LIST',
    'TRADETYPE_LIST', 'TYPE_LIST', 'DURATIONTYPE_LIST', 'PURCHASE_LIST',
]);

export const validateWorkspaceDropdowns = (workspace, { allowPending = false } = {}) => {
    for (const block of workspace.getAllBlocks(false)) {
        if (block.isInFlyout || block.disabled || block.getInheritedDisabled?.()) continue;
        for (const input of block.inputList || []) {
            if (input.isVisible?.() === false) continue;
            for (const field of input.fieldRow) {
                if (typeof field.getOptions !== 'function' || field.isVisible?.() === false) continue;
                const value = String(field.getValue() ?? '');
                const choices = field.getOptions(false).filter(Array.isArray);
                const unavailable = field.__strategyUnavailableValue !== undefined && field.__strategyUnavailableValue === value;
                const pending = !choices.length || choices.every(choice => String(choice[1] ?? '') === '');
                if (allowPending && (pending || unavailable)) continue;
                if (unavailable || !choices.some(choice => String(choice[1]) === value) ||
                    (REQUIRED_SELECTORS.has(field.name) && (pending || value === ''))) {
                    throw new Error(localize('A saved dropdown selection is unavailable or still loading. Choose a supported option before running.'));
                }
            }
        }
    }
};
