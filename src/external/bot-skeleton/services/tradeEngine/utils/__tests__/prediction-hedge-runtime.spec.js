import {
    applyCustomHedgeLegTradeOptions,
    normalizePredictionHedgeConfig,
    syncPredictionHedgeContractTypes,
} from '../prediction-hedge-runtime';

describe('prediction hedge runtime configuration', () => {
    const createEngine = () => ({
        options: { contractTypes: ['DIGITOVER'] },
        predictionHedgeConfig: { enabled: false },
    });

    afterEach(() => {
        delete window.BinaryBotPrivateContractTypes;
    });

    it('activates both configured contracts for synchronized purchasing', () => {
        const engine = createEngine();

        syncPredictionHedgeContractTypes(engine, ['DIGITOVER', 'DIGITUNDER'], true);

        expect(engine.options.contractTypes).toEqual(['DIGITOVER', 'DIGITUNDER']);
        expect(window.BinaryBotPrivateContractTypes).toEqual(['DIGITOVER', 'DIGITUNDER']);
    });

    it('restores the original single contract when hedging is disabled', () => {
        const engine = createEngine();

        syncPredictionHedgeContractTypes(engine, ['DIGITOVER', 'DIGITUNDER'], true);
        engine.predictionHedgeConfig.enabled = true;
        syncPredictionHedgeContractTypes(engine, [], false);

        expect(engine.options.contractTypes).toEqual(['DIGITOVER']);
        expect(window.BinaryBotPrivateContractTypes).toEqual(['DIGITOVER']);
    });

    it('leaves normal contract selection intact when hedging was never enabled', () => {
        const engine = createEngine();

        syncPredictionHedgeContractTypes(engine, [], false);

        expect(engine.options.contractTypes).toEqual(['DIGITOVER']);
        expect(window.BinaryBotPrivateContractTypes).toEqual(['DIGITOVER']);
    });

    it('preserves duplicate custom contracts with independent predictions', () => {
        const config = normalizePredictionHedgeConfig({
            enabled: true,
            mode: 'custom',
            contracts: ['DIGITDIFF', 'DIGITDIFF'],
            predictions: [0, 9],
            legConfigs: [
                { system: 'martingale', parameter: 2 },
                { system: 'add', parameter: 1 },
            ],
        });

        expect(config.contracts).toEqual(['DIGITDIFF', 'DIGITDIFF']);
        expect(config.predictions).toEqual([0, 9]);
        expect(config.legConfigs).toEqual([
            { system: 'martingale', parameter: 2, recoveryMode: 'martingale' },
            { system: 'add', parameter: 1, recoveryMode: 'martingale' },
        ]);
        expect(config.enabled).toBe(true);
        expect(config.mode).toBe('custom');
    });

    it('removes unrelated numeric parameters from compound win and loss policies', () => {
        const config = normalizePredictionHedgeConfig({
            enabled: true,
            mode: 'custom',
            contracts: ['DIGITOVER', 'DIGITUNDER'],
            predictions: [5, 5],
            legConfigs: [
                { system: 'compound_win', parameter: 99 },
                { system: 'compound_loss', parameter: 0.25 },
            ],
        });

        expect(config.legConfigs).toEqual([
            { system: 'compound_win', parameter: 1, recoveryMode: 'martingale' },
            { system: 'compound_loss', parameter: 1, recoveryMode: 'martingale' },
        ]);
    });

    it('keeps the selected CWR recovery method and value', () => {
        const config = normalizePredictionHedgeConfig({
            enabled: true,
            mode: 'custom',
            contracts: ['DIGITOVER', 'DIGITUNDER'],
            predictions: [5, 5],
            legConfigs: [
                { system: 'cwr', parameter: 0.5, recoveryMode: 'add' },
                { system: 'cwr', parameter: 10, recoveryMode: 'percentage' },
            ],
        });

        expect(config.legConfigs).toEqual([
            { system: 'cwr', parameter: 0.5, recoveryMode: 'add' },
            { system: 'cwr', parameter: 10, recoveryMode: 'percentage' },
        ]);
    });

    it('keeps every configured custom leg up to the supported synchronized limit', () => {
        const contracts = Array.from({ length: 12 }, (_, index) => (index % 2 ? 'DIGITOVER' : 'DIGITUNDER'));
        const config = normalizePredictionHedgeConfig({
            enabled: true,
            mode: 'custom',
            contracts,
            predictions: Array.from({ length: 12 }, (_, index) => index),
        });

        expect(config.contracts).toHaveLength(10);
        expect(config.predictions).toHaveLength(10);
        expect(config.contracts[0]).toBe('DIGITUNDER');
        expect(config.contracts[9]).toBe('DIGITOVER');
    });

    it('keeps selected tick and tick-only duration specific to High/Low Tick legs', () => {
        const options = applyCustomHedgeLegTradeOptions(
            { duration: 1, duration_unit: 'm', barrierOffset: '+5' },
            'TICKHIGH',
            { duration: 5 },
            4
        );

        expect(options).toMatchObject({
            duration: 5,
            duration_unit: 't',
            prediction: 4,
        });
        expect(options.barrierOffset).toBeUndefined();
        expect(options.secondBarrierOffset).toBeUndefined();
    });

    it('applies one or two barriers only to contracts that require them', () => {
        const touch = applyCustomHedgeLegTradeOptions(
            { duration: 5, duration_unit: 'm' },
            'ONETOUCH',
            { barrierOffset: '+0.5', secondBarrierOffset: '-0.5' }
        );
        const range = applyCustomHedgeLegTradeOptions(
            { duration: 5, duration_unit: 'm' },
            'RANGE',
            { barrierOffset: '+0.5', secondBarrierOffset: '-0.5' }
        );

        expect(touch.barrierOffset).toBe('+0.5');
        expect(touch.secondBarrierOffset).toBeUndefined();
        expect(range.barrierOffset).toBe('+0.5');
        expect(range.secondBarrierOffset).toBe('-0.5');
    });

    it('preserves the shared duration for ordinary duration-only contracts', () => {
        const rise = applyCustomHedgeLegTradeOptions(
            { duration: 3, duration_unit: 'm', barrierOffset: '+1' },
            'CALL',
            { duration: 8 },
            7
        );

        expect(rise.duration).toBe(3);
        expect(rise.duration_unit).toBe('m');
        expect(rise.prediction).toBeUndefined();
        expect(rise.barrierOffset).toBeUndefined();
    });
});
