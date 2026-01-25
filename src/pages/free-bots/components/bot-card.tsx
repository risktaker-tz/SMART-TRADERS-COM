import React from 'react';
import { observer } from 'mobx-react-lite';
import { localize } from '@deriv-com/translations';
import { TBotCardProps } from '@/types/bot';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import '../free-bots.scss';

const BotCard = observer(({ bot, onLoadBot, isLoading }: TBotCardProps) => {
    const handleLoadClick = () => {
        onLoadBot(bot);
    };

    return (
        <div className='free-bots__card'>
            <Text as='h3' size='s' weight='bold' className='free-bots__card-title'>
                {bot.bot_name}
            </Text>
            <Button
                text={localize('Load Bot')}
                onClick={handleLoadClick}
                green
                rounded
                has_effect
                medium
                className='free-bots__card-button'
                is_loading={isLoading}
                disabled={isLoading}
            />
        </div>
    );
});

export default BotCard;
