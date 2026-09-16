import React, { useMemo } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import {
    OverUnderAutoBarrier,
    OverUnderBarrierSelection,
    OverUnderDistributionSnapshot,
} from './over-under-tool-engine';

const BARRIER_OPTIONS: Array<{ key: OverUnderAutoBarrier; label: string }> = [
    { key: 'over_2', label: 'Over 2' },
    { key: 'over_3', label: 'Over 3' },
    { key: 'over_4', label: 'Over 4' },
    { key: 'under_7', label: 'Under 7' },
    { key: 'under_6', label: 'Under 6' },
    { key: 'under_5', label: 'Under 5' },
];

export const OverUnderDigitDistribution = ({
    distribution,
    latestDigit,
}: {
    distribution: OverUnderDistributionSnapshot;
    latestDigit: number | null;
}) => {
    const rankByDigit = useMemo(() => {
        const ranks = new Map<number, number>();
        distribution.percentages
            .map((percentage, digit) => ({ digit, percentage }))
            .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
            .forEach((item, index) => ranks.set(item.digit, index + 1));
        return ranks;
    }, [distribution.percentages]);

    return (
        <div className='dtl__matches-digit-grid dtl__over-under-digit-grid'>
            {distribution.percentages.map((percentage, digit) => (
                <div key={digit} className='dtl__matches-digit-cell'>
                    {latestDigit === digit && (
                        <Icon
                            key={`latest-${distribution.revision}`}
                            icon='IcChevronDown'
                            className='dtl__matches-digit-pointer'
                            aria-label={`Latest digit ${digit}`}
                        />
                    )}
                    <div
                        className={classNames(
                            'dtl__matches-digit',
                            `dtl__matches-digit--rank-${rankByDigit.get(digit) || 10}`,
                            { 'dtl__matches-digit--latest': latestDigit === digit }
                        )}
                    >
                        <span className='dtl__matches-digit-value'>{digit}</span>
                        <span className='dtl__matches-digit-percent'>{percentage.toFixed(1)}%</span>
                    </div>
                </div>
            ))}
        </div>
    );
};

export const OverUnderBarrierSelector = ({
    selection,
    onChange,
}: {
    selection: OverUnderBarrierSelection;
    onChange: (selection: OverUnderBarrierSelection) => void;
}) => (
    <div className='dtl__over-under-barriers'>
        {BARRIER_OPTIONS.map(option => {
            const enabled = selection[option.key];
            return (
                <button
                    type='button'
                    key={option.key}
                    className={classNames('dtl__over-under-barrier', {
                        'dtl__over-under-barrier--enabled': enabled,
                    })}
                    aria-pressed={enabled}
                    onClick={() => onChange({ ...selection, [option.key]: !enabled })}
                >
                    <span>{option.label}</span>
                    <strong>{enabled ? '− Remove' : '+ Add'}</strong>
                    {(option.key === 'over_4' || option.key === 'under_5') && (
                        <small>optional · added digit ≤ 9.4%</small>
                    )}
                </button>
            );
        })}
    </div>
);
