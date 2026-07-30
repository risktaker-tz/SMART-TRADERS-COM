import { syncPredictionHedgeContractTypes } from '../prediction-hedge-runtime';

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
});
