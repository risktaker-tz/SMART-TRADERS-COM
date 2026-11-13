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
    foldPersistenceKey,
    wrapCard,
}: SignalSeekerBarrierCardProps) => {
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
            </div>
        </CollapsibleCard>
    );

    return wrapCard ? wrapCard(card, 'prediction_barrier_settings') : card;
};

export default SignalSeekerBarrierCard;
