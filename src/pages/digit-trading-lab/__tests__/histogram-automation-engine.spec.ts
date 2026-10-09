// Histogram Automation Engine — unit tests for the pure evaluation core.
// Covers: the condition vocabulary (A–T), comparison operators, strategy
// templates A–Z role gating, AND/OR/SEQUENCE logic, NOT conditions,
// persistence, rising-edge qualification, and settings sanitization.
import {
    createDefaultHistogramAutomationCondition,
    createDefaultHistogramAutomationGroup,
    createDefaultHistogramAutomationSettings,
    createDefaultHistogramAutomationStrategy,
    createHistogramAutomationEngineState,
    describeCondition,
    describeStrategy,
    HISTOGRAM_AUTOMATION_TEMPLATES,
    histogramBalanceModeOfCondition,
    isHistogramAutomationExecutionGateActive,
    isHistogramAutomationLevelArmedPolicy,
    isHistogramBalanceCategoryKey,
    mapHistogramBalanceCondition,
    normalizeHistogramAutomationSettings,
    observeHistogramAutomation,
    templateAvailableForRoles,
    type THistogramAutomationCondition,
    type THistogramAutomationConditionType,
    type THistogramAutomationRole,
    type THistogramAutomationSettings,
} from '../histogram-automation-engine';

const MAJOR_ONLY: THistogramAutomationRole[] = ['major'];
const MAJOR_MIRROR: THistogramAutomationRole[] = ['major', 'mirror'];
const MAJOR_CONFIRMATION: THistogramAutomationRole[] = ['major', 'confirmation'];
const ALL_ROLES: THistogramAutomationRole[] = ['major', 'mirror', 'confirmation'];

type TDriver = {
    evaluate: (
        values: Record<string, number | null>,
        roles?: THistogramAutomationRole[]
    ) => ReturnType<typeof observeHistogramAutomation>;
    state: ReturnType<typeof createHistogramAutomationEngineState>;
};

const makeDriver = (settings: THistogramAutomationSettings): TDriver => {
    const state = createHistogramAutomationEngineState();
    return {
        state,
        evaluate: (values, roles = ALL_ROLES) =>
            observeHistogramAutomation(state, { values, availableRoles: roles, nowMs: Date.now() }, settings),
    };
};

const singleConditionStrategy = (
    condition: THistogramAutomationCondition,
    roles: THistogramAutomationRole[] = ALL_ROLES
): THistogramAutomationSettings => {
    const group = { ...createDefaultHistogramAutomationGroup(roles[0]), conditions: [condition] };
    const strategy = { ...createDefaultHistogramAutomationStrategy('custom'), groups: [group], enabled: true };
    return { ...createDefaultHistogramAutomationSettings(), strategies: [strategy] };
};

const conditionOf = (
    type: THistogramAutomationConditionType,
    categories: string[],
    params: THistogramAutomationCondition['params'] = {},
    extras: Partial<THistogramAutomationCondition> = {}
): THistogramAutomationCondition => ({
    ...createDefaultHistogramAutomationCondition(type, categories),
    params: { ...createDefaultHistogramAutomationCondition(type, categories).params, ...params },
    ...extras,
});

const strategyEvaluation = (evaluation: ReturnType<typeof observeHistogramAutomation>) => evaluation.strategies[0];

