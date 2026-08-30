import { RingBuffer } from '../engine/ring-buffer';
import type { APDTick } from '../types';
import { DIGIT_TREND_POLICY_V1, type DigitTrendPolicy } from './policy';
import type {
    AnyDigitTrendState,
    DiffersTrendEvidence,
    DiffersTrendState,
    DigitRateDirection,
    DigitTrendDirection,
    DigitTrendPhase,
    DigitTrendSnapshot,
    DigitTrendState,
    DigitTrendStrength,
    DigitTrendTransition,
    OverUnderTrendEvidence,
    OverUnderTrendState,
    ParityTrendEvidence,
    ParityTrendState,
} from './types';

type TrendEngineOptions = {
    historySize: number;
    policy?: DigitTrendPolicy;
    onTransition?: (transition: DigitTrendTransition) => void;
};

type PendingTransition = { label: string; count: number };

const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const ratio = (count: number, total: number): number => (total > 0 ? count / total : 0);
const roundConfidence = (value: number): number => Math.round(clamp(value) * 1_000) / 1_000;
const stateLabel = (state: AnyDigitTrendState): string => `${state.direction}:${state.strength}`;
const strengthRank: Record<DigitTrendStrength, number> = {
    strong: 4,
    medium: 3,
    weak: 2,
    consolidation: 1,
    insufficient: 0,
};
const familyRank: Record<AnyDigitTrendState['family'], number> = {
    over_under: 0,
    parity: 1,
    differs: 2,
};

const currentRun = (values: boolean[]): number => {
    if (!values.length) return 0;
    const expected = values[values.length - 1];
    let length = 0;
    for (let index = values.length - 1; index >= 0 && values[index] === expected; index -= 1) length += 1;
    return length;
};

const previousRun = (values: boolean[], currentLength: number): number => {
    let length = 0;
    for (let index = values.length - currentLength - 1; index >= 0; index -= 1) {
        if (values[index] === values[values.length - 1]) break;
        length += 1;
    }
    return length;
};

const transitionRate = (values: boolean[]): number => {
    if (values.length < 2) return 0;
    let transitions = 0;
    for (let index = 1; index < values.length; index += 1) {
        if (values[index] !== values[index - 1]) transitions += 1;
    }
    return transitions / (values.length - 1);
};

const derivePhase = (
    direction: DigitTrendDirection,
    recentBias: number,
    longBias: number,
    previousDirection?: DigitTrendDirection
): DigitTrendPhase => {
    if (direction === 'insufficient') return 'building';
    if (direction === 'consolidation') return 'consolidating';
    if (
        previousDirection &&
        previousDirection !== 'insufficient' &&
        previousDirection !== 'consolidation' &&
        previousDirection !== direction
    ) {
        return 'reversing';
    }
    const delta = recentBias - longBias;
    if (delta >= 0.06) return 'strengthening';
    if (delta <= -0.06) return 'weakening';
    return 'stable';
};

const isDirectionalTrend = (direction: DigitTrendDirection): boolean =>
    !['insufficient', 'consolidation'].includes(direction);

const recurrenceGaps = (digits: number[], target: number): number[] => {
    const indexes: number[] = [];
    digits.forEach((digit, index) => {
        if (digit === target) indexes.push(index);
    });
    const gaps: number[] = [];
    for (let index = 1; index < indexes.length; index += 1) gaps.push(indexes[index] - indexes[index - 1] - 1);
    return gaps;
};

const distributionRank = (digits: number[], target: number): number => {
    const counts = new Array(10).fill(0) as number[];
    digits.forEach(digit => (counts[digit] += 1));
    return (
        [...counts]
            .map((count, digit) => ({ count, digit }))
            .sort((left, right) => right.count - left.count || left.digit - right.digit)
            .findIndex(item => item.digit === target) + 1
    );
};

const makeInsufficient = <T>(
    family: AnyDigitTrendState['family'],
    evidence: T,
    sampleSize: number,
    policyVersion: string,
    at: number
): DigitTrendState<T> => ({
    family,
    direction: 'insufficient',
    strength: 'insufficient',
    confidence: 0,
    phase: 'building',
    sampleSize,
    analysisWindow: sampleSize,
    evaluatedWindows: sampleSize > 0 ? [sampleSize] : [],
    horizonAgreement: sampleSize > 0 ? 1 : 0,
    trendStateVersion: policyVersion,
    trendChangedAt: at,
    evidence,
});

