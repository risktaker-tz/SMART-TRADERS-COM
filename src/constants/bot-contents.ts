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
    SMART_TRADER_PRO: 2,
    CHART: 3,
    ANALYSIS_TOOL: 4,
    MORE: 5,
    TRADING_VIEW: 6,
    ANALYSIS: 7,
    FREE_BOTS: 8,
    COPY_TRADING: 9,
});

export const MAX_STRATEGIES = 10;

export const TAB_IDS = [
    'id-dbot-dashboard',
    'id-bot-builder',
    'id-smart-trader-pro',
    'id-charts',
    'id-analysis-tool',
    'id-more-dropdown',
    'id-trading-view',
    'id-analysis',
    'id-free-bots',
    'id-copy-trading',
];

export const DEBOUNCE_INTERVAL_TIME = 500;