describe('Histogram Automation Engine — conditions', () => {
    test.each([
        ['threshold_above', 51, { value: 50 }, true],
        ['threshold_above', 50, { value: 50 }, false],
        ['threshold_below', 49, { value: 50 }, true],
        ['threshold_below', 50, { value: 50 }, false],
        ['reach_minimum', 50, { value: 50 }, true],
        ['reach_maximum', 50, { value: 50 }, true],
    ] as const)('%s at %p evaluates correctly', (type, value, params, expected) => {
        const driver = makeDriver(singleConditionStrategy(conditionOf(type, ['major_over'], { ...params })));
        const evaluation = driver.evaluate({ major_over: value });
        expect(strategyEvaluation(evaluation)?.outcome).toBe(expected);
    });

    test('threshold_equal honours the tolerance', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('threshold_equal', ['major_over'], { value: 40, tolerance: 1 }))
        );
        expect(strategyEvaluation(driver.evaluate({ major_over: 40.9 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ major_over: 41.2 }))?.outcome).toBe(false);
    });

    test('threshold_within / threshold_outside cover the range bounds inclusively', () => {
        const within = makeDriver(
            singleConditionStrategy(conditionOf('threshold_within', ['major_over'], { value: 30, secondValue: 60 }))
        );
        expect(strategyEvaluation(within.evaluate({ major_over: 30 }))?.outcome).toBe(true);
        expect(strategyEvaluation(within.evaluate({ major_over: 60 }))?.outcome).toBe(true);
        expect(strategyEvaluation(within.evaluate({ major_over: 60.1 }))?.outcome).toBe(false);
        const outside = makeDriver(
            singleConditionStrategy(conditionOf('threshold_outside', ['major_over'], { value: 30, secondValue: 60 }))
        );
        expect(strategyEvaluation(outside.evaluate({ major_over: 29.9 }))?.outcome).toBe(true);
        expect(strategyEvaluation(outside.evaluate({ major_over: 45 }))?.outcome).toBe(false);
    });

    test('rising / falling compare against the lookback observation', () => {
        const driver = makeDriver(singleConditionStrategy(conditionOf('rising', ['major_over'], { lookback: 2 })));
        driver.evaluate({ major_over: 40 });
        driver.evaluate({ major_over: 41 });
        const evaluation = driver.evaluate({ major_over: 42 });
        expect(strategyEvaluation(evaluation)?.outcome).toBe(true); // 42 vs 40 → +2
        const fallingDriver = makeDriver(
            singleConditionStrategy(conditionOf('falling', ['major_over'], { lookback: 2 }))
        );
        fallingDriver.evaluate({ major_over: 45 });
        fallingDriver.evaluate({ major_over: 44 });
        expect(strategyEvaluation(fallingDriver.evaluate({ major_over: 43 }))?.outcome).toBe(true);
    });

    test('crossing_up fires only on the transition observation', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('crossing_up', ['major_over'], { threshold: 50 }))
        );
        expect(strategyEvaluation(driver.evaluate({ major_over: 49 }))?.outcome).toBe(false); // warm-up
        expect(strategyEvaluation(driver.evaluate({ major_over: 51 }))?.outcome).toBe(true); // 49 → 51 crosses
        expect(strategyEvaluation(driver.evaluate({ major_over: 52 }))?.outcome).toBe(false); // no new crossing
        expect(strategyEvaluation(driver.evaluate({ major_over: 49 }))?.outcome).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 50.5 }))?.outcome).toBe(true); // crosses again
    });

    test('crossing_down fires on downward transitions', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('crossing_down', ['major_over'], { threshold: 30 }))
        );
        driver.evaluate({ major_over: 31 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 29 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ major_over: 28 }))?.outcome).toBe(false);
    });

    test('moved_above detects below → above within the lookback', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('moved_above', ['major_over'], { threshold: 30, lookback: 5 }))
        );
        // Fill the lookback window below the threshold first.
        driver.evaluate({ major_over: 25 });
        driver.evaluate({ major_over: 26 });
        driver.evaluate({ major_over: 28 });
        driver.evaluate({ major_over: 29 });
        driver.evaluate({ major_over: 29 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 31 }))?.outcome).toBe(true);
        // Push the below-threshold observation out of the lookback window.
        driver.evaluate({ major_over: 31 });
        driver.evaluate({ major_over: 31 });
        driver.evaluate({ major_over: 31 });
        driver.evaluate({ major_over: 31 });
        driver.evaluate({ major_over: 31 });
        driver.evaluate({ major_over: 31 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 32 }))?.outcome).toBe(false);
    });

    test('equal_within_tolerance requires all selected categories pairwise equal', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('equal_within_tolerance', ['major_over', 'mirror_over'], { tolerance: 0.5 })
            )
        );
        expect(strategyEvaluation(driver.evaluate({ major_over: 40, mirror_over: 40.4 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ major_over: 40, mirror_over: 41 }))?.outcome).toBe(false);
    });

    test('approaching_equality tracks a narrowing gap with optional proximity', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('approaching_equality', ['major_over', 'mirror_over'], { lookback: 1, proximity: 5 })
            )
        );
        driver.evaluate({ major_over: 60, mirror_over: 40 }); // gap 20
        // Narrowing (20 → 16) but still outside the 5-point proximity cap.
        expect(strategyEvaluation(driver.evaluate({ major_over: 58, mirror_over: 42 }))?.outcome).toBe(false);
        // Narrowing (16 → 4) and inside the proximity cap.
        expect(strategyEvaluation(driver.evaluate({ major_over: 50, mirror_over: 46 }))?.outcome).toBe(true);
    });

    test('difference_trend distinguishes narrowing from widening', () => {
        const narrowing = makeDriver(
            singleConditionStrategy(
                conditionOf('difference_trend', ['major_over', 'mirror_over'], { lookback: 1, direction: 'narrowing' })
            )
        );
        narrowing.evaluate({ major_over: 60, mirror_over: 40 });
        expect(strategyEvaluation(narrowing.evaluate({ major_over: 55, mirror_over: 42 }))?.outcome).toBe(true);
        const widening = makeDriver(
            singleConditionStrategy(
                conditionOf('difference_trend', ['major_over', 'mirror_over'], { lookback: 1, direction: 'widening' })
            )
        );
        widening.evaluate({ major_over: 60, mirror_over: 40 });
        expect(strategyEvaluation(widening.evaluate({ major_over: 70, mirror_over: 35 }))?.outcome).toBe(true);
    });

    test('persist_relation requires the relation for N consecutive observations', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('persist_relation', ['major_over'], { relation: 'above', value: 50, observations: 3 })
            )
        );
        driver.evaluate({ major_over: 55 });
        driver.evaluate({ major_over: 55 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 55 }))?.outcome).toBe(true); // 3rd consecutive
        expect(strategyEvaluation(driver.evaluate({ major_over: 45 }))?.outcome).toBe(false); // streak broken
        expect(strategyEvaluation(driver.evaluate({ major_over: 55 }))?.outcome).toBe(false); // streak restarted (1/3)
    });

    test('change_amount supports absolute amount and per-observation rate', () => {
        const amount = makeDriver(
            singleConditionStrategy(
                conditionOf('change_amount', ['major_over'], { mode: 'amount', value: 5, lookback: 3 })
            )
        );
        // Fill the lookback window (lookback + 1 observations).
        amount.evaluate({ major_over: 40 });
        amount.evaluate({ major_over: 41 });
        amount.evaluate({ major_over: 42 });
        expect(strategyEvaluation(amount.evaluate({ major_over: 45.2 }))?.outcome).toBe(true); // Δ 5.2 ≥ 5
        const rate = makeDriver(
            singleConditionStrategy(
                conditionOf('change_amount', ['major_over'], { mode: 'rate', value: 1, lookback: 3 })
            )
        );
        rate.evaluate({ major_over: 40 });
        rate.evaluate({ major_over: 41 });
        rate.evaluate({ major_over: 42 });
        expect(strategyEvaluation(rate.evaluate({ major_over: 42.5 }))?.outcome).toBe(false); // Δ2.5 < 1×3
        expect(strategyEvaluation(rate.evaluate({ major_over: 45.5 }))?.outcome).toBe(true); // Δ4.5 ≥ 1×3
    });

    test('reversal fires when the threshold is reached and direction flips', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('reversal', ['major_over'], { threshold: 30, lookback: 5, direction: 'up_then_down' })
            )
        );
        // 29 stays inside the lookback window when the reversal fires.
        driver.evaluate({ major_over: 29 });
        driver.evaluate({ major_over: 32 });
        driver.evaluate({ major_over: 33 });
        driver.evaluate({ major_over: 34 });
        driver.evaluate({ major_over: 35 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 31 }))?.outcome).toBe(true); // was ≤30 in window, now falling
        expect(strategyEvaluation(driver.evaluate({ major_over: 33 }))?.outcome).toBe(false); // rising again
    });

    test('stable holds when the spread stays within tolerance', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('stable', ['major_over'], { observations: 3, tolerance: 0.5 }))
        );
        driver.evaluate({ major_over: 50 });
        driver.evaluate({ major_over: 50.4 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 50.2 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ major_over: 51.5 }))?.outcome).toBe(false);
    });

    test('sequence conditions must complete in order', () => {
        const sequence = conditionOf('sequence', ['major_over'], {
            withinObservations: 50,
            steps: [
                conditionOf('threshold_below', ['major_over'], { value: 30 }),
                conditionOf('threshold_above', ['major_over'], { value: 50 }),
            ],
        });
        const driver = makeDriver(singleConditionStrategy(sequence));
        // Step 1 true, step 2 not yet.
        expect(strategyEvaluation(driver.evaluate({ major_over: 20 }))?.outcome).toBe(false);
        // Step 2 completes the sequence.
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.outcome).toBe(true);
        // Sequence restarted — still above 50 but step 1 (below 30) not satisfied.
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.outcome).toBe(false);
    });

    test('comparison operators cover equality, ordering, crossings and joint movement', () => {
        const equal = makeDriver(
            singleConditionStrategy(
                conditionOf('comparison', ['major_over', 'mirror_over'], { operator: 'equal', tolerance: 0.2 })
            )
        );
        expect(strategyEvaluation(equal.evaluate({ major_over: 50, mirror_over: 50.1 }))?.outcome).toBe(true);
        expect(strategyEvaluation(equal.evaluate({ major_over: 50, mirror_over: 51 }))?.outcome).toBe(false);

        const crossing = makeDriver(
            singleConditionStrategy(
                conditionOf('comparison', ['major_over', 'mirror_over'], { operator: 'crossing_equality', lookback: 1 })
            )
        );
        crossing.evaluate({ major_over: 49, mirror_over: 50 });
        expect(strategyEvaluation(crossing.evaluate({ major_over: 51, mirror_over: 50 }))?.outcome).toBe(true);
        expect(strategyEvaluation(crossing.evaluate({ major_over: 52, mirror_over: 50 }))?.outcome).toBe(false);

        const bothRising = makeDriver(
            singleConditionStrategy(
                conditionOf('comparison', ['major_over', 'mirror_over'], { operator: 'both_rising', lookback: 1 })
            )
        );
        bothRising.evaluate({ major_over: 50, mirror_over: 40 });
        expect(strategyEvaluation(bothRising.evaluate({ major_over: 51, mirror_over: 41 }))?.outcome).toBe(true);
        expect(strategyEvaluation(bothRising.evaluate({ major_over: 52, mirror_over: 40.5 }))?.outcome).toBe(false);

        const oneStable = makeDriver(
            singleConditionStrategy(
                conditionOf('comparison', ['major_over', 'mirror_over'], {
                    operator: 'one_stable_other_moves',
                    lookback: 1,
                    tolerance: 0.2,
                })
            )
        );
        oneStable.evaluate({ major_over: 50, mirror_over: 40 });
        expect(strategyEvaluation(oneStable.evaluate({ major_over: 50.05, mirror_over: 42 }))?.outcome).toBe(true);
        expect(strategyEvaluation(oneStable.evaluate({ major_over: 52, mirror_over: 44 }))?.outcome).toBe(false);
    });

    test('negated conditions invert their result', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }, { negate: true }))
        );
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.outcome).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 40 }))?.outcome).toBe(true);
    });

    test('persistObservations requires the raw truth to hold before qualifying', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('threshold_above', ['major_over'], { value: 50, persistObservations: 2 })
            )
        );
        driver.evaluate({ major_over: 60 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.outcome).toBe(true);
        const driver2 = makeDriver(
            singleConditionStrategy(
                conditionOf('threshold_above', ['major_over'], { value: 50, persistObservations: 2 })
            )
        );
        expect(strategyEvaluation(driver2.evaluate({ major_over: 60 }))?.outcome).toBe(false); // 1st observation only
    });
});