export class DigitTrendEngine {
    private readonly history: RingBuffer<APDTick>;
    private readonly historySize: number;
    private readonly policy: DigitTrendPolicy;
    private readonly acceptedStates = new Map<string, AnyDigitTrendState>();
    private readonly pendingTransitions = new Map<string, PendingTransition>();
    private sequence = 0;
    private latestTickKey = '';
    private snapshot: DigitTrendSnapshot;

    constructor(private readonly options: TrendEngineOptions) {
        this.policy = options.policy ?? DIGIT_TREND_POLICY_V1;
        const requestedHistorySize = Number.isFinite(options.historySize)
            ? Math.floor(options.historySize)
            : this.policy.analysisWindow;
        // Historical training owns 20,000-tick research sets. Live classification
        // retains the versioned maximum adaptive window, so the user-configured
        // APD history cannot turn every live update into an unbounded operation.
        this.historySize = Math.max(1, Math.min(requestedHistorySize, this.policy.analysisWindow));
        this.history = new RingBuffer(this.historySize);
        this.snapshot = this.calculateSnapshot(Date.now(), false);
    }

    reset(): void {
        this.history.clear();
        this.acceptedStates.clear();
        this.pendingTransitions.clear();
        this.sequence = 0;
        this.latestTickKey = '';
        this.snapshot = this.calculateSnapshot(Date.now(), false);
    }

    seed(ticks: APDTick[]): DigitTrendSnapshot {
        this.reset();
        ticks.slice(-this.historySize).forEach(tick => this.pushTick(tick));
        this.snapshot = this.calculateSnapshot(ticks.at(-1)?.epoch ?? Date.now(), false);
        this.acceptSnapshot(this.snapshot);
        return this.getSnapshot();
    }

    ingest(tick: APDTick): DigitTrendSnapshot {
        if (!this.pushTick(tick)) return this.getSnapshot();
        this.snapshot = this.calculateSnapshot(tick.epoch, true);
        return this.getSnapshot();
    }

    getSnapshot(): DigitTrendSnapshot {
        return JSON.parse(JSON.stringify(this.snapshot)) as DigitTrendSnapshot;
    }

    getStateSize(): number {
        return this.history.size();
    }

    private pushTick(tick: APDTick): boolean {
        if (!Number.isInteger(tick.digit) || tick.digit < 0 || tick.digit > 9 || !Number.isFinite(tick.epoch)) {
            return false;
        }
        const key = `${tick.epoch}|${tick.price}`;
        if (key === this.latestTickKey) return false;
        this.latestTickKey = key;
        this.history.push({ ...tick });
        this.sequence += 1;
        return true;
    }

    private calculateSnapshot(at: number, stabilize: boolean): DigitTrendSnapshot {
        const digits = this.history.last(this.policy.analysisWindow).map(tick => tick.digit);
        const overUnderCandidate = this.classifyAdaptive(digits, this.policy.windows.overUnder, window =>
            this.classifyOverUnder(window, at)
        );
        const parityCandidate = this.classifyAdaptive(digits, this.policy.windows.parity, window =>
            this.classifyParity(window, at)
        );
        const differsCandidates = Object.fromEntries(
            Array.from({ length: 10 }, (_, digit) => [
                digit,
                this.classifyAdaptive(digits, this.policy.windows.differs, window =>
                    this.classifyDiffers(window, digit, at)
                ),
            ])
        ) as Record<number, DiffersTrendState>;

        const overUnder = stabilize ? this.stabilize('over_under', overUnderCandidate, at) : overUnderCandidate;
        const parity = stabilize ? this.stabilize('parity', parityCandidate, at) : parityCandidate;
        const differsByDigit = Object.fromEntries(
            Object.entries(differsCandidates).map(([digit, candidate]) => [
                digit,
                stabilize ? this.stabilize(`differs:${digit}`, candidate, at) : candidate,
            ])
        ) as Record<number, DiffersTrendState>;
        const primary = this.selectPrimary(overUnder, parity, differsByDigit);
        return {
            policyVersion: this.policy.version,
            sequence: this.sequence,
            sampleSize: digits.length,
            generatedAt: at,
            primary,
            overUnder,
            differsByDigit,
            parity,
        };
    }

