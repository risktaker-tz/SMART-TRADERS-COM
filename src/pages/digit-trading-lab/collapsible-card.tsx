import React, { useState } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';

type CollapsibleCardProps = {
    title: React.ReactNode;
    ariaLabel?: string;
    subtitle?: React.ReactNode;
    headerActions?: React.ReactNode;
    defaultOpen?: boolean;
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
    className,
    bodyClassName,
    children,
}: CollapsibleCardProps) => {
    const [open, setOpen] = useState(defaultOpen);
    const accessibleLabel = ariaLabel || (typeof title === 'string' ? title : 'section');

    return (
        <section className={classNames('dtl__section', 'dtl__collapsible-card', className)}>
            <div className='dtl__collapsible-card-header'>
                <button
                    type='button'
                    className='dtl__collapsible-card-toggle'
                    aria-expanded={open}
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${accessibleLabel}`}
                    onClick={() => setOpen(value => !value)}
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