describe('Histogram Automation Engine — strategy structure', () => {
    test('AND combine requires every group, OR combine accepts any', () => {
        const groupA = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [conditionOf('threshold_above', ['major_over'], { value: 50 })],
        };
        const groupB = {
            ...createDefaultHistogramAutomationGroup('mirror'),
            conditions: [conditionOf('threshold_above', ['mirror_over'], { value: 50 })],
        };
        const andSettings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 999 }));
        const strategy = andSettings.strategies[0];
        strategy.combine = 'AND';
        strategy.groups = [groupA, groupB];
        const andDriver = makeDriver(andSettings);
        expect(strategyEvaluation(andDriver.evaluate({ major_over: 60, mirror_over: 40 }))?.outcome).toBe(false);
        expect(strategyEvaluation(andDriver.evaluate({ major_over: 60, mirror_over: 60 }))?.outcome).toBe(true);

        strategy.combine = 'OR';
        const orDriver = makeDriver(andSettings);
        expect(strategyEvaluation(orDriver.evaluate({ major_over: 60, mirror_over: 40 }))?.outcome).toBe(true);
    });

    test('SEQUENCE combine advances groups in order', () => {
        const groupA = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [conditionOf('threshold_below', ['major_over'], { value: 30 })],
        };
        const groupB = {
            ...createDefaultHistogramAutomationGroup('mirror'),
            conditions: [conditionOf('threshold_above', ['mirror_over'], { value: 60 })],
        };
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 999 }));
        const strategy = settings.strategies[0];
        strategy.combine = 'SEQUENCE';
        strategy.groups = [groupA, groupB];
        const driver = makeDriver(settings);
        expect(strategyEvaluation(driver.evaluate({ major_over: 20, mirror_over: 70 }))?.outcome).toBe(true); // A then B both true → completes
        driver.evaluate({ major_over: 40, mirror_over: 40 }); // reset — A false
        expect(strategyEvaluation(driver.evaluate({ major_over: 40, mirror_over: 70 }))?.outcome).toBe(false); // B true but A not satisfied first
        expect(strategyEvaluation(driver.evaluate({ major_over: 20, mirror_over: 70 }))?.outcome).toBe(true);
    });

    test('negated groups invert their outcome', () => {
        const group = {
            ...createDefaultHistogramAutomationGroup('major'),
            negate: true,
            conditions: [conditionOf('threshold_above', ['major_over'], { value: 50 })],
        };
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 999 }));
        settings.strategies[0].groups = [group];
        const driver = makeDriver(settings);
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.outcome).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 40 }))?.outcome).toBe(true);
    });

    test('rising-edge qualification produces one event per transition', () => {
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }))
        );
        expect(strategyEvaluation(driver.evaluate({ major_over: 60 }))?.justQualified).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ major_over: 61 }))?.justQualified).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 62 }))?.justQualified).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 40 }))?.justQualified).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ major_over: 55 }))?.justQualified).toBe(true);
    });

    test('templates requiring unavailable roles never qualify', () => {
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }));
        const strategy = settings.strategies[0];
        strategy.template = 'C'; // confirmation-only
        strategy.groups = [
            {
                ...createDefaultHistogramAutomationGroup('confirmation'),
                conditions: [conditionOf('threshold_above', ['major_over'], { value: 50 })],
            },
        ];
        const driver = makeDriver(settings);
        // 'major_over' provided but role availability lacks 'confirmation'
        // → the template can never qualify on this section.
        const evaluation = driver.evaluate({ major_over: 60 }, MAJOR_MIRROR);
        expect(strategyEvaluation(evaluation)?.outcome).toBe(false);
        // With the confirmation role available the group evaluates its
        // condition against the provided data and qualifies.
        const evaluation2 = driver.evaluate({ major_over: 60, confirmation_even: 60 }, MAJOR_CONFIRMATION);
        expect(strategyEvaluation(evaluation2)?.outcome).toBe(true);
    });

    test('confirmation-bound templates report awaitingConfirmation', () => {
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }));
        const strategy = settings.strategies[0];
        strategy.template = 'M'; // major with confirmation-histogram confirmation
        strategy.combine = 'AND';
        strategy.groups = [
            {
                ...createDefaultHistogramAutomationGroup('major'),
                conditions: [conditionOf('threshold_above', ['major_over'], { value: 50 })],
            },
            {
                ...createDefaultHistogramAutomationGroup('confirmation'),
                conditions: [conditionOf('threshold_above', ['confirmation_even'], { value: 90 })],
            },
        ];
        const driver = makeDriver(settings);
        const partial = strategyEvaluation(
            driver.evaluate({ major_over: 60, confirmation_even: 40 }, MAJOR_CONFIRMATION)
        );
        expect(partial?.outcome).toBe(false);
        expect(partial?.awaitingConfirmation).toBe(true);
        const qualified = strategyEvaluation(
            driver.evaluate({ major_over: 60, confirmation_even: 95 }, MAJOR_CONFIRMATION)
        );
        expect(qualified?.outcome).toBe(true);
        expect(qualified?.awaitingConfirmation).toBe(false);
    });

    test('directional agreement templates require one shared direction', () => {
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }));
        const strategy = settings.strategies[0];
        strategy.template = 'X';
        strategy.agreementLookback = 1;
        strategy.stabilityTolerance = 0.5;
        strategy.groups = [
            {
                ...createDefaultHistogramAutomationGroup('major'),
                conditions: [conditionOf('threshold_above', ['major_over'], { value: 10 })],
            },
            {
                ...createDefaultHistogramAutomationGroup('mirror'),
                conditions: [conditionOf('threshold_above', ['mirror_over'], { value: 10 })],
            },
        ];
        const driver = makeDriver(settings);
        // Both move up (deltas exceed the stability tolerance).
        driver.evaluate({ major_over: 50, mirror_over: 40 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 52, mirror_over: 42 }))?.outcome).toBe(true);
        // Conflicting directions.
        driver.evaluate({ major_over: 52, mirror_over: 43 });
        expect(strategyEvaluation(driver.evaluate({ major_over: 54, mirror_over: 42 }))?.outcome).toBe(false);
    });

    test('neutral role templates require the neutral role to stay stable', () => {
        const settings = singleConditionStrategy(conditionOf('threshold_above', ['major_over'], { value: 50 }));
        const strategy = settings.strategies[0];
        strategy.template = 'R'; // major + mirror agree, confirmation neutral
        strategy.agreementLookback = 1;
        strategy.stabilityTolerance = 0.5;
        strategy.groups = [
            {
                ...createDefaultHistogramAutomationGroup('major'),
                conditions: [conditionOf('threshold_above', ['major_over'], { value: 10 })],
            },
            {
                ...createDefaultHistogramAutomationGroup('mirror'),
                conditions: [conditionOf('threshold_above', ['mirror_over'], { value: 10 })],
            },
            {
                ...createDefaultHistogramAutomationGroup('confirmation'),
                conditions: [conditionOf('threshold_above', ['confirmation_even'], { value: 10 })],
            },
        ];
        const driver = makeDriver(settings);
        driver.evaluate({ major_over: 50, mirror_over: 40, confirmation_even: 50 });
        // Major + mirror both rising, confirmation stable → qualify.
        expect(
            strategyEvaluation(driver.evaluate({ major_over: 52, mirror_over: 42, confirmation_even: 50.1 }))?.outcome
        ).toBe(true);
        // Confirmation moving beyond the stability tolerance → neutral violated.
        driver.evaluate({ major_over: 52, mirror_over: 42, confirmation_even: 53 });
        expect(
            strategyEvaluation(driver.evaluate({ major_over: 54, mirror_over: 44, confirmation_even: 50 }))?.outcome
        ).toBe(false);
    });
});

