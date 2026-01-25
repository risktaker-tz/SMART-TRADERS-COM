import { localize } from '@deriv-com/translations';

export default {
    text: () => [
        localize(
            'When enabled, the bot will automatically cycle through all available symbols in the selected submarket.'
        ),
        localize(
            'After each trade restart (trade_again), the bot switches to the next symbol in the list. When all symbols have been traded, it cycles back to the first symbol.'
        ),
        localize(
            'This is useful for diversifying trades across multiple instruments without manually configuring each symbol switch.'
        ),
    ],
};
