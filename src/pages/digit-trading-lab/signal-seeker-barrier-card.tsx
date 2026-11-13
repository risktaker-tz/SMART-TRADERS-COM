// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER AUTO PREDICTION BARRIER SETTINGS (UI)
//
// Card 6 — "Prediction Barrier Settings" (dual-series spec §2): ONE card,
// TWO clean sections — Series A (Over-side; default primary Over 1) and
// Series B (Under-side; default primary Under 8) — each with four
// INDEPENDENT per-stage prediction settings in execution order. Every
// stage has a freely selectable contract side (Over/Under dropdown) and
// its own exclusive barrier digit, in EITHER series; a stage's barrier is
// never coupled to another stage and no direction is forced by the
// section heading (§2). The headings describe the DEFAULT strategies.
//
// The card owns NO trading behavior: it writes the eight sides + digits
// into the tool's config (Series A → predictionSides/predictionBarriers,
// Series B → predictionSidesB/predictionBarriersB) and the controller
// reads the ACTIVE series' matching stage values at purchase time (future
// matching-stage purchases only — an open contract and its settlement
// record keep the contract they were bought with).
// ═══════════════════════════════════════════════════════════════════════

import React from 'react';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import { QuestionHint } from './form-fields';
import { DropdownField } from './form-fields';
import {
    SIGNAL_SEEKER_DEFAULT_BARRIERS,
    SIGNAL_SEEKER_SERIES_B_BARRIERS,
    SIGNAL_SEEKER_STAGE_KEYS,
    type SignalSeekerPredictionBarriers,
    type SignalSeekerPredictionSides,
    type SignalSeekerStageKey,
} from './signal-seeker-strategy';

const STAGE_LABELS: Record<SignalSeekerStageKey, string> = {
    stage_1_initial_over: 'Stage 1',
    stage_2_first_under: 'Stage 2',
    stage_3_recovery_over: 'Stage 3',
    stage_4_final_under: 'Stage 4',
};

/** Exactly the two allowed contract sides. */
const SIDE_OPTIONS: { value: string; label: string }[] = [
    { value: 'over', label: 'Over' },
    { value: 'under', label: 'Under' },
];

/** The accepted digits for a stage's side — Over 0–8, Under 1–9 (the
 * same exclusive-comparison clamps the Over & Under Automation engine
 * enforces; every offered value is a purchasable barrier). */
const barrierOptions = (side: 'over' | 'under'): { value: string; label: string }[] => {
    const low = side === 'over' ? 0 : 1;
    const high = side === 'over' ? 8 : 9;
    const options: { value: string; label: string }[] = [];
    for (let digit = low; digit <= high; digit += 1) options.push({ value: String(digit), label: String(digit) });
    return options;
};