describe('Histogram Automation Engine — templates and availability', () => {
    test('all 26 templates + custom exist with unique ids', () => {
        const ids = Object.keys(HISTOGRAM_AUTOMATION_TEMPLATES);
        expect(ids).toHaveLength(27);
        expect(new Set(ids).size).toBe(27);
    });

    test('templateAvailableForRoles gates by required roles', () => {
        expect(templateAvailableForRoles('A', MAJOR_ONLY)).toBe(true);
        expect(templateAvailableForRoles('B', MAJOR_ONLY)).toBe(false);
        expect(templateAvailableForRoles('D', MAJOR_MIRROR)).toBe(true);
        expect(templateAvailableForRoles('D', MAJOR_ONLY)).toBe(false);
        expect(templateAvailableForRoles('E', MAJOR_CONFIRMATION)).toBe(true);
        expect(templateAvailableForRoles('G', ALL_ROLES)).toBe(true);
        expect(templateAvailableForRoles('G', MAJOR_MIRROR)).toBe(false);
        expect(templateAvailableForRoles('custom', MAJOR_ONLY, true)).toBe(true);
    });
});

describe('Histogram Automation Engine — settings sanitization', () => {
    test('normalize drops invalid shapes and keeps defaults disabled', () => {
        const settings = normalizeHistogramAutomationSettings(undefined);
        expect(settings.enabled).toBe(false);
        expect(settings.autoExecute).toBe(false);
        expect(settings.strategies).toEqual([]);
        expect(settings.reEntryPolicy).toBe('cycle');
    });

    test('normalize preserves valid strategies and strips unknown condition types', () => {
        const raw = {
            enabled: true,
            autoExecute: true,
            reEntryPolicy: 'fresh',
            strategies: [
                {
                    id: 's1',
                    enabled: true,
                    template: 'A',
                    label: 'Major push',
                    combine: 'AND',
                    agreementLookback: 2,
                    stabilityTolerance: 0.4,
                    groups: [
                        {
                            id: 'g1',
                            role: 'major',
                            logic: 'OR',
                            negate: true,
                            conditions: [
                                {
                                    id: 'c1',
                                    enabled: true,
                                    type: 'threshold_above',
                                    categories: ['major_over'],
                                    negate: false,
                                    params: { value: 70, lookback: 2, persistObservations: 2 },
                                },
                                {
                                    id: 'c2',
                                    enabled: true,
                                    type: 'made_up_type',
                                    categories: ['x'],
                                    negate: false,
                                    params: {},
                                },
                            ],
                        },
                    ],
                    expiry: {
                        mode: 'observations',
                        observations: 4,
                        durationSeconds: 10,
                        thresholdCategory: null,
                        thresholdValue: 50,
                        thresholdDirection: 'below',
                    },
                },
            ],
        };
        const settings = normalizeHistogramAutomationSettings(raw);
        expect(settings.enabled).toBe(true);
        expect(settings.autoExecute).toBe(true);
        // Legacy 'fresh' migrates to the back-to-back cycle.
        expect(settings.reEntryPolicy).toBe('cycle');
        expect(settings.strategies).toHaveLength(1);
        const strategy = settings.strategies[0];
        expect(strategy.id).toBe('s1');
        expect(strategy.groups[0].negate).toBe(true);
        expect(strategy.groups[0].conditions).toHaveLength(1);
        expect(strategy.groups[0].conditions[0].params.value).toBe(70);
        expect(strategy.groups[0].conditions[0].params.persistObservations).toBe(2);
        // Legacy tick-based expiry migrates to 'none' — signals stay valid
        // until they execute the valid trade.
        expect(strategy.expiry.mode).toBe('none');
        expect(strategy.expiry.observations).toBe(4);
    });

    test('normalize clamps out-of-range numbers', () => {
        const settings = normalizeHistogramAutomationSettings({
            strategies: [
                {
                    template: 'A',
                    groups: [
                        {
                            role: 'major',
                            conditions: [
                                {
                                    type: 'threshold_above',
                                    categories: ['major_over'],
                                    params: { value: 1e12, lookback: -5 },
                                },
                            ],
                        },
                    ],
                },
            ],
        });
        const condition = settings.strategies[0].groups[0].conditions[0];
        expect(condition.params.lookback).toBeGreaterThanOrEqual(1);
        expect(condition.params.value).toBeLessThanOrEqual(1000);
    });
});

