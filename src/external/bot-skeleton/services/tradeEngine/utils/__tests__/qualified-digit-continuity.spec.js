jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../../api/appId', () => ({
    V2GetActiveClientId: jest.fn(),
    V2GetActiveToken: jest.fn(),
}));
jest.mock('../advanced-market-scanner', () => ({
    getAdvancedMarketGroupSymbols: jest.fn(async () => [{ symbol: 'A' }, { symbol: 'B' }]),
}));
jest.mock('../bollinger-strategy', () => ({}));
jest.mock('../helpers', () => ({}));

import { api_base } from '../../../api/api-base';
import { V2GetActiveClientId, V2GetActiveToken } from '../../../api/appId';
import getBotInterface from '../../Interface/BotInterface';

it('continues the same accepted cycle after credentials refresh but blocks a changed account', async () => {
    jest.useFakeTimers();
    V2GetActiveClientId.mockReturnValue('DEMO-A');
    V2GetActiveToken.mockReturnValue('previous');
    Object.assign(api_base, {
        token: 'previous',
        account_info: { loginid: 'DEMO-A' },
        api: {
            connection: Object.assign(new EventTarget(), { readyState: 1 }),
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn(async () => ({ error: { code: 'Unavailable' } })),
        },
    });
    let sessionId = 1;
    const engine = {
        getRuntimeSessionId: () => sessionId,
        isRuntimeMonitorStopped: () => false,
        checkLimits: jest.fn(),
        getManagedStake: () => 1,
        tradeOptions: { symbol: 'A' },
        purchaseDigitOverUnder: jest.fn(),
    };
    const bot = getBotInterface(engine);
    const cycle = { symbol: 'A', side: 'under', normalTrades: 1 };

    try {
        expect(await bot.startQualifiedDigitMonitor({}, ['A', 'B'])).toBe(true);
        sessionId++;
        V2GetActiveClientId.mockReturnValue(null);
        V2GetActiveToken.mockReturnValue('renewed');
        expect(bot.isQualifiedDigitMonitorCurrent()).toBe(true);

        const pending = bot.purchaseQualifiedDigit(cycle, null);
        await jest.advanceTimersByTimeAsync(250);
        await expect(pending).resolves.toBe(false);
        expect(engine.purchaseDigitOverUnder).not.toHaveBeenCalled();

        V2GetActiveClientId.mockReturnValue('DEMO-A');
        api_base.token = 'renewed';
        expect(await bot.purchaseQualifiedDigit(cycle, null)).toBe(true);
        expect(engine.purchaseDigitOverUnder).toHaveBeenCalledTimes(1);
        expect(engine.purchaseDigitOverUnder).toHaveBeenCalledWith({
            contractType: 'DIGITUNDER', barrier: 6, stake: 1,
        });

        V2GetActiveClientId.mockReturnValue('DEMO-B');
        await expect(bot.purchaseQualifiedDigit(cycle, null)).rejects.toThrow('Over/Under trading ended because the account or bot run changed');
        expect(engine.purchaseDigitOverUnder).toHaveBeenCalledTimes(1);
    } finally {
        engine.qualifiedDigitRuntime?.stop();
        jest.useRealTimers();
    }
});