    private classifyAdaptive<T extends AnyDigitTrendState>(
        digits: number[],
        configuredWindows: readonly number[],
        classify: (window: number[]) => T
    ): T {
        const availableWindows = Array.from(
            new Set(
                configuredWindows
                    .map(size => Math.min(Math.max(1, Math.floor(size)), digits.length))
                    .filter(size => size > 0)
            )
        ).sort((left, right) => left - right);
        if (!availableWindows.length) return classify([]);

        const candidates = availableWindows.map(size => classify(digits.slice(-size)));
        // The shortest horizon is always the freshness anchor. Older evidence
        // may confirm it, but can never revive a superseded direction.
        const anchor = candidates[0];
        const anchorDirection = this.comparisonDirection(anchor);
        const directionalComparisons = candidates
            .map(candidate => ({ candidate, direction: this.comparisonDirection(candidate) }))
            .filter(item => isDirectionalTrend(item.direction));
        const comparable = directionalComparisons.length
            ? directionalComparisons
            : candidates.map(candidate => ({ candidate, direction: candidate.direction }));
        const agreeing = comparable.filter(item => item.direction === anchorDirection);
        const agreement = agreeing.length / comparable.length;
        const selected = agreeing.at(-1)?.candidate ?? anchor;
        const hasCrossHorizonEvidence = comparable.length > 1;
        const confidenceAdjustment = hasCrossHorizonEvidence
            ? agreement === 1
                ? this.policy.adaptive.agreementConfidenceBonus
                : -this.policy.adaptive.disagreementConfidencePenalty * (1 - agreement)
            : 0;
        const directionalDisagreement =
            agreement < 1 &&
            isDirectionalTrend(anchorDirection) &&
            (anchor === candidates[0] || comparable.some(item => item.direction !== anchorDirection));

        return {
            ...selected,
            // Preserve the latest direction and strength. Longer windows
            // contribute evidence and confidence only when they agree.
            direction: anchor.direction,
            strength: anchor.strength,
            phase: directionalDisagreement ? 'transitioning' : selected.phase,
            confidence: roundConfidence(anchor.confidence + confidenceAdjustment),
            analysisWindow: selected.sampleSize,
            evaluatedWindows: availableWindows,
            horizonAgreement: roundConfidence(agreement),
        } as T;
    }

    private comparisonDirection(state: AnyDigitTrendState): DigitTrendDirection {
        if (isDirectionalTrend(state.direction)) return state.direction;
        if (state.direction !== 'consolidation') return state.direction;
        if (state.family === 'over_under') {
            const evidence = state.evidence as OverUnderTrendEvidence;
            const imbalance = evidence.upperResidenceRatio - evidence.lowerResidenceRatio;
            if (Math.abs(imbalance) > this.policy.overUnder.consolidationMaxResidenceImbalance) {
                return imbalance > 0 ? 'over' : 'under';
            }
        }
        if (state.family === 'parity') {
            const evidence = state.evidence as ParityTrendEvidence;
            const imbalance = evidence.evenResidenceRatio - evidence.oddResidenceRatio;
            if (Math.abs(imbalance) > this.policy.overUnder.consolidationMaxResidenceImbalance) {
                return imbalance > 0 ? 'even' : 'odd';
            }
        }
        return state.direction;
    }

    private acceptSnapshot(snapshot: DigitTrendSnapshot): void {
        this.acceptedStates.set('over_under', snapshot.overUnder);
        this.acceptedStates.set('parity', snapshot.parity);
        Object.entries(snapshot.differsByDigit).forEach(([digit, state]) =>
            this.acceptedStates.set(`differs:${digit}`, state)
        );
    }