describe('Histogram Automation Engine — gate predicate', () => {
    test('gate is active only when enabled AND autoExecute', () => {
        expect(isHistogramAutomationExecutionGateActive(undefined)).toBe(false);
        expect(isHistogramAutomationExecutionGateActive({ ...createDefaultHistogramAutomationSettings() })).toBe(false);
        expect(
            isHistogramAutomationExecutionGateActive({ ...createDefaultHistogramAutomationSettings(), enabled: true })
        ).toBe(false);
        expect(
            isHistogramAutomationExecutionGateActive({
                ...createDefaultHistogramAutomationSettings(),
                enabled: true,
                autoExecute: true,
            })
        ).toBe(true);
    });
});

describe('Histogram Automation Engine — recovery execution mode', () => {
    test('recovery policy is accepted and recoveryAttempts defaults to 2', () => {
        const settings = normalizeHistogramAutomationSettings({
            reEntryPolicy: 'recovery',
            enabled: true,
            autoExecute: true,
        });
        expect(settings.reEntryPolicy).toBe('recovery');
        expect(settings.recoveryAttempts).toBe(2);
    });

    test('recoveryAttempts is clamped to 1..10', () => {
        expect(normalizeHistogramAutomationSettings({ recoveryAttempts: -3 }).recoveryAttempts).toBe(1);
        expect(normalizeHistogramAutomationSettings({ recoveryAttempts: 99 }).recoveryAttempts).toBe(10);
        expect(normalizeHistogramAutomationSettings({ recoveryAttempts: 'not-a-number' }).recoveryAttempts).toBe(2);
    });

    test('legacy single/fresh policies migrate to the back-to-back cycle', () => {
        // The one-entry-per-signal policies stopped or idled the run after a
        // single trade (the reported auto-mode bug); they are retired.
        expect(normalizeHistogramAutomationSettings({ reEntryPolicy: 'single' }).reEntryPolicy).toBe('cycle');
        expect(normalizeHistogramAutomationSettings({ reEntryPolicy: 'fresh' }).reEntryPolicy).toBe('cycle');
        expect(normalizeHistogramAutomationSettings({ reEntryPolicy: 'immediate' }).reEntryPolicy).toBe('immediate');
        expect(normalizeHistogramAutomationSettings({ reEntryPolicy: 'made_up' }).reEntryPolicy).toBe('cycle');
    });

    test('default signal lifetime is none — no tick expiry during analysis', () => {
        expect(createDefaultHistogramAutomationStrategy('custom').expiry.mode).toBe('none');
        const migrated = normalizeHistogramAutomationSettings({
            strategies: [
                {
                    id: 's1',
                    template: 'A',
                    expiry: { mode: 'duration', durationSeconds: 45 },
                },
            ],
        });
        expect(migrated.strategies[0].expiry.mode).toBe('none');
    });
});

