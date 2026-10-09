// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SHARED FORM FIELDS
//
// NumberField and DropdownField moved verbatim out of digit-trading-lab.tsx
// so sibling card modules (Step Index Hedging Automation) can render the
// exact same field styling and hint conventions WITHOUT importing the lab
// module itself (a circular import). Pure presentation — no logic.
// ═══════════════════════════════════════════════════════════════════════
import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import { useOnClickOutside } from '@/hooks/useOnClickOutside';

export const NumberField: React.FC<{
    label?: string;
    value: number;
    onChange: (v: number) => void;
    min: number;
    max?: number;
    step: number;
    disabled?: boolean;
    noLabel?: boolean;
    suffix?: string;
    hint?: string;
}> = ({ label, value, onChange, min, max, step, disabled, noLabel, suffix, hint }) => {
    const [local, setLocal] = useState(value.toString());
    useEffect(() => {
        setLocal(value.toString());
    }, [value]);

    return (
        <div className={classNames('dtl__mm-field', { 'dtl__mm-field--nolabel': noLabel })}>
            {!noLabel && (
                <>
                    <Text size='xs' color='less-prominent'>
                        {label}
                    </Text>
                    {hint && (
                        <Text size='xxs' color='general' className='dtl__mm-hint'>
                            {hint}
                        </Text>
                    )}
                </>
            )}
            <div className='dtl__mm-input-wrap'>
                <input
                    type='number'
                    className='dtl__mm-input'
                    aria-label={label}
                    value={local}
                    min={min}
                    max={max}
                    step={step}
                    disabled={disabled}
                    onChange={e => {
                        const v = e.target.value;
                        setLocal(v);
                        if (v !== '') {
                            const n = parseFloat(v);
                            if (!isNaN(n) && n >= min) {
                                const clamped = max !== undefined ? Math.min(max, n) : n;
                                onChange(clamped);
                            }
                        }
                    }}
                    onBlur={() => setLocal(value.toString())}
                />
                {suffix && <span className='dtl__mm-suffix'>{suffix}</span>}
            </div>
        </div>
    );
};

export const DropdownField: React.FC<{
    label?: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
    disabled?: boolean;
    noLabel?: boolean;
    hint?: string;
}> = ({ label, value, options, onChange, disabled, noLabel, hint }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useOnClickOutside(ref, () => setOpen(false));

    const selectedLabel = options.find(o => o.value === value)?.label || value;

    return (
        <div className={classNames('dtl__mm-field', { 'dtl__mm-field--nolabel': noLabel })}>
            {!noLabel && (
                <>
                    <Text size='xs' color='less-prominent'>
                        {label}
                    </Text>
                    {hint && (
                        <Text size='xxs' color='general' className='dtl__mm-hint'>
                            {hint}
                        </Text>
                    )}
                </>
            )}
            <div className='dtl__dropdown' ref={ref}>
                <button
                    className={classNames('dtl__dropdown-trigger', 'dtl__mm-dropdown-trigger', {
                        'dtl__dropdown-trigger--open': open,
                    })}
                    aria-label={label}
                    onClick={() => !disabled && setOpen(!open)}
                    disabled={disabled}
                >
                    <Text size='xs' color='prominent'>
                        {selectedLabel}
                    </Text>
                    <Icon icon='IcChevronDown' className={classNames('dtl__chevron', { 'dtl__chevron--open': open })} />
                </button>
                {open && (
                    <div className='dtl__dropdown-menu'>
                        {options.map(o => (
                            <button
                                key={o.value}
                                className={classNames('dtl__dropdown-item', {
                                    'dtl__dropdown-item--active': value === o.value,
                                })}
                                onClick={() => {
                                    onChange(o.value);
                                    setOpen(false);
                                }}
                            >
                                <Text size='xs' color='prominent'>
                                    {o.label}
                                </Text>
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
