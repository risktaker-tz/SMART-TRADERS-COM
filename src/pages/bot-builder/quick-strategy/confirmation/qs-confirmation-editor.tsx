/**
 * Quick Strategy Confirmation Editor
 *
 * Ported from Trading Lab's BlockConfirmationEditor + LandingRuleEditor.
 * Provides full parity with Trading Lab's confirmation flow:
 * - Breakout After Movement Sequence / Digit Sequence
 * - Breakout and Digit Reappearance
 * - Breakout, Reappearance and Second Breakout
 * - Breakout Landing On / Reappearance Landing On
 * - All dynamic dependencies per confirmation mode
 */

import React from 'react';
import { localize } from '@deriv-com/translations';
import {
    QS_CONFIRMATION_MODE_OPTIONS,
    QS_LANDING_RULE_OPTIONS,
    QS_DIGIT_GROUP_OPTIONS,
    QS_PERCENTAGE_RANK_OPTIONS,
    qsUsesMovement,
    qsUsesDigitBreakout,
    qsUsesReappearance,
    qsUsesSecondBreakout,
    qsUsesLanding,
    qsLandingRequiresValue,
    qsLandingRequiresGroup,
    qsLandingRequiresRank,
} from '../confirmation';
import type {
    QSConfirmationConfig,
    QSLandingRule,
    QSLandingRuleType,
    QSDigitGroupPreset,
    QSPercentageRank,
    QSConfirmationMode,
    QSReferenceDirection,
} from '../confirmation';

// ── Reusable sub-components using Quick Strategy styling ──

const QSDropdown: React.FC<{
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
    className?: string;
}> = ({ value, options, onChange, className = '' }) => (
    <div className={`dc-input__wrapper qs-confirmation__control qs-confirmation__control--select ${className}`}>
        <select
            className='dc-input__field'
            value={value}
            onChange={e => onChange(e.target.value)}
        >
            {options.map(opt => (
                <option key={opt.value} value={opt.value}>
                    {opt.label}
                </option>
            ))}
        </select>
    </div>
);

const QSNumberField: React.FC<{
    value: number;
    onChange: (value: number) => void;
    min: number;
    max: number;
    step?: number;
    placeholder?: string;
    className?: string;
}> = ({ value, onChange, min, max, step = 1, placeholder, className = '' }) => (
    <div className={`dc-input__wrapper qs-confirmation__control qs-confirmation__control--number ${className}`}>
        <input
            type='number'
            className='dc-input__field'
            value={value}
            min={min}
            max={max}
            step={step}
            placeholder={placeholder}
            onChange={e => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v)) onChange(v);
            }}
        />
    </div>
);

const QSTextField: React.FC<{
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    className?: string;
}> = ({ value, onChange, placeholder, className = '' }) => (
    <div className={`dc-input__wrapper qs-confirmation__control qs-confirmation__control--text ${className}`}>
        <input
            type='text'
            className='dc-input__field'
            value={value}
            placeholder={placeholder}
            onChange={e => onChange(e.target.value)}
        />
    </div>
);

// ── Landing Rule Editor (mirrors Trading Lab's LandingRuleEditor) ──

