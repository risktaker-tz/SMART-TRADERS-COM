import type { APDPredictionKind } from '../../types';

export type CapitalStewardState = 'active' | 'defensive' | 'capital_halted';

export type CapitalHaltReason =
    | 'hard_drawdown'
    | 'insufficient_minimum_risk'
    | 'accounting_failure'
    | 'invalid_configuration';

export interface CapitalStewardConfig {
    initialCapital: number;
    riskPercent: number;
    minimumRisk: number;
    maxTotalExposurePercent: number;
    maxPerMarketExposurePercent: number;
    maxPerFamilyExposurePercent: number;
    softDrawdownPercent: number;
    hardDrawdownPercent: number;
    defensiveRiskMultiplier?: number;
}

export interface CapitalStewardSeed {
    cash: number;
    realizedPnl: number;
    highWaterEquity: number;
    state?: CapitalStewardState;
    haltReason?: CapitalHaltReason | null;
}

export interface CapitalReservationRequest {
    id: string;
    market: string;
    family: APDPredictionKind;
    /** Exact proposal ask. */
    ask: number;
    /** Exact gross proposal payout credited only when the contract wins. */
    payout: number;
}

export interface CapitalReservation {
    id: string;
    market: string;
    family: APDPredictionKind;
    askCents: number;
    payoutCents: number;
}

export interface ExposureSnapshot {
    totalCents: number;
    byMarketCents: Readonly<Record<string, number>>;
    byFamilyCents: Readonly<Record<APDPredictionKind, number>>;
}

export interface CapitalInvariantSnapshot {
    cashNonNegative: boolean;
    reserveMatchesOpenReservations: boolean;
    equityReconciles: boolean;
    exposureWithinLimits: boolean;
    valid: boolean;
}

export interface CapitalStewardSnapshot {
    state: CapitalStewardState;
    haltReason: CapitalHaltReason | null;
    initialCapitalCents: number;
    cashCents: number;
    reservedCents: number;
    equityCents: number;
    realizedPnlCents: number;
    highWaterEquityCents: number;
    drawdownBasisPoints: number;
    riskBudgetCents: number;
    exposure: ExposureSnapshot;
    openReservations: readonly CapitalReservation[];
    invariants: CapitalInvariantSnapshot;
}

export type CapitalStewardRejection =
    | 'capital_halted'
    | 'duplicate_reservation'
    | 'reservation_not_found'
    | 'invalid_quote'
    | 'ask_exceeds_risk_budget'
    | 'insufficient_cash'
    | 'total_exposure_limit'
    | 'market_exposure_limit'
    | 'family_exposure_limit';

export type CapitalOperationResult<T> =
    | { ok: true; value: T; snapshot: CapitalStewardSnapshot }
    | { ok: false; reason: CapitalStewardRejection; snapshot: CapitalStewardSnapshot };

export interface CapitalSettlement {
    reservation: CapitalReservation;
    won: boolean;
    creditedPayoutCents: number;
    pnlCents: number;
}

const BASIS_POINTS = 10_000;
const PERCENT_TO_BASIS_POINTS = 100;

const emptyFamilyExposure = (): Record<APDPredictionKind, number> => ({
    over: 0,
    under: 0,
    differs: 0,
    even: 0,
    odd: 0,
});

const toExactCents = (value: number): number | null => {
    if (!Number.isFinite(value) || value < 0) return null;
    const cents = Math.round(value * 100);
    return Math.abs(value * 100 - cents) <= 1e-7 ? cents : null;
};

const toExactSignedCents = (value: number): number | null => {
    if (!Number.isFinite(value)) return null;
    const cents = Math.round(value * 100);
    return Math.abs(value * 100 - cents) <= 1e-7 ? cents : null;
};

const percentToBasisPoints = (value: number): number | null => {
    if (!Number.isFinite(value) || value < 0 || value > 100) return null;
    return Math.round(value * PERCENT_TO_BASIS_POINTS);
};

const multiplyByBasisPoints = (cents: number, basisPoints: number): number =>
    Math.floor((cents * basisPoints) / BASIS_POINTS);

/**
 * A deterministic, synchronous wallet for Super Intelligence research only.
 * All money is represented as integer cents and no method can add capital.
 */