    private stabilize<T extends AnyDigitTrendState>(key: string, candidate: T, at: number): T {
        const current = this.acceptedStates.get(key) as T | undefined;
        if (!current) {
            this.acceptedStates.set(key, candidate);
            return candidate;
        }
        if (stateLabel(current) === stateLabel(candidate)) {
            const stable = { ...candidate, trendChangedAt: current.trendChangedAt } as T;
            this.acceptedStates.set(key, stable);
            this.pendingTransitions.delete(key);
            return stable;
        }
        const nextLabel = stateLabel(candidate);
        const pending = this.pendingTransitions.get(key);
        const count = pending?.label === nextLabel ? pending.count + 1 : 1;
        this.pendingTransitions.set(key, { label: nextLabel, count });
        const retainedConfidence = roundConfidence(current.confidence - this.policy.transitionConfidenceDecay * count);
        if (count < this.policy.transitionConfirmationSamples && retainedConfidence > this.policy.exitConfidenceFloor) {
            return {
                ...candidate,
                direction: current.direction,
                strength: current.strength,
                confidence: retainedConfidence,
                phase: 'transitioning',
                trendChangedAt: current.trendChangedAt,
            } as T;
        }
        const confirmedReversal =
            isDirectionalTrend(current.direction) &&
            isDirectionalTrend(candidate.direction) &&
            current.direction !== candidate.direction;
        const accepted = {
            ...candidate,
            phase: confirmedReversal ? 'reversing' : candidate.phase,
            trendChangedAt: at,
        } as T;
        this.acceptedStates.set(key, accepted);
        this.pendingTransitions.delete(key);
        this.options.onTransition?.({
            family: accepted.family,
            targetDigit: accepted.family === 'differs' ? (accepted.evidence as DiffersTrendEvidence).targetDigit : null,
            previousDirection: current.direction,
            previousStrength: current.strength,
            direction: accepted.direction,
            strength: accepted.strength,
            confidence: accepted.confidence,
            changedAt: at,
        });
        return accepted;
    }

    private classifyOverUnder(digits: number[], at: number): OverUnderTrendState {
        const zones = digits.map(digit => digit >= 5);
        const upperCount = zones.filter(Boolean).length;
        const upperResidenceRatio = ratio(upperCount, zones.length);
        const lowerResidenceRatio = 1 - upperResidenceRatio;
        const latestUpper = zones.at(-1) ?? false;
        const run = currentRun(zones);
        const priorOppositeRun = previousRun(zones, run);
        const interruption = run >= this.policy.overUnder.strongMinRun ? 0 : priorOppositeRun;
        const transitions = transitionRate(zones);
        const stability = clamp(1 - transitions);
        const evidence: OverUnderTrendEvidence = {
            upperZoneRun: latestUpper ? run : 0,
            lowerZoneRun: latestUpper ? 0 : run,
            recentInterruptionLength: interruption,
            upperResidenceRatio,
            lowerResidenceRatio,
            transitionRate: transitions,
            stability,
        };
        if (digits.length < this.policy.minimumMaturitySamples) {
            return makeInsufficient('over_under', evidence, digits.length, this.policy.version, at);
        }

        const direction: DigitTrendDirection = latestUpper ? 'over' : 'under';
        const residence = latestUpper ? upperResidenceRatio : lowerResidenceRatio;
        const settings = this.policy.overUnder;
        let strength: DigitTrendStrength = 'consolidation';
        if (
            run >= settings.strongMinRun &&
            interruption <= settings.strongMaxInterruption &&
            residence >= settings.strongMinResidence
        ) {
            strength = 'strong';
        } else if (
            run >= settings.mediumMinRun &&
            run <= settings.mediumMaxRun &&
            interruption <= settings.mediumMaxInterruption &&
            residence >= settings.mediumMinResidence
        ) {
            strength = 'medium';
        } else if (run >= settings.weakMinRun && run <= settings.weakMaxRun && residence >= settings.weakMinResidence) {
            strength = 'weak';
        }
        const balanced =
            Math.abs(upperResidenceRatio - lowerResidenceRatio) <= settings.consolidationMaxResidenceImbalance;
        if (transitions >= settings.consolidationMinTransitionRate && balanced) strength = 'consolidation';
        const finalDirection = strength === 'consolidation' ? 'consolidation' : direction;
        const runScore = clamp(run / settings.strongMinRun);
        const residenceScore = clamp(Math.abs(residence - 0.5) * 2);
        const interruptionScore = clamp(1 - interruption / (settings.strongMaxInterruption + 2));
        const confidence =
            strength === 'consolidation'
                ? roundConfidence(transitions * 0.6 + (1 - Math.abs(upperResidenceRatio - lowerResidenceRatio)) * 0.4)
                : roundConfidence(runScore * 0.4 + residenceScore * 0.3 + interruptionScore * 0.15 + stability * 0.15);
        const recent = zones.slice(-Math.min(this.policy.recentWindow, zones.length));
        const recentResidence = ratio(recent.filter(value => value === latestUpper).length, recent.length);
        return {
            family: 'over_under',
            direction: finalDirection,
            strength,
            confidence,
            phase: derivePhase(finalDirection, recentResidence, residence),
            sampleSize: digits.length,
            analysisWindow: digits.length,
            evaluatedWindows: digits.length > 0 ? [digits.length] : [],
            horizonAgreement: digits.length > 0 ? 1 : 0,
            trendStateVersion: this.policy.version,
            trendChangedAt: at,
            evidence,
        };
    }

