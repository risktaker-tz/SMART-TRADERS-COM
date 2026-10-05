import React from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Text from '@/components/shared_ui/text';
import { getContractTypeDisplay } from '@/constants/contract';
import { useStore } from '@/hooks/useStore';
import { getSymbolDisplayNameSync } from '@/utils/symbol-display-name';
import { localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import ContractCardLoader from '../contract-card-loading';
import { getCardLabels } from '../shared';
import ContractCard from '../shared_ui/contract-card';
import type { TGetContractTypeDisplay } from '../shared_ui/types/common.types';
import type { TContractInfo, TContractStore } from '../shared/utils/contract/contract-types';
import { TSummaryCardProps } from './summary-card.types';

// The shared card header/footer declare sell/mobile/cancel props that this
// summary-card usage does not supply (they are only consumed on the
// positions/multiplier paths). The aliases below mirror exactly the props
// passed in this file — type-level only, runtime behavior is unchanged.
type TSummaryCardHeaderProps = Omit<React.ComponentProps<typeof ContractCard.Header>, 'is_mobile' | 'is_sell_requested' | 'onClickSell'> &
    Partial<Pick<React.ComponentProps<typeof ContractCard.Header>, 'is_mobile' | 'is_sell_requested' | 'onClickSell'>>;

const SummaryCardHeader = ContractCard.Header as unknown as React.FC<TSummaryCardHeaderProps>;

type TSummaryCardFooterProps = Omit<React.ComponentProps<typeof ContractCard.Footer>, 'is_sell_requested' | 'onClickCancel' | 'onClickSell' | 'server_time'> &
    Partial<Pick<React.ComponentProps<typeof ContractCard.Footer>, 'is_sell_requested' | 'onClickCancel' | 'onClickSell' | 'server_time'>>;

const SummaryCardFooter = ContractCard.Footer as unknown as React.FC<TSummaryCardFooterProps>;

// Body: this usage does not supply contract_update / cancellation-warning /
// progress-slider props (consumed only on the multiplier positions paths).
type TSummaryCardBodyProps = Omit<
    React.ComponentProps<typeof ContractCard.Body>,
    'contract_update' | 'should_show_cancellation_warning' | 'has_progress_slider' | 'toggleCancellationWarning'
> &
    Partial<
        Pick<
            React.ComponentProps<typeof ContractCard.Body>,
            'contract_update' | 'should_show_cancellation_warning' | 'has_progress_slider' | 'toggleCancellationWarning'
        >
    >;

const SummaryCardBody = ContractCard.Body as unknown as React.FC<TSummaryCardBodyProps>;

const SummaryCard = observer(({ contract_info, is_contract_loading, is_bot_running }: TSummaryCardProps) => {
    const { summary_card, run_panel, ui, common } = useStore();
    const { is_contract_completed, is_contract_inactive, is_multiplier, is_accumulator, setIsBotRunning } =
        summary_card;
    const { onClickSell, is_sell_requested, contract_stage } = run_panel;
    const { addToast, current_focus, removeToast, setCurrentFocus } = ui;
    const { server_time } = common;

    const { isDesktop } = useDevice();

    React.useEffect(() => {
        const cleanup = setIsBotRunning();
        return cleanup;
    }, [is_contract_loading]);

    const card_header = (
        <SummaryCardHeader
            contract_info={contract_info as TContractInfo}
            display_name={
                (contract_info as any)?.underlying_symbol
                    ? getSymbolDisplayNameSync((contract_info as any).underlying_symbol)
                    : ''
            }
            getCardLabels={getCardLabels}
            getContractTypeDisplay={getContractTypeDisplay as unknown as TGetContractTypeDisplay}
            has_progress_slider={!is_multiplier}
            is_sold={is_contract_completed}
            server_time={server_time}
        />
    );

    const card_body = (
        <SummaryCardBody
            addToast={addToast as NonNullable<typeof addToast>}
            contract_info={contract_info as TContractInfo}
            currency={contract_info?.currency ?? ''}
            current_focus={current_focus}
            error_message_alignment='left'
            getCardLabels={getCardLabels}
            getContractById={() => summary_card as unknown as TContractStore}
            is_mobile={!isDesktop}
            is_multiplier={is_multiplier}
            is_accumulator={is_accumulator}
            is_sold={is_contract_completed}
            removeToast={removeToast as NonNullable<typeof removeToast>}
            server_time={server_time}
            setCurrentFocus={setCurrentFocus}
        />
    );

    const card_footer = (
        <SummaryCardFooter
            contract_info={contract_info as TContractInfo}
            getCardLabels={getCardLabels}
            is_multiplier={is_multiplier}
            is_sell_requested={is_sell_requested}
            onClickSell={onClickSell}
        />
    );

    const contract_el = (
        <React.Fragment>
            {card_header}
            {card_body}
            {card_footer}
        </React.Fragment>
    );

    return (
        <div
            className={classNames('db-summary-card', {
                'db-summary-card--mobile': !isDesktop,
                'db-summary-card--inactive': is_contract_inactive && !is_contract_loading && !contract_info,
                'db-summary-card--completed': is_contract_completed,
                'db-summary-card--completed-mobile': is_contract_completed && !isDesktop,
                'db-summary-card--delayed-loading': is_bot_running,
            })}
            data-testid='dt_mock_summary_card'
        >
            {is_contract_loading && !is_bot_running && <ContractCardLoader speed={2} />}
            {is_bot_running && <ContractCardLoader speed={2} contract_stage={contract_stage} />}
            {!is_contract_loading && contract_info && !is_bot_running && (
                <ContractCard
                    contract_info={contract_info}
                    getCardLabels={getCardLabels}
                    is_multiplier={is_multiplier}
                    profit_loss={contract_info.profit!}
                    should_show_result_overlay={true}
                >
                    <div
                        className={classNames('dc-contract-card', {
                            'dc-contract-card--green': contract_info.profit! > 0,
                            'dc-contract-card--red': contract_info.profit! < 0,
                        })}
                    >
                        {contract_el}
                    </div>
                </ContractCard>
            )}
            {!is_contract_loading && !contract_info && !is_bot_running && (
                <Text as='p' align='center' lineHeight='s' size='xs'>
                    {localize('When you’re ready to trade, hit ')}
                    <strong className='summary-panel-inactive__strong'>{localize('Run')}</strong>
                    {localize('. You’ll be able to track your bot’s performance here.')}
                </Text>
            )}
        </div>
    );
});

export default SummaryCard;
