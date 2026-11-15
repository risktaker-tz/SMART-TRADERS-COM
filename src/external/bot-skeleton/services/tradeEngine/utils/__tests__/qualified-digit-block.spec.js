it('runs the generated blocks using the same symbol through terminal recovery', () => {
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: { forBlock: {} } } };
    require('../../../../scratch/blocks/Binary/Before Purchase/qualified_digit_bot');
    const blocks = window.Blockly.JavaScript.javascriptGenerator.forBlock;
    const state = { BinaryBotPrivateMarketList: ['A', 'B'] };
    const run = (name, bot) => new Function('window', 'Bot', blocks[name]())(state, bot);
    new Function('window', blocks.qualified_digit_settings({ getFieldValue: name =>
        ({ THRESHOLD: 9.8, TICKS: 1000, MAX_TRADES: 2 })[name] }))(state);
    let lost = false;
    const bot = {
        startQualifiedDigitMonitor: jest.fn(() => true),
        isQualifiedDigitMonitorCurrent: () => true,
        nextQualifiedDigitSignal: jest.fn(() => JSON.stringify({ symbol: 'A', side: 'under' })),
        notify: jest.fn(),
        reportQualifiedDigitEvent: jest.fn(),
        purchaseQualifiedDigit: jest.fn(() => true),
        getHedgePairEventStatus: () => 'success',
        consumeHedgePairEvent: jest.fn(),
        isResult: result => result === 'loss' && lost,
        getTotalProfit: () => 0,
        completeQualifiedDigitCycle: jest.fn(),
        isTradeAgain: jest.fn(),
    };
    run('qualified_digit_purchase', bot);
    run('qualified_digit_settlement', bot);
    run('qualified_digit_purchase', bot);
    lost = true;
    run('qualified_digit_settlement', bot);
    run('qualified_digit_purchase', bot);
    expect(run('qualified_digit_settlement', bot)).toBe(true);
    expect(bot.nextQualifiedDigitSignal).toHaveBeenCalledTimes(1);
    expect(bot.purchaseQualifiedDigit).toHaveBeenCalledTimes(3);
    expect(bot.purchaseQualifiedDigit.mock.calls[2][1]).toBeNull();
    expect(bot.completeQualifiedDigitCycle).toHaveBeenCalledWith('A');
    expect(state.qualifiedDigitCycle).toBeNull();
});
