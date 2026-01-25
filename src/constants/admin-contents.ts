type TAdminTabIndex = {
    [key: string]: number;
};

export const ADMIN_TABS: TAdminTabIndex = Object.freeze({
    BOTS_MANAGEMENT: 0,
    STATICS: 1,
});

export const ADMIN_TAB_IDS = ['id-admin-bots-management', 'id-admin-statics'];

export const ADMIN_TAB_NAMES = ['bots_management', 'statics'] as const;