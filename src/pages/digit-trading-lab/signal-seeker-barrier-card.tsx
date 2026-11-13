// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER PREDICTION BARRIER SETTINGS (UI)
//
// Card 6 — "Prediction Barrier Settings" (enhancement spec §2): four
// INDEPENDENT per-stage prediction digit barriers, shown in execution
// order. The contract side of each stage is FIXED by the strategy
// (Over, Under, Over, Under) and is not editable; only the digit is.
// Stages 2 and 4 both default to 6 but are separate settings — editing
// one never touches the other.
//
// The card owns NO trading behavior: it writes the four digits into the
// tool's config and the controller reads the relevant stage's value at
// purchase time (future matching-stage purchases only — an open contract
// and its settlement record keep the barrier they were bought with).
// ═══════════════════════════════════════════════════════════════════════

import React from 'react';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import { QuestionHint } from './form-fields';
import { DropdownField } from './form-fields';
import {
    SIGNAL_SEEKER_DEFAULT_BARRIERS,
    SIGNAL_SEEKER_STAGE_KEYS,
    SIGNAL_SEEKER_STAGE_SIDES,
    type SignalSeekerPredictionBarriers,
    type SignalSeekerStageKey,
} from './signal-seeker-strategy';

const STAGE_LABELS: Record<SignalSeekerStageKey, string> = {
    stage_1_initial_over: 'Stage 1',
    stage_2_first_under: 'Stage 2',
    stage_3_recovery_over: 'Stage 3',
    stage_4_final_under: 'Stage 4',
};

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
    barriers: SignalSeekerPredictionBarriers;
    /** Commit ONE stage's digit — never touches the other stages. */
    onChange: (stage: SignalSeekerStageKey, digit: number) => void;
    /** Per-user fold-state key (Signal Seeker presentation scoping).
     * Optional — omitted falls back to the card's defaultOpen. */
    foldPersistenceKey?: string;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

const SignalSeekerBarrierCard = ({
    barriers,
    onChange,
    foldPersistenceKey,
    wrapCard,
}: SignalSeekerBarrierCardProps) => {
    const card = (
        <CollapsibleCard
            title='Prediction Barrier Settings'
            subtitle='One prediction digit per execution stage — sides are fixed'
            defaultOpen={false}
            persistenceKey={foldPersistenceKey}
        >
            <div className='dtl__mm-body'>
                {SIGNAL_SEEKER_STAGE_KEYS.map(stage => {
                    const side = SIGNAL_SEEKER_STAGE_SIDES[stage];
                    const value = String(barriers[stage]);
                    const isDefault = barriers[stage] === SIGNAL_SEEKER_DEFAULT_BARRIERS[stage];
                    return (
                        <div className='dtl__ss-field' key={stage}>
                            <span className='dtl__mm-labelrow'>
                                <Text size='xs' color='less-prominent'>
                                    {`${STAGE_LABELS[stage]} — ${side === 'over' ? 'Over' : 'Under'}`}
                                    {!isDefault ? ` (default ${SIGNAL_SEEKER_DEFAULT_BARRIERS[stage]})` : ''}
                                </Text>
                                <QuestionHint
                                    label={`${STAGE_LABELS[stage]} prediction`}
                                    text='The prediction digit purchased at this stage. Each stage is independent; the side is fixed by the strategy. The next purchase of this stage uses the selected digit.'
                                />
                            </span>
                            <DropdownField
                                label=''
                                noLabel
                                value={value}
                                options={barrierOptions(side)}
                                onChange={digit => onChange(stage, Number(digit))}
                            />
                        </div>
                    );
                })}
            </div>
        </CollapsibleCard>
    );

    return wrapCard ? wrapCard(card, 'prediction_barrier_settings') : card;
};

export default SignalSeekerBarrierCard;
