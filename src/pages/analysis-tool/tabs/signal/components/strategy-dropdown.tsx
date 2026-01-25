import React from 'react';
import Autocomplete, { TItem } from '@/components/shared_ui/autocomplete';
import Text from '@/components/shared_ui/text';
import './strategy-dropdown.scss';

export type StrategyType = 'matches_differs' | 'even_odd' | 'over_under' | 'rise_fall';

const STRATEGY_OPTIONS: TItem[] = [
    { text: 'Matches & Differs', value: 'matches_differs' },
    { text: 'Even & Odd', value: 'even_odd' },
    { text: 'Over & Under', value: 'over_under' },
    { text: 'Rise & Fall', value: 'rise_fall' },
];

type StrategyDropdownProps = {
    value: StrategyType;
    onChange: (strategy: StrategyType) => void;
};

const StrategyDropdown: React.FC<StrategyDropdownProps> = ({ value, onChange }) => {
    const selectedOption = STRATEGY_OPTIONS.find(opt => opt.value === value) || STRATEGY_OPTIONS[0];
    const selectedLabel = typeof selectedOption === 'object' ? selectedOption.text : selectedOption;

    const handleSelection = (item: TItem) => {
        if (typeof item === 'object' && item.value) {
            onChange(item.value as StrategyType);
        }
    };

    return (
        <div className='strategy-dropdown'>
            <Text size='xxs' weight='bold' className='strategy-dropdown__label'>
                Select Strategy
            </Text>
            <Autocomplete
                autoComplete='off'
                className='strategy-dropdown__autocomplete'
                inputMode='none'
                readOnly
                value={selectedLabel}
                list_items={STRATEGY_OPTIONS}
                onItemSelection={handleSelection}
                data_testid='dt_strategy_dropdown'
                list_portal_id=''
                list_height='200px'
                dropdown_offset='0px'
                is_alignment_top={false}
                should_filter_by_char={false}
                has_updating_list={true}
                hide_list={false}
                show_list={false}
                is_list_visible={false}
                historyValue=''
                input_id='strategy-dropdown-input'
                not_found_text='No strategy found'
                onHideDropdownList={() => {}}
                onShowDropdownList={() => {}}
            />
        </div>
    );
};

export default StrategyDropdown;
