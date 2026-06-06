import classnames from 'classnames';
import { MessageTypes } from '@/external/bot-skeleton';
import { isDbotRTL } from '@/external/bot-skeleton/utils/workspace';
import { TJournalItemExtra, TJournalItemProps } from '../journal.types';
import DateItem from './date-item';
import FormatMessage from './format-message';

const renderLiveChainMessage = (message: string, className: string) => {
    const marker = ' | Latest 10 digits: ';
    const marker_index = message.indexOf(marker);

    if (marker_index === -1) {
        return <div className={classnames('journal__text', className)}>{message}</div>;
    }

    const title = message.slice(0, marker_index);
    const chain = message.slice(marker_index + marker.length);

    return (
        <div className={classnames('journal__text', className)}>
            <span className='journal__live-chain-title'>{title}</span>
            <span className='journal__live-chain-label'>Latest 10 digits</span>
            <span className='journal__live-chain-digits'>{chain}</span>
        </div>
    );
};

const getJournalItemContent = (
    message: string | ((value: () => void) => string),
    type: string,
    className: string,
    extra: TJournalItemExtra,
    measure: () => void
) => {
    switch (type) {
        case MessageTypes.SUCCESS: {
            return <FormatMessage logType={message as string} extra={extra} className={className} />;
        }
        case MessageTypes.NOTIFY: {
            if (typeof message === 'function') {
                return <div className={classnames('journal__text', className)}>{message(measure)}</div>;
            }
            if (className?.includes('journal__text--live-chain')) {
                return renderLiveChainMessage(message, className);
            }
            return <div className={classnames('journal__text', className)}>{message}</div>;
        }
        case MessageTypes.ERROR: {
            return <div className='journal__text--error journal__text'>{message as string}</div>;
        }
        default:
            return null;
    }
};

const JournalItem = ({ row, measure }: TJournalItemProps) => {
    const { date, time, message, message_type, className, extra } = row;
    const date_el = DateItem({ date, time });

    return (
        <div>
            <div className='list__animation' data-testid='mock-css-transition'>
                <div className='journal__item' dir={isDbotRTL() ? 'rtl' : 'ltr'}>
                    <div className='journal__item-content'>
                        {getJournalItemContent(message, message_type, className, extra as TJournalItemExtra, measure)}
                    </div>
                    <div className='journal__text-datetime'>{date_el}</div>
                </div>
            </div>
        </div>
    );
};

export default JournalItem;
