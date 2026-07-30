import { normalizePredictionHedgeConfig, syncPredictionHedgeContractTypes } from '../prediction-hedge-runtime';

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
            { system: 'martingale', parameter: 2 },
            { system: 'add', parameter: 1 },
        ]);
        expect(config.enabled).toBe(true);
        expect(config.mode).toBe('custom');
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
});