describe('Histogram Automation Engine — tick balance mapping', () => {
    test('mapHistogramBalanceCondition maps the three beginner modes onto standard conditions', () => {
        const rise = mapHistogramBalanceCondition('rise_lead', 2);
        expect(rise.type).toBe('threshold_above');
        expect(rise.params.value).toBe(2);

        const fall = mapHistogramBalanceCondition('fall_lead', 2);
        expect(fall.type).toBe('threshold_below');
        expect(fall.params.value).toBe(-2);

        const balanced = mapHistogramBalanceCondition('balanced', 2);
        expect(balanced.type).toBe('threshold_within');
        expect(balanced.params.value).toBe(-2);
        expect(balanced.params.secondValue).toBe(2);
    });

    test('balance mapping round-trips through histogramBalanceModeOfCondition', () => {
        (
            [
                ['rise_lead', 2],
                ['fall_lead', 3],
                ['balanced', 4],
            ] as const
        ).forEach(([mode, tolerance]) => {
            const mapped = mapHistogramBalanceCondition(mode, tolerance);
            const condition = conditionOf(mapped.type, ['rf_primary_balance'], mapped.params);
            const recovered = histogramBalanceModeOfCondition(condition);
            expect(recovered).not.toBeNull();
            expect(recovered?.mode).toBe(mode);
            expect(recovered?.tolerance).toBe(tolerance);
        });
    });

    test('non-balance conditions report no balance mode', () => {
        expect(
            histogramBalanceModeOfCondition(conditionOf('threshold_above', ['major_over'], { value: 5 }))
        ).toBeNull();
    });

    test('isHistogramBalanceCategoryKey recognises balance categories only', () => {
        expect(isHistogramBalanceCategoryKey('rf_primary_balance')).toBe(true);
        expect(isHistogramBalanceCategoryKey('rf_confirmation_balance')).toBe(true);
        expect(isHistogramBalanceCategoryKey('major_over')).toBe(false);
        expect(isHistogramBalanceCategoryKey(undefined)).toBe(false);
    });

    test('rise-lead tick balance qualifies through the standard engine', () => {
        // Window holds 5 more RISE than FALL ticks → balance = +5; a
        // threshold_above(2) condition on the balance category qualifies.
        const driver = makeDriver(
            singleConditionStrategy(conditionOf('threshold_above', ['rf_primary_balance'], { value: 2 }))
        );
        expect(strategyEvaluation(driver.evaluate({ rf_primary_balance: 5 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ rf_primary_balance: 2 }))?.outcome).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ rf_primary_balance: -3 }))?.outcome).toBe(false);
    });

    test('balanced tolerance window qualifies symmetrically', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('threshold_within', ['rf_confirmation_balance'], { value: -2, secondValue: 2 })
            )
        );
        expect(strategyEvaluation(driver.evaluate({ rf_confirmation_balance: 0 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ rf_confirmation_balance: 2 }))?.outcome).toBe(true);
        expect(strategyEvaluation(driver.evaluate({ rf_confirmation_balance: 3 }))?.outcome).toBe(false);
        expect(strategyEvaluation(driver.evaluate({ rf_confirmation_balance: -3 }))?.outcome).toBe(false);
    });
});