export type SignalSeekerBarrierCardProps = {
    sides: SignalSeekerPredictionSides;
    barriers: SignalSeekerPredictionBarriers;
    /** Series B's independent per-stage sides + barriers (dual-series
     * spec §2) — same stage keys, own defaults and persistence. */
    sidesB: SignalSeekerPredictionSides;
    barriersB: SignalSeekerPredictionBarriers;
    /** Commit ONE stage's side in Series A — never touches other stages
     * or Series B. */
    onSideChange: (stage: SignalSeekerStageKey, side: 'over' | 'under') => void;
    /** Commit ONE stage's digit in Series A. */
    onChange: (stage: SignalSeekerStageKey, digit: number) => void;
    /** Commit ONE stage's side in Series B. */
    onSideChangeB: (stage: SignalSeekerStageKey, side: 'over' | 'under') => void;
    /** Commit ONE stage's digit in Series B. */
    onChangeB: (stage: SignalSeekerStageKey, digit: number) => void;
    /** Market Qualification Filter (dual-series spec §4) — default OFF
     * for new/unsaved configurations; saved choices always take
     * precedence. */
    filterEnabled: boolean;
    onFilterChange: (enabled: boolean) => void;
    /** Reset to Defaults (master spec §3) — the lab confirms and guards;
     * the card only renders the control and its inline confirm. */
    onReset: () => void;
    /** True while Signal Seeker Auto is running — reset waits for a stop. */
    resetBlocked: boolean;
    /** Per-user fold-state key (Signal Seeker presentation scoping).
     * Optional — omitted falls back to the card's defaultOpen. */
    foldPersistenceKey?: string;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

/** One series section: its heading describes the DEFAULT strategy
 * (§2) — every stage's side and digit remain freely selectable. */
const SeriesSection = ({
    heading,
    hint,
    sides,
    barriers,
    defaults,
    onSideChange,
    onChange,
}: {
    heading: string;
    hint: string;
    sides: SignalSeekerPredictionSides;
    barriers: SignalSeekerPredictionBarriers;
    defaults: Record<SignalSeekerStageKey, number>;
    onSideChange: (stage: SignalSeekerStageKey, side: 'over' | 'under') => void;
    onChange: (stage: SignalSeekerStageKey, digit: number) => void;
}) => (
    <div className='dtl__ss-series-section'>
        <span className='dtl__mm-labelrow'>
            <Text size='xs' color='prominent'>
                {heading}
            </Text>
            <QuestionHint label={heading} text={hint} />
        </span>
        {SIGNAL_SEEKER_STAGE_KEYS.map(stage => {
            const side = sides[stage];
            const value = String(barriers[stage]);
            const isDefault = barriers[stage] === defaults[stage];
            return (
                <div className='dtl__ss-field' key={stage}>
                    <span className='dtl__mm-labelrow'>
                        <Text size='xs' color='less-prominent'>
                            {STAGE_LABELS[stage]}
                            {!isDefault ? ` (default ${defaults[stage]})` : ''}
                        </Text>
                        <QuestionHint
                            label={`${heading} — ${STAGE_LABELS[stage]} prediction`}
                            text='The contract type (Over/Under) and prediction digit purchased at this stage of this series. Each stage is independent, in either series. The next purchase of this stage uses the selected contract.'
                        />
                    </span>
                    <div className='dtl__ss-field-pair'>
                        <DropdownField
                            label=''
                            noLabel
                            value={side}
                            options={SIDE_OPTIONS}
                            onChange={next => onSideChange(stage, next === 'under' ? 'under' : 'over')}
                        />
                        <DropdownField
                            label=''
                            noLabel
                            value={value}
                            options={barrierOptions(side)}
                            onChange={digit => onChange(stage, Number(digit))}
                        />
                    </div>
                </div>
            );
        })}
    </div>
);

const SignalSeekerBarrierCard = ({
    sides,
    barriers,
    sidesB,
    barriersB,
    onSideChange,
    onChange,
    onSideChangeB,
    onChangeB,
    filterEnabled,
    onFilterChange,
    onReset,
    resetBlocked,
    foldPersistenceKey,
    wrapCard,
}: SignalSeekerBarrierCardProps) => {
    const [confirmingReset, setConfirmingReset] = React.useState(false);
    const card = (
        <CollapsibleCard
            title='Prediction Barrier Settings'
            subtitle='Series A and Series B — contract type and prediction digit per stage'
            defaultOpen={false}
            persistenceKey={foldPersistenceKey}
        >
            <div className='dtl__mm-body'>
                <SeriesSection
                    heading='Series A — Over-side'
                    hint='Series A defaults: Stage 1 Over 1, Stage 2 Under 6, Stage 3 Over 2, Stage 4 Under 6. Every stage contract and barrier is freely changeable; the cycle runs entirely on the series chosen at Stage 1.'
                    sides={sides}
                    barriers={barriers}
                    defaults={SIGNAL_SEEKER_DEFAULT_BARRIERS}
                    onSideChange={onSideChange}
                    onChange={onChange}
                />
                <SeriesSection
                    heading='Series B — Under-side'
                    hint='Series B defaults: Stage 1 Under 8, Stage 2 Over 3, Stage 3 Under 7, Stage 4 Over 3. Every stage contract and barrier is freely changeable, independent of Series A.'
                    sides={sidesB}
                    barriers={barriersB}
                    defaults={SIGNAL_SEEKER_SERIES_B_BARRIERS}
                    onSideChange={onSideChangeB}
                    onChange={onChangeB}
                />

                {/* Market Qualification Filter — immediately after the
                    series sections (dual-series spec §4). Default OFF for
                    new/unsaved configurations; a saved choice always wins. */}
                <div className='dtl__ss-field'>
                    <label className='dtl__strategy-auto-toggle'>
                        <input
                            type='checkbox'
                            checked={filterEnabled}
                            onChange={event => onFilterChange(event.target.checked)}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Market Qualification Filter</span>
                    </label>
                </div>

                {/* Reset to Defaults — bottom of the card (master spec §3).
                    Two-step inline confirm; Cancel changes nothing; while
                    the bot runs the reset waits for a stop. */}
                <div className='dtl__ss-field dtl__ss-reset'>
                    {confirmingReset && !resetBlocked ? (
                        <>
                            <Text size='xs' color='less-prominent'>
                                Restore Signal Seeker Auto settings to defaults?
                            </Text>
                            <div className='dtl__ss-reset-actions'>
                                <button
                                    type='button'
                                    className='dtl__ss-reset-confirm'
                                    onClick={() => {
                                        setConfirmingReset(false);
                                        onReset();
                                    }}
                                >
                                    Reset
                                </button>
                                <button
                                    type='button'
                                    className='dtl__ss-reset-cancel'
                                    onClick={() => setConfirmingReset(false)}
                                >
                                    Cancel
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <button
                                type='button'
                                className='dtl__ss-reset-button'
                                onClick={() => setConfirmingReset(true)}
                            >
                                Reset to Defaults
                            </button>
                            {resetBlocked && confirmingReset && (
                                <Text size='xs' color='less-prominent'>
                                    Stop Signal Seeker Auto to reset.
                                </Text>
                            )}
                        </>
                    )}
                </div>
            </div>
        </CollapsibleCard>
    );

    return wrapCard ? wrapCard(card, 'prediction_barrier_settings') : card;
};

export default SignalSeekerBarrierCard;
