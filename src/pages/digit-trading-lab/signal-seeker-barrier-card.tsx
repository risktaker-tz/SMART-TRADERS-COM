// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER PREDICTION BARRIER SETTINGS (UI)
//
// Card 6 — "Prediction Barrier Settings" (enhancement spec §2): four
// INDEPENDENT per-stage prediction settings, shown in execution order.
// Each stage has a freely selectable contract side (Over/Under dropdown)
// and its own exclusive barrier digit. Stages 2 and 4 both default to
// Under 6 but are separate settings — editing one never touches the
// other.
//
// The card owns NO trading behavior: it writes the four sides + digits
// into the tool's config and the controller reads the relevant stage's
// values at purchase time (future matching-stage purchases only — an
// open contract and its settlement record keep the contract they were
// bought with).
// ═══════════════════════════════════════════════════════════════════════

import React from 'react';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import { QuestionHint } from './form-fields';
import { DropdownField } from './form-fields';
import {
    SIGNAL_SEEKER_DEFAULT_BARRIERS,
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
    /** Commit ONE stage's side — never touches the other stages. */
    onSideChange: (stage: SignalSeekerStageKey, side: 'over' | 'under') => void;
    /** Commit ONE stage's digit — never touches the other stages. */
    onChange: (stage: SignalSeekerStageKey, digit: number) => void;
    /** Market Qualification Filter (master spec §2) — default ON. */
    filterEnabled: boolean;
    onFilterChange: (enabled: boolean) => void;
    /** Reset to Defaults (master spec §3) — the lab confirms and guards;
     * the card only renders the control and its inline confirm. */
    onReset: () => void;
    /** True while Signal Seeker is running — reset waits for a stop. */
    resetBlocked: boolean;
    /** Per-user fold-state key (Signal Seeker presentation scoping).
     * Optional — omitted falls back to the card's defaultOpen. */
    foldPersistenceKey?: string;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

const SignalSeekerBarrierCard = ({
    sides,
    barriers,
    onSideChange,
    onChange,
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
            subtitle='Contract type and prediction digit per execution stage'
            defaultOpen={false}
            persistenceKey={foldPersistenceKey}
        >
            <div className='dtl__mm-body'>
                {SIGNAL_SEEKER_STAGE_KEYS.map(stage => {
                    const side = sides[stage];
                    const value = String(barriers[stage]);
                    const isDefault = barriers[stage] === SIGNAL_SEEKER_DEFAULT_BARRIERS[stage];
                    return (
                        <div className='dtl__ss-field' key={stage}>
                            <span className='dtl__mm-labelrow'>
                                <Text size='xs' color='less-prominent'>
                                    {STAGE_LABELS[stage]}
                                    {!isDefault ? ` (default ${SIGNAL_SEEKER_DEFAULT_BARRIERS[stage]})` : ''}
                                </Text>
                                <QuestionHint
                                    label={`${STAGE_LABELS[stage]} prediction`}
                                    text='The contract type (Over/Under) and prediction digit purchased at this stage. Each stage is independent. The next purchase of this stage uses the selected contract.'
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

                {/* Market Qualification Filter — immediately after stage 4
                    (master spec §2). OFF = exact legacy behavior. */}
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
                                Restore Signal Seeker settings to defaults?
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
                                    Stop Signal Seeker to reset.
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