describe('Histogram Automation Engine — plain-language descriptions', () => {
    // Mirrors the card's resolver: category key → plain label.
    const LABELS: Record<string, string> = {
        major_over: 'Major OVER',
        major_under: 'Major UNDER',
        confirmation_even: 'Confirmation EVEN',
    };
    const resolve = (key: string) => LABELS[key] ?? key;

    test('describeCondition explains a simple comparison without numbers', () => {
        const sentence = describeCondition(
            conditionOf('comparison', ['major_over', 'major_under'], { operator: 'equal', tolerance: 1 }),
            resolve
        );
        expect(sentence).toContain('Major OVER is EQUAL TO Major UNDER');
    });

    test('describeCondition explains percentage thresholds and emergence', () => {
        expect(describeCondition(conditionOf('threshold_above', ['major_under'], { value: 55 }), resolve)).toContain(
            'Major UNDER is above 55%'
        );
        expect(
            describeCondition(conditionOf('moved_above', ['major_under'], { threshold: 30, lookback: 5 }), resolve)
        ).toContain('Major UNDER emerged from below 30%');
    });

    test('describeCondition prefixes negated conditions and persistence', () => {
        const sentence = describeCondition(
            conditionOf('threshold_below', ['major_over'], { value: 40 }, { negate: true }),
            key => key
        );
        expect(sentence.startsWith('NOT —')).toBe(true);
        const persisted = describeCondition(
            conditionOf('threshold_above', ['major_over'], { value: 50, persistObservations: 3 })
        );
        expect(persisted).toContain('holding for 3 ticks in a row');
    });

    test('describeStrategy produces a full WHEN → trade sentence for SEQUENCE groups', () => {
        const group = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [conditionOf('comparison', ['major_over', 'major_under'], { operator: 'equal' })],
        };
        const secondGroup = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [conditionOf('moved_above', ['major_under'], { threshold: 30 })],
        };
        const strategy = {
            ...createDefaultHistogramAutomationStrategy('custom'),
            label: 'Equality then emergence',
            groups: [group, secondGroup],
            combine: 'SEQUENCE' as const,
            enabled: true,
        };
        const sentence = describeStrategy(strategy, resolve);
        expect(sentence).toContain('WHEN');
        expect(sentence).toContain('Major OVER is EQUAL TO Major UNDER');
        expect(sentence).toContain(', THEN');
        expect(sentence).toContain('Major UNDER emerged from below 30%');
        expect(sentence).toContain('trade your configured prediction');
    });

    test('describeStrategy mentions the confirmation leg and the signal lifetime', () => {
        const driverGroups = [
            {
                ...createDefaultHistogramAutomationGroup('major'),
                conditions: [conditionOf('threshold_above', ['major_over'], { value: 60 })],
            },
            {
                ...createDefaultHistogramAutomationGroup('confirmation'),
                conditions: [conditionOf('threshold_above', ['confirmation_even'], { value: 55 })],
            },
        ];
        const strategy = {
            ...createDefaultHistogramAutomationStrategy('M'),
            groups: driverGroups,
            enabled: true,
        };
        const sentence = describeStrategy(strategy, key => key);
        expect(sentence).toContain('confirmed by the Confirmation');
        // Default lifetime — the signal waits until it executes the trade.
        expect(sentence).toContain('stays valid until it executes the trade');
        const cancelling = describeStrategy(
            {
                ...strategy,
                expiry: { ...strategy.expiry, mode: 'threshold_breach' as const },
            },
            key => key
        );
        expect(cancelling).toContain('cancelled when the chosen histogram moves beyond its threshold');
    });

    test('describeStrategy guides the user when no conditions exist', () => {
        const strategy = { ...createDefaultHistogramAutomationStrategy('custom'), enabled: true };
        expect(describeStrategy(strategy)).toContain('no conditions yet');
    });
});

