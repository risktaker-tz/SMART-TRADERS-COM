import { load } from '@/external/bot-skeleton/scratch/utils';
import { saveWorkspaceToRecent } from '@/external/bot-skeleton/utils/local-storage';
import { save_types } from '@/external/bot-skeleton/constants/save-type';
import { DBOT_TABS } from '@/constants/bot-contents';
import DBotStore from '@/external/bot-skeleton/scratch/dbot-store';

/**
 * Load a bot from a Supabase storage URL
 * This function fetches the bot XML file and loads it into the workspace
 */
export const loadBotFromUrl = async (
    bot_file_url: string,
    bot_name: string,
    handleTabChange?: (tab_index: number) => void
): Promise<void> => {
    try {
        // Fetch the bot XML file from Supabase storage
        const response = await fetch(bot_file_url);
        
        if (!response.ok) {
            throw new Error(`Failed to fetch bot file: ${response.statusText}`);
        }

        const block_string = await response.text();

        if (!block_string) {
            throw new Error('Bot file is empty');
        }

        // Get the workspace from Blockly
        const workspace = window.Blockly?.derivWorkspace;
        if (!workspace) {
            throw new Error('Blockly workspace not initialized');
        }

        // Use the existing load function from the bot skeleton
        await load({
            block_string,
            drop_event: null,
            file_name: bot_name,
            strategy_id: window.Blockly.utils.idGenerator.genUid(),
            from: save_types.LOCAL,
            workspace,
            showIncompatibleStrategyDialog: false,
            show_snackbar: true,
        });

        // Save to local storage for recent files
        const xmlValues = window.Blockly.xmlValues;
        if (xmlValues?.convertedDom) {
            await saveWorkspaceToRecent(xmlValues.convertedDom, save_types.LOCAL);
        }

        // Switch to Bot Builder tab
        if (handleTabChange) {
            handleTabChange(DBOT_TABS.BOT_BUILDER);
        } else {
            // Fallback: get dashboard store and change tab
            const rootStore = DBotStore?.instance;
            if (rootStore?.dashboard) {
                rootStore.dashboard.setActiveTab(DBOT_TABS.BOT_BUILDER);
            }
        }
    } catch (error) {
        console.error('Failed to load bot from URL:', error);
        throw error;
    }
};
