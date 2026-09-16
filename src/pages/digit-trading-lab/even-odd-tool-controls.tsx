import React, { useMemo } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import {
    EvenOddToolScope,
    EvenOddStrengthTier,
    EvenOddToolSide,
    EvenOddDistributionSnapshot,
} from './even-odd-tool-engine';

// ───────────── Colour constants ─────────────

const EVEN_COLORS = { dark: '#0d9488', medium: '#14b8a6', light: '#5eead4' } as const;
const ODD_COLORS  = { dark: '#d97706', medium: '#f59e0b', light: '#fbbf24' } as const;

const TIER_BADGE_VARIANT: Record<EvenOddStrengthTier, 'green' | 'blue' | 'yellow'> = {
    E5: 'green',
    O5: 'green',
    E4: 'blue',
    O4: 'blue',
    E3: 'yellow',
    O3: 'yellow',
};

const TIER_BADGE_LABEL: Record<EvenOddStrengthTier, string> = {
    E5: 'Strongest Even',
    O5: 'Strongest Odd',
    E4: 'Strong Even',
    O4: 'Strong Odd',
    E3: 'Qualified Even',
    O3: 'Qualified Odd',
};

// ───────────── Helpers ─────────────

const isEvenDigit = (d: number) => d % 2 === 0;

const scopeColor = (digit: number, scope: EvenOddToolScope) => {
    if (scope === 'both') return isEvenDigit(digit) ? EVEN_COLORS : ODD_COLORS;
    return scope === 'even' ? EVEN_COLORS : ODD_COLORS;
};

// ───────────── Scope options ─────────────

const SCOPE_OPTIONS: Array<{ key: EvenOddToolScope; label: string }> = [
    { key: 'even', label: 'Even' },
    { key: 'odd',  label: 'Odd' },
    { key: 'both', label: 'Both' },
];

// ───────────── Components ─────────────

export const EvenOddDigitDistribution = ({
    distribution,
    latestDigit,
    scope,
}: {
    distribution: EvenOddDistributionSnapshot;
    latestDigit: number | null;
    scope: EvenOddToolScope;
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
        <div className='dtl__matches-digit-grid dtl__even-odd-digit-grid'>
            {distribution.percentages.map((percentage, digit) => {
                const colors = scopeColor(digit, scope);
                return (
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
                                {
                                    'dtl__matches-digit--latest': latestDigit === digit,
                                    'dtl__even-odd-digit--even': isEvenDigit(digit),
                                    'dtl__even-odd-digit--odd': !isEvenDigit(digit),
                                }
                            )}
                            style={{
                                borderLeftColor: colors.medium,
                            }}
                        >
                            <span
                                className='dtl__matches-digit-value'
                                style={{ color: colors.dark }}
                            >
                                {digit}
                            </span>
                            <span className='dtl__matches-digit-percent'>
                                {percentage.toFixed(1)}%
                            </span>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export const EvenOddSideSelector = ({
    scope,
    onChange,
}: {
    scope: EvenOddToolScope;
    onChange: (scope: EvenOddToolScope) => void;
}) => (
    <div className='dtl__even-odd-scope-selector'>
        {SCOPE_OPTIONS.map(option => {
            const active = scope === option.key;
            const sideColor =
                option.key === 'even'
                    ? EVEN_COLORS
                    : option.key === 'odd'
                      ? ODD_COLORS
                      : undefined;

            return (
                <button
                    type='button'
                    key={option.key}
                    className={classNames('dtl__even-odd-scope-btn', {
                        'dtl__even-odd-scope-btn--active': active,
                        'dtl__even-odd-scope-btn--even': option.key === 'even',
                        'dtl__even-odd-scope-btn--odd': option.key === 'odd',
                        'dtl__even-odd-scope-btn--both': option.key === 'both',
                    })}
                    style={active && sideColor ? { borderColor: sideColor.dark, color: sideColor.dark } : undefined}
                    aria-pressed={active}
                    onClick={() => onChange(option.key)}
                >
                    {option.label}
                </button>
            );
        })}
    </div>
);

export const EvenOddTierBadge = ({
    tier,
}: {
    tier: EvenOddStrengthTier;
}) => {
    const variant = TIER_BADGE_VARIANT[tier];
    const label = TIER_BADGE_LABEL[tier];
    const isEven = tier.startsWith('E');
    const sideColor = isEven ? EVEN_COLORS : ODD_COLORS;

    return (
        <span
            className={classNames(
                'dtl__even-odd-tier-badge',
                `dtl__even-odd-tier-badge--${variant}`,
            )}
            style={{ borderColor: sideColor.dark }}
            title={label}
        >
            <strong style={{ color: sideColor.dark }}>{tier}</strong>
            <small>{label}</small>
        </span>
    );
};
