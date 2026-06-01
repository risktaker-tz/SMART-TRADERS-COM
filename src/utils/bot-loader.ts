import { load } from '@/external/bot-skeleton/scratch/utils';
import { saveWorkspaceToRecent } from '@/external/bot-skeleton/utils/local-storage';
import { save_types } from '@/external/bot-skeleton/constants/save-type';
import { DBOT_TABS } from '@/constants/bot-contents';
import DBotStore from '@/external/bot-skeleton/scratch/dbot-store';

const WORKSPACE_READY_TIMEOUT_MS = 7000;
const BOT_BUILDER_MOUNT_DELAY_MS = 150;

const wait = (delay_ms: number) => new Promise(resolve => setTimeout(resolve, delay_ms));

const getBlocklyWorkspace = () => window.Blockly?.derivWorkspace;

const switchToBotBuilder = (handleTabChange?: (tab_index: number) => void) => {
    if (handleTabChange) {
        handleTabChange(DBOT_TABS.BOT_BUILDER);
        return;
    }

    const rootStore = DBotStore?.instance;
    if (rootStore?.dashboard) {
        rootStore.dashboard.setActiveTab(DBOT_TABS.BOT_BUILDER);
    }
};

const isWorkspaceVisible = () => {
    const scratch_div = document.getElementById('scratch_div');
    if (!scratch_div) return false;

    const rect = scratch_div.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
};

const waitForWorkspace = async () => {
    const started_at = Date.now();

    while (Date.now() - started_at < WORKSPACE_READY_TIMEOUT_MS) {
        const workspace = getBlocklyWorkspace();
        if (workspace && isWorkspaceVisible()) return workspace;

        await wait(100);
    }

    const workspace = getBlocklyWorkspace();
    if (workspace) return workspace;

    throw new Error('Blockly workspace not initialized');
};

const refreshWorkspaceLayout = (workspace: ReturnType<typeof getBlocklyWorkspace>) => {
    if (!workspace) return;

    const resize = () => {
        try {
            window.dispatchEvent(new Event('resize'));
            window.Blockly?.svgResize?.(workspace);
            workspace.resizeContents?.();
            workspace.scrollbar?.resize?.();
        } catch (error) {
            console.warn('Failed to refresh Blockly workspace layout:', error);
        }
    };

    requestAnimationFrame(resize);
    [120, 350, 800].forEach(delay_ms => setTimeout(resize, delay_ms));
};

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
        switchToBotBuilder(handleTabChange);
        await wait(BOT_BUILDER_MOUNT_DELAY_MS);

        // Fetch the bot XML file from Supabase storage
        const response = await fetch(bot_file_url);
        
        if (!response.ok) {
            throw new Error(`Failed to fetch bot file: ${response.statusText}`);
        }

        const block_string = await response.text();

        if (!block_string) {
            throw new Error('Bot file is empty');
        }

        const workspace = await waitForWorkspace();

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

        refreshWorkspaceLayout(workspace);
    } catch (error) {
        console.error('Failed to load bot from URL:', error);
        throw error;
    }
};
