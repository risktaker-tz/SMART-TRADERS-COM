import { DEFAULT_APP_SETTINGS, getAppSetting, upsertAppSetting } from './appSettings';

export type TAdminGuide = {
    id: number;
    title: string;
    content: string;
    created_at: string;
    updated_at: string;
};

const ADMIN_GUIDES_KEY = 'admin_guides_json';
const ADMIN_GUIDES_DESCRIPTION = 'Public bot updates and guides shown in the Free Bots Admin Guides section.';

const parseGuides = (rawValue: string | null): TAdminGuide[] => {
    if (!rawValue) return [];

    try {
        const parsedGuides = JSON.parse(rawValue);
        if (!Array.isArray(parsedGuides)) return [];

        return parsedGuides
            .filter(guide => guide && typeof guide.title === 'string' && typeof guide.content === 'string')
            .map((guide, index) => ({
                id: Number.isFinite(Number(guide.id)) ? Number(guide.id) : index + 1,
                title: guide.title,
                content: guide.content,
                created_at: guide.created_at || new Date().toISOString(),
                updated_at: guide.updated_at || guide.created_at || new Date().toISOString(),
            }))
            .sort((first, second) => second.id - first.id);
    } catch {
        return [];
    }
};

export const fetchAdminGuides = async (): Promise<TAdminGuide[]> => {
    const guideValue = await getAppSetting(ADMIN_GUIDES_KEY);
    return parseGuides(guideValue || DEFAULT_APP_SETTINGS.admin_guides_json || '[]');
};

export const saveAdminGuides = async (guides: TAdminGuide[]): Promise<boolean> =>
    upsertAppSetting(ADMIN_GUIDES_KEY, JSON.stringify(guides), ADMIN_GUIDES_DESCRIPTION);

export const getNextAdminGuideId = (guides: TAdminGuide[]): number => {
    const highestId = guides.reduce((currentHighest, guide) => Math.max(currentHighest, guide.id), 0);
    return highestId + 1;
};