export class CapitalSteward {
    private readonly initialCapitalCents: number;
    private readonly riskBasisPoints: number;
    private readonly minimumRiskCents: number;
    private readonly totalExposureBasisPoints: number;
    private readonly marketExposureBasisPoints: number;
    private readonly familyExposureBasisPoints: number;
    private readonly softDrawdownBasisPoints: number;
    private readonly hardDrawdownBasisPoints: number;
    private readonly defensiveRiskBasisPoints: number;
    private readonly reservations = new Map<string, CapitalReservation>();

    private cashCents: number;
    private reservedCents = 0;
    private realizedPnlCents = 0;
    private highWaterEquityCents: number;
    private state: CapitalStewardState = 'active';
    private haltReason: CapitalHaltReason | null = null;

    constructor(config: CapitalStewardConfig, seed?: CapitalStewardSeed) {
        const initialCapitalCents = toExactCents(config.initialCapital);
        const minimumRiskCents = toExactCents(config.minimumRisk);
        const riskBasisPoints = percentToBasisPoints(config.riskPercent);
        const totalExposureBasisPoints = percentToBasisPoints(config.maxTotalExposurePercent);
        const marketExposureBasisPoints = percentToBasisPoints(config.maxPerMarketExposurePercent);
        const familyExposureBasisPoints = percentToBasisPoints(config.maxPerFamilyExposurePercent);
        const softDrawdownBasisPoints = percentToBasisPoints(config.softDrawdownPercent);
        const hardDrawdownBasisPoints = percentToBasisPoints(config.hardDrawdownPercent);
        const defensiveRiskBasisPoints = percentToBasisPoints((config.defensiveRiskMultiplier ?? 0.5) * 100);

        const valid =
            initialCapitalCents !== null &&
            initialCapitalCents > 0 &&
            minimumRiskCents !== null &&
            minimumRiskCents > 0 &&
            riskBasisPoints !== null &&
            riskBasisPoints > 0 &&
            totalExposureBasisPoints !== null &&
            marketExposureBasisPoints !== null &&
            familyExposureBasisPoints !== null &&
            softDrawdownBasisPoints !== null &&
            hardDrawdownBasisPoints !== null &&
            defensiveRiskBasisPoints !== null &&
            defensiveRiskBasisPoints > 0 &&
            softDrawdownBasisPoints < hardDrawdownBasisPoints;

        const seededCashCents = seed ? toExactCents(seed.cash) : initialCapitalCents;
        const seededRealizedPnlCents = seed ? toExactSignedCents(seed.realizedPnl) : 0;
        const seededHighWaterCents = seed ? toExactCents(seed.highWaterEquity) : initialCapitalCents;
        const seedValid =
            seededCashCents !== null &&
            seededRealizedPnlCents !== null &&
            seededHighWaterCents !== null &&
            seededCashCents === (initialCapitalCents ?? 0) + seededRealizedPnlCents &&
            seededHighWaterCents >= seededCashCents;

        this.initialCapitalCents = initialCapitalCents ?? 0;
        this.cashCents = seededCashCents ?? 0;
        this.realizedPnlCents = seededRealizedPnlCents ?? 0;
        this.highWaterEquityCents = seededHighWaterCents ?? 0;
        this.minimumRiskCents = minimumRiskCents ?? 0;
        this.riskBasisPoints = riskBasisPoints ?? 0;
        this.totalExposureBasisPoints = totalExposureBasisPoints ?? 0;
        this.marketExposureBasisPoints = marketExposureBasisPoints ?? 0;
        this.familyExposureBasisPoints = familyExposureBasisPoints ?? 0;
        this.softDrawdownBasisPoints = softDrawdownBasisPoints ?? 0;
        this.hardDrawdownBasisPoints = hardDrawdownBasisPoints ?? 0;
        this.defensiveRiskBasisPoints = defensiveRiskBasisPoints ?? 0;

        if (!valid || !seedValid) this.halt('invalid_configuration');
        else if (seed?.state === 'capital_halted') this.halt(seed.haltReason ?? 'accounting_failure');
        else this.evaluateCapitalState();
    }