describe('Histogram Automation Engine — back-to-back cycle policy', () => {
    test('defaults to the back-to-back cycle with 3 trades per cycle', () => {
        const settings = createDefaultHistogramAutomationSettings();
        expect(settings.reEntryPolicy).toBe('cycle');
        expect(settings.cycleTrades).toBe(3);
        expect(settings.recoveryAttempts).toBe(2);
    });

    test('sanitize keeps a valid stored policy and clamps cycleTrades', () => {
        const stored = normalizeHistogramAutomationSettings({
            enabled: true,
            autoExecute: true,
            reEntryPolicy: 'recovery',
            cycleTrades: 999,
            strategies: [],
        });
        expect(stored.reEntryPolicy).toBe('recovery');
        expect(stored.cycleTrades).toBe(50); // clamped to the max
        const tiny = normalizeHistogramAutomationSettings({ reEntryPolicy: 'cycle', cycleTrades: 0 });
        expect(tiny.cycleTrades).toBe(1);
        const garbage = normalizeHistogramAutomationSettings({ reEntryPolicy: 'nope', cycleTrades: 'x' });
        expect(garbage.reEntryPolicy).toBe('cycle');
        expect(garbage.cycleTrades).toBe(3);
    });

    test('unknown settings gain the cycle fields with defaults', () => {
        const legacy = normalizeHistogramAutomationSettings({ enabled: true, strategies: [] });
        expect(legacy.reEntryPolicy).toBe('cycle');
        expect(legacy.cycleTrades).toBe(3);
    });

    test('level-armed policies are exactly immediate and cycle', () => {
        expect(isHistogramAutomationLevelArmedPolicy('cycle')).toBe(true);
        expect(isHistogramAutomationLevelArmedPolicy('immediate')).toBe(true);
        expect(isHistogramAutomationLevelArmedPolicy('single')).toBe(false);
        expect(isHistogramAutomationLevelArmedPolicy('fresh')).toBe(false);
        expect(isHistogramAutomationLevelArmedPolicy('recovery')).toBe(false);
        expect(isHistogramAutomationLevelArmedPolicy(undefined)).toBe(false);
    });

    test('the worked example qualifies at the catch-up moment', () => {
        // IF Major OVER is EQUAL TO Major UNDER (± 1) AND Major UNDER
        // emerged from below 30% within the last 5 ticks.
        const group = {
            ...createDefaultHistogramAutomationGroup('major'),
            logic: 'AND' as const,
            conditions: [
                conditionOf('comparison', ['major_over', 'major_under'], { operator: 'equal', tolerance: 1 }),
                conditionOf('moved_above', ['major_under'], { threshold: 30, lookback: 5 }),
            ],
        };
        const strategy = {
            ...createDefaultHistogramAutomationStrategy('custom'),
            label: 'Catch-up equality',
            groups: [group],
            enabled: true,
        };
        const driver = makeDriver({
            ...createDefaultHistogramAutomationSettings(),
            strategies: [strategy],
        });
        // Under rises from far below 30% while Over sits near 45% (one
        // warm-up observation precedes the lookback window).
        const underSeries = [12, 18, 24, 29, 38, 44.5];
        const overSeries = [45, 45, 45, 45, 45, 45];
        let evaluation: ReturnType<typeof observeHistogramAutomation> | null = null;
        for (let i = 0; i < underSeries.length; i += 1) {
            evaluation = driver.evaluate({ major_over: overSeries[i], major_under: underSeries[i] });
        }
        // At the final observation equality holds (44.5 vs 45 ± 1) AND the
        // under histogram emerged from below 30% inside the lookback.
        expect(evaluation && strategyEvaluation(evaluation)?.outcome).toBe(true);
        // Once the gap widens the strategy disqualifies again.
        const after = driver.evaluate({ major_over: 45, major_under: 30 });
        expect(strategyEvaluation(after)?.outcome).toBe(false);
    });

    test('a strategy that stays qualified keeps reporting outcome (level-arming fuel)', () => {
        const driver = makeDriver(
            singleConditionStrategy(
                conditionOf('comparison', ['major_over', 'major_under'], { operator: 'equal', tolerance: 1 })
            )
        );
        driver.evaluate({ major_over: 40, major_under: 40 });
        const second = driver.evaluate({ major_over: 40.5, major_under: 40.2 });
        expect(strategyEvaluation(second)?.outcome).toBe(true);
        expect(strategyEvaluation(second)?.justQualified).toBe(false); // edge already consumed
        const third = driver.evaluate({ major_over: 40.4, major_under: 40.6 });
        expect(strategyEvaluation(third)?.outcome).toBe(true); // still holds — level arming re-arms
    });
});