const QSLandingRuleEditor: React.FC<{
    landing: QSLandingRule;
    onChange: (landing: QSLandingRule) => void;
    label: string;
}> = ({ landing, onChange, label }) => (
    <div className='qs-confirmation__landing-rule'>
        <span className='qs-confirmation__landing-label'>{label}</span>
        <QSDropdown
            value={landing.type}
            options={QS_LANDING_RULE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
            onChange={v => onChange({ ...landing, type: v as QSLandingRuleType })}
        />
        {qsLandingRequiresValue(landing.type) && (
            <QSNumberField
                value={landing.value}
                onChange={v => onChange({ ...landing, value: Math.round(v) })}
                min={0}
                max={9}
                placeholder='Digit'
            />
        )}
        {qsLandingRequiresGroup(landing.type) && (
            <>
                <QSDropdown
                    value={landing.groupPreset}
                    options={QS_DIGIT_GROUP_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                    onChange={v => onChange({ ...landing, groupPreset: v as QSDigitGroupPreset })}
                />
                {landing.groupPreset === 'custom' && (
                    <QSTextField
                        value={landing.customGroup}
                        onChange={v => onChange({ ...landing, customGroup: v })}
                        placeholder='e.g. 1,3,7'
                    />
                )}
            </>
        )}
        {qsLandingRequiresRank(landing.type) && (
            <>
                <QSNumberField
                    value={landing.percentageLookback}
                    onChange={v => onChange({ ...landing, percentageLookback: Math.round(v) })}
                    min={10}
                    max={500}
                    placeholder='Sample size'
                />
                <QSDropdown
                    value={landing.rank}
                    options={QS_PERCENTAGE_RANK_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                    onChange={v => onChange({ ...landing, rank: v as QSPercentageRank })}
                />
            </>
        )}
    </div>
);

// ── Main Confirmation Editor Component ──

interface QsConfirmationEditorProps {
    confirmation: QSConfirmationConfig;
    onChange: (confirmation: QSConfirmationConfig) => void;
}

const QsConfirmationEditor: React.FC<QsConfirmationEditorProps> = ({
    confirmation,
    onChange,
}) => {
    const usesMovement = qsUsesMovement(confirmation.mode);
    const usesDigitBreakout = qsUsesDigitBreakout(confirmation.mode);
    const usesReappearance = qsUsesReappearance(confirmation.mode);
    const usesSecondBreakout = qsUsesSecondBreakout(confirmation.mode);
    const usesLanding = qsUsesLanding(confirmation.mode);

    const update = (patch: Partial<QSConfirmationConfig>) => {
        // Clear stale state when switching modes (adaptive UI, no overlap)
        const newConfirmation = { ...confirmation, ...patch };

        // If mode changed away from a type, clear its stale state
        if (patch.mode !== undefined && patch.mode !== confirmation.mode) {
            if (!qsUsesReappearance(patch.mode as QSConfirmationMode)) {
                newConfirmation.reappearanceLandingEnabled = false;
            }
            if (!qsUsesSecondBreakout(patch.mode as QSConfirmationMode)) {
                newConfirmation.secondBreakoutTimeoutTicks = 10;
            }
            if (!qsUsesLanding(patch.mode as QSConfirmationMode)) {
                newConfirmation.landingEnabled = false;
            }
            if (!qsUsesMovement(patch.mode as QSConfirmationMode)) {
                newConfirmation.count = 3;
            }
            if (!qsUsesDigitBreakout(patch.mode as QSConfirmationMode)) {
                newConfirmation.timeoutTicks = 10;
            }
        }

        onChange(newConfirmation);
    };

    const isExpanded = confirmation.mode !== 'none';

    return (
        <div className='qs-confirmation'>
            <div className='qs-confirmation__header'>
                <span className='qs-confirmation__title'>
                    {localize('Entry Confirmation')}
                </span>
                <QSDropdown
                    value={confirmation.mode}
                    options={QS_CONFIRMATION_MODE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                    onChange={v => update({ mode: v as QSConfirmationMode })}
                    className='qs-confirmation__mode-select'
                />
            </div>

            {isExpanded && (
                <div className='qs-confirmation__body'>
                    {/* Movement-based confirmation fields */}
                    {usesMovement && (
                        <div className='qs-confirmation__row'>
                            <QSNumberField
                                value={confirmation.count}
                                onChange={v => update({ count: Math.round(v) })}
                                min={1}
                                max={100}
                                placeholder='Ticks'
                            />
                            <span className='qs-confirmation__word'>
                                {localize('ticks relative to')}
                            </span>
                            <QSDropdown
                                value={confirmation.referenceDirection}
                                options={[
                                    { value: 'rise', label: localize('Rise') },
                                    { value: 'fall', label: localize('Fall') },
                                ]}
                                onChange={v => update({ referenceDirection: v as QSReferenceDirection })}
                            />
                        </div>
                    )}

                    {/* Digit breakout fields */}
                    {usesDigitBreakout && (
                        <div className='qs-confirmation__row'>
                            <span className='qs-confirmation__word'>
                                {localize('Breakout within')}
                            </span>
                            <QSNumberField
                                value={confirmation.timeoutTicks}
                                onChange={v => update({ timeoutTicks: Math.round(v) })}
                                min={1}
                                max={1000}
                                placeholder='Ticks'
                            />
                            <span className='qs-confirmation__word'>
                                {localize('ticks')}
                            </span>
                        </div>
                    )}

                    {/* Reappearance fields */}
                    {usesReappearance && (
                        <div className='qs-confirmation__row'>
                            <span className='qs-confirmation__word'>
                                {localize('Reappear within')}
                            </span>
                            <QSNumberField
                                value={confirmation.reappearanceTimeoutTicks}
                                onChange={v => update({ reappearanceTimeoutTicks: Math.round(v) })}
                                min={1}
                                max={1000}
                                placeholder='Ticks'
                            />
                            <span className='qs-confirmation__word'>
                                {localize('ticks')}
                            </span>
                        </div>
                    )}

                    {/* Second breakout fields */}
                    {usesSecondBreakout && (
                        <div className='qs-confirmation__row'>
                            <span className='qs-confirmation__word'>
                                {localize('Breaks again within')}
                            </span>
                            <QSNumberField
                                value={confirmation.secondBreakoutTimeoutTicks}
                                onChange={v => update({ secondBreakoutTimeoutTicks: Math.round(v) })}
                                min={1}
                                max={1000}
                                placeholder='Ticks'
                            />
                            <span className='qs-confirmation__word'>
                                {localize('ticks')}
                            </span>
                        </div>
                    )}

                    {/* Landing condition section */}
                    {usesLanding && (
                        <div className='qs-confirmation__landing-section'>
                            <span className='qs-confirmation__landing-section-title'>
                                {localize('Breakout and Reappearance Landing Condition')}
                            </span>

                            {/* Breakout Landing On toggle */}
                            <label className='qs-confirmation__landing-toggle'>
                                <input
                                    type='checkbox'
                                    checked={confirmation.landingEnabled}
                                    onChange={e => update({ landingEnabled: e.target.checked })}
                                />
                                <span className='qs-confirmation__toggle-track' />
                                <span className='qs-confirmation__landing-toggle-text'>
                                    {localize('Breakout lands on')}
                                </span>
                                <span className='qs-confirmation__landing-status'>
                                    {confirmation.landingEnabled
                                        ? localize('Enabled')
                                        : localize('Optional')}
                                </span>
                            </label>

                            {/* Breakout Landing Rule Editor */}
                            {confirmation.landingEnabled && (
                                <QSLandingRuleEditor
                                    label={localize('BREAKOUT LANDS ON')}
                                    landing={confirmation.landing}
                                    onChange={landing => update({ landing })}
                                />
                            )}

                            {/* Reappearance Landing On toggle (only when reappearance is used) */}
                            {usesReappearance && (
                                <>
                                    <label className='qs-confirmation__landing-toggle'>
                                        <input
                                            type='checkbox'
                                            checked={confirmation.reappearanceLandingEnabled}
                                            onChange={e => update({ reappearanceLandingEnabled: e.target.checked })}
                                        />
                                        <span className='qs-confirmation__toggle-track' />
                                        <span className='qs-confirmation__landing-toggle-text'>
                                            {localize('Reappearance lands on')}
                                        </span>
                                        <span className='qs-confirmation__landing-status'>
                                            {confirmation.reappearanceLandingEnabled
                                                ? localize('Enabled')
                                                : localize('Optional')}
                                        </span>
                                    </label>

                                    {/* Reappearance Landing Rule Editor */}
                                    {confirmation.reappearanceLandingEnabled && (
                                        <QSLandingRuleEditor
                                            label={localize('REAPPEARANCE LANDS ON')}
                                            landing={confirmation.reappearanceLanding}
                                            onChange={reappearanceLanding => update({ reappearanceLanding })}
                                        />
                                    )}
                                </>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default QsConfirmationEditor;
