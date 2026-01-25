export type TBotData = {
    uuid: string;
    bot_id: string;
    bot_name: string;
    bot_file_url?: string;
    created_at: string;
    updated_at: string;
    is_archived: boolean;
};

export type TBotFormData = {
    bot_id: string;
    bot_name: string;
    bot_file_url?: string;
};

export type TBotCardProps = {
    bot: TBotData;
    onLoadBot: (bot: TBotData) => void;
    isLoading: boolean;
};