    private classifyDiffers(digits: number[], targetDigit: number, at: number): DiffersTrendState {
        const recentSize = Math.min(this.policy.recentWindow, Math.floor(digits.length / 2));
        const recent = recentSize > 0 ? digits.slice(-recentSize) : [];
        const prior = recentSize > 0 ? digits.slice(-recentSize * 2, -recentSize) : [];
        const targetDigitRate = ratio(recent.filter(digit => digit === targetDigit).length, recent.length);
        const priorTargetDigitRate = ratio(prior.filter(digit => digit === targetDigit).length, prior.length);
        const rateDelta = targetDigitRate - priorTargetDigitRate;
        const rateDirection: DigitRateDirection =
            rateDelta <= -this.policy.flatRateTolerance
                ? 'declining'
                : rateDelta >= this.policy.flatRateTolerance
                  ? 'gaining'
                  : 'flat';
        const lastIndex = digits.lastIndexOf(targetDigit);
        const recurrenceGap = lastIndex < 0 ? digits.length : digits.length - lastIndex - 1;
        const gaps = recurrenceGaps(digits, targetDigit).slice(-8);
        const averageGap = gaps.length ? gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length : recurrenceGap;
        const stability =
            gaps.length > 1 ? clamp(1 - Math.abs(gaps.at(-1)! - averageGap) / Math.max(1, averageGap)) : 0.5;
        const evidence: DiffersTrendEvidence = {
            targetDigit,
            targetDigitRate,
            priorTargetDigitRate,
            targetDigitRateDirection: rateDirection,
            targetDigitRecurrenceGap: recurrenceGap,
            rollingRecurrenceGapAverage: averageGap,
            distributionRank: distributionRank(digits, targetDigit),
            stability,
        };
        if (digits.length < this.policy.minimumMaturitySamples || prior.length === 0) {
            return makeInsufficient('differs', evidence, digits.length, this.policy.version, at);
        }
        const settings = this.policy.differs;
        const decliningEnough = rateDelta <= -settings.minimumDecline;
        let strength: DigitTrendStrength = rateDirection === 'gaining' ? 'weak' : 'consolidation';
        if (decliningEnough && recurrenceGap >= settings.strongMinGap && averageGap >= settings.strongMinAverageGap) {
            strength = 'strong';
        } else if (
            rateDirection === 'declining' &&
            recurrenceGap >= settings.mediumMinGap &&
            averageGap >= settings.mediumMinAverageGap
        ) {
            strength = 'medium';
        } else if (rateDirection === 'declining' && recurrenceGap >= settings.weakMinGap) {
            strength = 'weak';
        }
        const direction: DigitTrendDirection = strength === 'consolidation' ? 'consolidation' : 'differs';
        const gapScore = clamp(recurrenceGap / settings.strongMinGap);
        const declineScore = clamp(-rateDelta / Math.max(settings.minimumDecline * 4, 0.01));
        const confidence =
            strength === 'consolidation'
                ? roundConfidence((rateDirection === 'gaining' ? 0.65 : 0.45) + (1 - gapScore) * 0.2)
                : rateDirection === 'gaining'
                  ? roundConfidence(clamp(rateDelta / Math.max(settings.minimumDecline * 4, 0.01)) * 0.7 + 0.3)
                  : roundConfidence(gapScore * 0.45 + declineScore * 0.4 + stability * 0.15);
        return {
            family: 'differs',
            direction,
            strength,
            confidence,
            phase: derivePhase(direction, -rateDelta, 0),
            sampleSize: digits.length,
            analysisWindow: digits.length,
            evaluatedWindows: digits.length > 0 ? [digits.length] : [],
            horizonAgreement: digits.length > 0 ? 1 : 0,
            trendStateVersion: this.policy.version,
            trendChangedAt: at,
            evidence,
        };
    }

