import React, { useState } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';

type CollapsibleCardProps = {
    title: React.ReactNode;
    ariaLabel?: string;
    subtitle?: React.ReactNode;
    headerActions?: React.ReactNode;
    defaultOpen?: boolean;
    // When provided, the expanded/collapsed state is remembered in
    // localStorage under this key, so the card stays as the user left it
    // when navigating away from a contract/tool and coming back (and across
    // page reloads). First visit falls back to defaultOpen.
    persistenceKey?: string;
    className?: string;
    bodyClassName?: string;
    children: React.ReactNode;
};

const CollapsibleCard = ({
    title,
    ariaLabel,
    subtitle,
    headerActions,
    defaultOpen = true,
    persistenceKey,
    className,
    bodyClassName,
    children,
}: CollapsibleCardProps) => {
    const [open, setOpen] = useState(() => {
        if (!persistenceKey) return defaultOpen;
        try {
            const stored = window.localStorage.getItem(persistenceKey);
            return stored === null ? defaultOpen : stored === '1';
        } catch {
            return defaultOpen;
        }
    });
    const toggleOpen = () => {
        const next = !open;
        setOpen(next);
        if (persistenceKey) {
            try {
                window.localStorage.setItem(persistenceKey, next ? '1' : '0');
            } catch {
                /* best-effort — the toggle still applies */
            }
        }
    };
    const accessibleLabel = ariaLabel || (typeof title === 'string' ? title : 'section');

    return (
        <section className={classNames('dtl__section', 'dtl__collapsible-card', className)}>
            <div className='dtl__collapsible-card-header'>
                <button
                    type='button'
                    className='dtl__collapsible-card-toggle'
                    aria-expanded={open}
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${accessibleLabel}`}
                    onClick={toggleOpen}
                >
                    <span className='dtl__collapsible-card-heading'>
                        <span className='dtl__collapsible-card-title'>{title}</span>
                        {subtitle && <span className='dtl__collapsible-card-subtitle'>{subtitle}</span>}
                    </span>
                    <Icon
                        icon='IcChevronDown'
                        className={classNames('dtl__collapsible-card-chevron', {
                            'dtl__collapsible-card-chevron--open': open,
                        })}
                    />
                </button>
                {headerActions && <div className='dtl__collapsible-card-actions'>{headerActions}</div>}
            </div>
            {open && <div className={classNames('dtl__collapsible-card-body', bodyClassName)}>{children}</div>}
        </section>
    );
};

export default CollapsibleCard;