    /** Current-equity risk budget. Defensive mode scales it down deterministically. */
    currentRiskCents(): number {
        if (this.state === 'capital_halted') return 0;
        const equityRisk = multiplyByBasisPoints(this.equityCents(), this.riskBasisPoints);
        const risk =
            this.state === 'defensive' ? multiplyByBasisPoints(equityRisk, this.defensiveRiskBasisPoints) : equityRisk;
        if (risk < this.minimumRiskCents && this.reservations.size === 0) {
            this.halt('insufficient_minimum_risk');
            return 0;
        }
        return this.cashCents < this.minimumRiskCents ? 0 : Math.min(risk, this.cashCents);
    }

    reserve(request: CapitalReservationRequest): CapitalOperationResult<CapitalReservation> {
        if (this.state === 'capital_halted') return this.reject('capital_halted');
        if (this.reservations.has(request.id)) return this.reject('duplicate_reservation');

        const askCents = toExactCents(request.ask);
        const payoutCents = toExactCents(request.payout);
        if (
            !request.id ||
            !request.market ||
            askCents === null ||
            askCents <= 0 ||
            payoutCents === null ||
            payoutCents < askCents
        ) {
            return this.reject('invalid_quote');
        }

        const riskBudgetCents = this.currentRiskCents();
        if (this.state === 'capital_halted') return this.reject('capital_halted');
        if (askCents > riskBudgetCents) return this.reject('ask_exceeds_risk_budget');
        if (askCents > this.cashCents) return this.reject('insufficient_cash');

        const equityCents = this.equityCents();
        const exposure = this.exposureSnapshot();
        if (exposure.totalCents + askCents > multiplyByBasisPoints(equityCents, this.totalExposureBasisPoints)) {
            return this.reject('total_exposure_limit');
        }
        if (
            (exposure.byMarketCents[request.market] ?? 0) + askCents >
            multiplyByBasisPoints(equityCents, this.marketExposureBasisPoints)
        ) {
            return this.reject('market_exposure_limit');
        }
        if (
            exposure.byFamilyCents[request.family] + askCents >
            multiplyByBasisPoints(equityCents, this.familyExposureBasisPoints)
        ) {
            return this.reject('family_exposure_limit');
        }

        const reservation: CapitalReservation = {
            id: request.id,
            market: request.market,
            family: request.family,
            askCents,
            payoutCents,
        };
        this.cashCents -= askCents;
        this.reservedCents += askCents;
        this.reservations.set(request.id, reservation);
        this.enforceInvariants();
        return { ok: true, value: { ...reservation }, snapshot: this.snapshot() };
    }

    release(id: string): CapitalOperationResult<CapitalReservation> {
        const reservation = this.reservations.get(id);
        if (!reservation) return this.reject('reservation_not_found');

        this.reservations.delete(id);
        this.reservedCents -= reservation.askCents;
        this.cashCents += reservation.askCents;
        this.enforceInvariants();
        return { ok: true, value: { ...reservation }, snapshot: this.snapshot() };
    }

    settle(id: string, won: boolean): CapitalOperationResult<CapitalSettlement> {
        const reservation = this.reservations.get(id);
        if (!reservation) return this.reject('reservation_not_found');

        this.reservations.delete(id);
        this.reservedCents -= reservation.askCents;
        const creditedPayoutCents = won ? reservation.payoutCents : 0;
        const pnlCents = creditedPayoutCents - reservation.askCents;
        this.cashCents += creditedPayoutCents;
        this.realizedPnlCents += pnlCents;
        this.evaluateCapitalState();
        this.enforceInvariants();
        return {
            ok: true,
            value: { reservation: { ...reservation }, won, creditedPayoutCents, pnlCents },
            snapshot: this.snapshot(),
        };
    }

    /** Accounting failures are terminal and deliberately have no recovery shortcut. */
    reportAccountingFailure(): CapitalStewardSnapshot {
        this.halt('accounting_failure');
        return this.snapshot();
    }

