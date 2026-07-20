type TAdminTabIndex = {
    [key: string]: number;
};

export const ADMIN_TABS: TAdminTabIndex = Object.freeze({
    BOTS_MANAGEMENT: 0,
    STATICS: 1,
    SETTINGS: 2,
    COMPETITIONS: 3,
    STRATEGIES: 4,
});

export const ADMIN_TAB_IDS = ['id-admin-bots-management', 'id-admin-statics', 'id-admin-settings', 'id-admin-competitions', 'id-admin-strategies'];

export const ADMIN_TAB_NAMES = ['bots_management', 'statics', 'settings', 'competitions', 'strategies'] as const;
