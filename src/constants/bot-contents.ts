type TTabsTitle = {
    [key: string]: string | number;
};

type TDashboardTabIndex = {
    [key: string]: number;
};

export const tabs_title: TTabsTitle = Object.freeze({
    WORKSPACE: 'Workspace',
    CHART: 'Chart',
});

export const DBOT_TABS: TDashboardTabIndex = Object.freeze({
    DASHBOARD: 0,
    BOT_BUILDER: 1,
    CHART: 2,
    ANALYSIS_TOOL: 3,
    MORE: 4,
    TRADING_VIEW: 5,
    ANALYSIS: 6,
    FREE_BOTS: 7,
    COPY_TRADING: 8,
});

export const MAX_STRATEGIES = 10;

export const TAB_IDS = ['id-dbot-dashboard', 'id-bot-builder', 'id-charts', 'id-analysis-tool', 'id-more-dropdown', 'id-trading-view', 'id-analysis', 'id-free-bots', 'id-copy-trading'];

export const DEBOUNCE_INTERVAL_TIME = 500;