    snapshot(): CapitalStewardSnapshot {
        const equityCents = this.equityCents();
        const exposure = this.exposureSnapshot();
        const reserveMatchesOpenReservations =
            this.reservedCents === [...this.reservations.values()].reduce((sum, item) => sum + item.askCents, 0);
        const cashNonNegative = this.cashCents >= 0 && this.reservedCents >= 0;
        const equityReconciles = equityCents === this.initialCapitalCents + this.realizedPnlCents;
        const exposureWithinLimits = this.exposureWithinLimits(exposure, equityCents);
        const invariants = {
            cashNonNegative,
            reserveMatchesOpenReservations,
            equityReconciles,
            exposureWithinLimits,
            // Exposure ceilings gate NEW reservations. A loss on another
            // position can make an existing reservation exceed a percentage
            // ceiling without corrupting the wallet's accounting.
            valid: cashNonNegative && reserveMatchesOpenReservations && equityReconciles,
        };

        return {
            state: this.state,
            haltReason: this.haltReason,
            initialCapitalCents: this.initialCapitalCents,
            cashCents: this.cashCents,
            reservedCents: this.reservedCents,
            equityCents,
            realizedPnlCents: this.realizedPnlCents,
            highWaterEquityCents: this.highWaterEquityCents,
            drawdownBasisPoints: this.drawdownBasisPoints(),
            riskBudgetCents: this.state === 'capital_halted' ? 0 : this.peekRiskCents(),
            exposure,
            openReservations: [...this.reservations.values()].map(item => ({ ...item })),
            invariants,
        };
    }

    private equityCents(): number {
        return this.cashCents + this.reservedCents;
    }

    private peekRiskCents(): number {
        const equityRisk = multiplyByBasisPoints(this.equityCents(), this.riskBasisPoints);
        const risk =
            this.state === 'defensive' ? multiplyByBasisPoints(equityRisk, this.defensiveRiskBasisPoints) : equityRisk;
        return Math.min(risk, this.cashCents);
    }

    private drawdownBasisPoints(): number {
        if (this.highWaterEquityCents <= 0) return BASIS_POINTS;
        return Math.floor(
            ((this.highWaterEquityCents - this.equityCents()) * BASIS_POINTS) / this.highWaterEquityCents
        );
    }

    private evaluateCapitalState(): void {
        if (this.state === 'capital_halted') return;
        const equityCents = this.equityCents();
        this.highWaterEquityCents = Math.max(this.highWaterEquityCents, equityCents);
        const drawdownBasisPoints = this.drawdownBasisPoints();
        if (drawdownBasisPoints >= this.hardDrawdownBasisPoints) {
            this.halt('hard_drawdown');
            return;
        }
        this.state = drawdownBasisPoints >= this.softDrawdownBasisPoints ? 'defensive' : 'active';
        if (this.peekRiskCents() < this.minimumRiskCents && this.reservations.size === 0) {
            this.halt('insufficient_minimum_risk');
        }
    }

    private exposureSnapshot(): ExposureSnapshot {
        const byMarketCents: Record<string, number> = {};
        const byFamilyCents = emptyFamilyExposure();
        for (const reservation of this.reservations.values()) {
            byMarketCents[reservation.market] = (byMarketCents[reservation.market] ?? 0) + reservation.askCents;
            byFamilyCents[reservation.family] += reservation.askCents;
        }
        return { totalCents: this.reservedCents, byMarketCents, byFamilyCents };
    }

    private exposureWithinLimits(exposure: ExposureSnapshot, equityCents: number): boolean {
        if (exposure.totalCents > multiplyByBasisPoints(equityCents, this.totalExposureBasisPoints)) return false;
        if (
            Object.values(exposure.byMarketCents).some(
                amount => amount > multiplyByBasisPoints(equityCents, this.marketExposureBasisPoints)
            )
        ) {
            return false;
        }
        return !Object.values(exposure.byFamilyCents).some(
            amount => amount > multiplyByBasisPoints(equityCents, this.familyExposureBasisPoints)
        );
    }

    private enforceInvariants(): void {
        if (!this.snapshot().invariants.valid) this.halt('accounting_failure');
    }

    private halt(reason: CapitalHaltReason): void {
        if (this.state === 'capital_halted') return;
        this.state = 'capital_halted';
        this.haltReason = reason;
    }

    private reject<T>(reason: CapitalStewardRejection): CapitalOperationResult<T> {
        return { ok: false, reason, snapshot: this.snapshot() };
    }
}