    private classifyParity(digits: number[], at: number): ParityTrendState {
        const parity = digits.map(digit => digit % 2 === 0);
        const evenCount = parity.filter(Boolean).length;
        const evenResidenceRatio = ratio(evenCount, parity.length);
        const oddResidenceRatio = 1 - evenResidenceRatio;
        const latestEven = parity.at(-1) ?? false;
        const run = currentRun(parity);
        const priorOppositeRun = previousRun(parity, run);
        const interruption = run >= this.policy.parity.strongMinRun ? 0 : priorOppositeRun;
        const transitions = transitionRate(parity);
        const stability = clamp(1 - transitions);
        const evidence: ParityTrendEvidence = {
            parityBias:
                Math.abs(evenResidenceRatio - oddResidenceRatio) < 0.04
                    ? 'balanced'
                    : evenResidenceRatio > oddResidenceRatio
                      ? 'even'
                      : 'odd',
            evenRun: latestEven ? run : 0,
            oddRun: latestEven ? 0 : run,
            recentInterruptionLength: interruption,
            evenResidenceRatio,
            oddResidenceRatio,
            transitionRate: transitions,
            stability,
        };
        if (digits.length < this.policy.minimumMaturitySamples) {
            return makeInsufficient('parity', evidence, digits.length, this.policy.version, at);
        }
        const settings = this.policy.parity;
        const residence = latestEven ? evenResidenceRatio : oddResidenceRatio;
        let strength: DigitTrendStrength = 'consolidation';
        if (
            run >= settings.strongMinRun &&
            interruption <= settings.strongMaxInterruption &&
            residence >= settings.strongMinResidence
        ) {
            strength = 'strong';
        } else if (
            run >= settings.mediumMinRun &&
            run <= settings.mediumMaxRun &&
            interruption <= settings.mediumMaxInterruption &&
            residence >= settings.mediumMinResidence
        ) {
            strength = 'medium';
        } else if (run >= settings.weakMinRun && residence >= 0.5) {
            strength = 'weak';
        }
        if (transitions >= settings.consolidationMinTransitionRate) strength = 'consolidation';
        const direction: DigitTrendDirection =
            strength === 'consolidation' ? 'consolidation' : latestEven ? 'even' : 'odd';
        const runScore = clamp(run / settings.strongMinRun);
        const residenceScore = clamp(Math.abs(residence - 0.5) * 2);
        const confidence =
            strength === 'consolidation'
                ? roundConfidence(transitions * 0.7 + (1 - Math.abs(evenResidenceRatio - oddResidenceRatio)) * 0.3)
                : roundConfidence(runScore * 0.5 + residenceScore * 0.3 + stability * 0.2);
        const recent = parity.slice(-Math.min(this.policy.recentWindow, parity.length));
        const recentResidence = ratio(recent.filter(value => value === latestEven).length, recent.length);
        return {
            family: 'parity',
            direction,
            strength,
            confidence,
            phase: derivePhase(direction, recentResidence, residence),
            sampleSize: digits.length,
            analysisWindow: digits.length,
            evaluatedWindows: digits.length > 0 ? [digits.length] : [],
            horizonAgreement: digits.length > 0 ? 1 : 0,
            trendStateVersion: this.policy.version,
            trendChangedAt: at,
            evidence,
        };
    }

    private selectPrimary(
        overUnder: OverUnderTrendState,
        parity: ParityTrendState,
        differsByDigit: Record<number, DiffersTrendState>
    ): AnyDigitTrendState {
        const candidates: AnyDigitTrendState[] = [overUnder, parity, ...Object.values(differsByDigit)];
        return candidates.sort(
            (left, right) =>
                strengthRank[right.strength] - strengthRank[left.strength] ||
                right.confidence - left.confidence ||
                familyRank[left.family] - familyRank[right.family] ||
                (left.family === 'differs' ? left.evidence.targetDigit : -1) -
                    (right.family === 'differs' ? right.evidence.targetDigit : -1)
        )[0];
    }
}
