import { CapitalSteward, type CapitalStewardConfig } from '../sandbox/capital-steward';

const config = (overrides: Partial<CapitalStewardConfig> = {}): CapitalStewardConfig => ({
    initialCapital: 100,
    riskPercent: 10,
    minimumRisk: 0.35,
    maxTotalExposurePercent: 30,
    maxPerMarketExposurePercent: 20,
    maxPerFamilyExposurePercent: 20,
    softDrawdownPercent: 10,
    hardDrawdownPercent: 25,
    defensiveRiskMultiplier: 0.5,
    ...overrides,
});

const quote = (id: string, market = 'R_10', family: 'over' | 'under' = 'over', ask = 10, payout = 18) => ({
    id,
    market,
    family,
    ask,
    payout,
});

describe('Super Intelligence capital steward', () => {
    it('conserves cash, reserve, equity and realized PnL through reserve, release and settlement', () => {
        const steward = new CapitalSteward(config());

        const reserved = steward.reserve(quote('a'));
        expect(reserved.ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({
            cashCents: 9_000,
            reservedCents: 1_000,
            equityCents: 10_000,
            realizedPnlCents: 0,
        });
        expect(steward.snapshot().invariants.valid).toBe(true);

        expect(steward.release('a').ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({ cashCents: 10_000, reservedCents: 0, equityCents: 10_000 });

        expect(steward.reserve(quote('b')).ok).toBe(true);
        const settled = steward.settle('b', false);
        expect(settled.ok && settled.value.pnlCents).toBe(-1_000);
        expect(steward.snapshot()).toMatchObject({
            cashCents: 9_000,
            reservedCents: 0,
            equityCents: 9_000,
            realizedPnlCents: -1_000,
        });
        expect(steward.snapshot().invariants.valid).toBe(true);
    });

    it('rejects duplicate and competing reservations atomically without moving money', () => {
        const steward = new CapitalSteward(config());
        expect(steward.reserve(quote('same')).ok).toBe(true);
        const before = steward.snapshot();

        const duplicate = steward.reserve(quote('same', 'R_25', 'under'));
        expect(duplicate).toMatchObject({ ok: false, reason: 'duplicate_reservation' });
        expect(steward.snapshot()).toEqual(before);
        expect(steward.settle('missing', true)).toMatchObject({ ok: false, reason: 'reservation_not_found' });
        expect(steward.snapshot()).toEqual(before);
    });

    it('credits the exact quoted payout in cents and never estimates return', () => {
        const steward = new CapitalSteward(config());
        expect(steward.reserve(quote('exact', 'R_10', 'over', 7.25, 12.63)).ok).toBe(true);
        const result = steward.settle('exact', true);

        expect(result.ok && result.value).toMatchObject({ creditedPayoutCents: 1_263, pnlCents: 538 });
        expect(steward.snapshot()).toMatchObject({
            cashCents: 10_538,
            equityCents: 10_538,
            realizedPnlCents: 538,
        });
    });

    it('sizes risk from current equity and reduces it in defensive mode', () => {
        const steward = new CapitalSteward(config({ riskPercent: 20, softDrawdownPercent: 5 }));
        expect(steward.currentRiskCents()).toBe(2_000);
        expect(steward.reserve(quote('loss', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(steward.settle('loss', false).ok).toBe(true);

        const snapshot = steward.snapshot();
        expect(snapshot.state).toBe('defensive');
        expect(snapshot.equityCents).toBe(9_000);
        expect(snapshot.riskBudgetCents).toBe(900);
        expect(steward.currentRiskCents()).toBe(900);
    });

    it('enforces wallet-wide total, per-market and per-family exposure independently', () => {
        const marketLimited = new CapitalSteward(
            config({ riskPercent: 50, maxTotalExposurePercent: 50, maxPerMarketExposurePercent: 10 })
        );
        expect(marketLimited.reserve(quote('m1', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(marketLimited.reserve(quote('m2', 'R_10', 'under', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'market_exposure_limit',
        });

        const familyLimited = new CapitalSteward(
            config({ riskPercent: 50, maxTotalExposurePercent: 50, maxPerFamilyExposurePercent: 10 })
        );
        expect(familyLimited.reserve(quote('f1', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(familyLimited.reserve(quote('f2', 'R_25', 'over', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'family_exposure_limit',
        });

        const totalLimited = new CapitalSteward(
            config({
                riskPercent: 50,
                maxTotalExposurePercent: 15,
                maxPerMarketExposurePercent: 50,
                maxPerFamilyExposurePercent: 50,
            })
        );
        expect(totalLimited.reserve(quote('t1', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(totalLimited.reserve(quote('t2', 'R_25', 'under', 6, 10.8))).toMatchObject({
            ok: false,
            reason: 'total_exposure_limit',
        });
    });

    it('enters defensive state on soft drawdown and permanently halts on hard drawdown', () => {
        const steward = new CapitalSteward(
            config({ riskPercent: 20, softDrawdownPercent: 10, hardDrawdownPercent: 19 })
        );
        expect(steward.reserve(quote('soft', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(steward.settle('soft', false).ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({ state: 'defensive', drawdownBasisPoints: 1_000 });

        expect(steward.reserve(quote('hard', 'R_25', 'under', 9, 16.2)).ok).toBe(true);
        expect(steward.settle('hard', false).ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({ state: 'capital_halted', haltReason: 'hard_drawdown' });
        expect(steward.reserve(quote('blocked', 'R_50', 'over', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'capital_halted',
        });
    });

    it('halts on insufficient minimum risk and explicit accounting failure', () => {
        const tooSmall = new CapitalSteward(config({ initialCapital: 1, riskPercent: 10, minimumRisk: 0.35 }));
        expect(tooSmall.snapshot()).toMatchObject({
            state: 'capital_halted',
            haltReason: 'insufficient_minimum_risk',
        });

        const failed = new CapitalSteward(config());
        expect(failed.reportAccountingFailure()).toMatchObject({
            state: 'capital_halted',
            haltReason: 'accounting_failure',
        });
        expect(failed.currentRiskCents()).toBe(0);
    });

    it('never refills depleted or halted capital', () => {
        const steward = new CapitalSteward(
            config({
                riskPercent: 50,
                softDrawdownPercent: 20,
                hardDrawdownPercent: 50,
                maxTotalExposurePercent: 100,
                maxPerMarketExposurePercent: 100,
                maxPerFamilyExposurePercent: 100,
            })
        );
        expect(steward.reserve(quote('deplete', 'R_10', 'over', 50, 90)).ok).toBe(true);
        expect(steward.settle('deplete', false).ok).toBe(true);

        const halted = steward.snapshot();
        expect(halted).toMatchObject({
            state: 'capital_halted',
            haltReason: 'hard_drawdown',
            cashCents: 5_000,
            equityCents: 5_000,
            initialCapitalCents: 10_000,
        });
        expect(steward.snapshot()).toEqual(halted);
        expect(steward.reserve(quote('cannot-refill', 'R_25', 'under', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'capital_halted',
        });
        expect(steward.snapshot()).toEqual(halted);
    });

    it('blocks new risk after halt while allowing existing reservations to reconcile', () => {
        const steward = new CapitalSteward(
            config({
                riskPercent: 50,
                softDrawdownPercent: 10,
                hardDrawdownPercent: 20,
                maxTotalExposurePercent: 100,
                maxPerMarketExposurePercent: 100,
                maxPerFamilyExposurePercent: 100,
            })
        );
        expect(steward.reserve(quote('open', 'R_10', 'over', 20, 36)).ok).toBe(true);
        expect(steward.reserve(quote('loss', 'R_25', 'under', 30, 54)).ok).toBe(true);
        expect(steward.settle('loss', false).ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({ state: 'capital_halted', reservedCents: 2_000 });

        expect(steward.reserve(quote('blocked', 'R_50', 'over', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'capital_halted',
        });
        expect(steward.settle('open', true).ok).toBe(true);
        expect(steward.snapshot()).toMatchObject({
            state: 'capital_halted',
            haltReason: 'hard_drawdown',
            cashCents: 8_600,
            reservedCents: 0,
            equityCents: 8_600,
            realizedPnlCents: -1_400,
        });
        expect(steward.snapshot().invariants.valid).toBe(true);
    });

    it('treats post-loss exposure drift as a new-risk gate, not accounting corruption', () => {
        const steward = new CapitalSteward(
            config({
                riskPercent: 50,
                maxTotalExposurePercent: 50,
                maxPerMarketExposurePercent: 50,
                maxPerFamilyExposurePercent: 10,
                softDrawdownPercent: 50,
                hardDrawdownPercent: 90,
            })
        );
        expect(steward.reserve(quote('family-open', 'R_10', 'over', 10, 18)).ok).toBe(true);
        expect(steward.reserve(quote('under-loss', 'R_25', 'under', 10, 18)).ok).toBe(true);
        expect(steward.reserve(quote('differs-loss', 'R_50', 'differs', 10, 18)).ok).toBe(true);
        expect(steward.reserve(quote('even-loss', 'R_75', 'even', 10, 18)).ok).toBe(true);
        expect(steward.reserve(quote('odd-loss', 'R_100', 'odd', 10, 18)).ok).toBe(true);
        expect(steward.settle('under-loss', false).ok).toBe(true);
        expect(steward.settle('differs-loss', false).ok).toBe(true);
        expect(steward.settle('even-loss', false).ok).toBe(true);
        expect(steward.settle('odd-loss', false).ok).toBe(true);

        const drifted = steward.snapshot();
        expect(drifted.invariants.exposureWithinLimits).toBe(false);
        expect(drifted.invariants.valid).toBe(true);
        expect(drifted.state).not.toBe('capital_halted');
        expect(steward.reserve(quote('blocked-new', 'R_50', 'over', 1, 1.8))).toMatchObject({
            ok: false,
            reason: 'family_exposure_limit',
        });
        expect(steward.settle('family-open', true).ok).toBe(true);
        expect(steward.snapshot().invariants).toMatchObject({ exposureWithinLimits: true, valid: true });
    });

    it('rejects sub-cent quotes instead of silently rounding accounting inputs', () => {
        const steward = new CapitalSteward(config());
        expect(steward.reserve(quote('fractional', 'R_10', 'over', 1.001, 1.8))).toMatchObject({
            ok: false,
            reason: 'invalid_quote',
        });
        expect(steward.snapshot().equityCents).toBe(10_000);
        expect(steward.snapshot().invariants.valid).toBe(true);
    });
});
