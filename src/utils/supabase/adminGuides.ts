import { DEFAULT_APP_SETTINGS, getAppSetting, upsertAppSetting } from './appSettings';

export type TAdminGuide = {
    id: number;
    title: string;
    content: string;
    created_at: string;
    updated_at: string;
    post_type: 'guide' | 'notification' | 'strategy';
    priority: 'normal' | 'important' | 'urgent';
    expires_at: string | null;
    is_published: boolean;
};

const ADMIN_GUIDES_KEY = 'admin_guides_json';
const ADMIN_GUIDES_DESCRIPTION = 'Public guide and notification posts shown in SMART TRADERS.';

export const isAdminPostExpired = (post: TAdminGuide): boolean => {
    if (!post.expires_at) return false;
    const expiryTime = new Date(post.expires_at).getTime();
    return Number.isFinite(expiryTime) && expiryTime <= Date.now();
};

export const getPublishedGuides = (posts: TAdminGuide[]): TAdminGuide[] =>
    posts
        .filter(post => post.is_published !== false && post.post_type === 'guide' && !isAdminPostExpired(post))
        .sort((first, second) => first.id - second.id);

export const getActiveNotifications = (posts: TAdminGuide[]): TAdminGuide[] =>
    posts
        .filter(post => post.is_published !== false && post.post_type === 'notification' && !isAdminPostExpired(post))
        .sort((first, second) => second.id - first.id);

export const getPublishedStrategyRecommendations = (posts: TAdminGuide[]): TAdminGuide[] =>
    posts
        .filter(post => post.is_published !== false && post.post_type === 'strategy' && !isAdminPostExpired(post))
        .sort((first, second) => second.id - first.id);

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
                post_type: guide.post_type === 'notification'
                    ? 'notification'
                    : guide.post_type === 'strategy' ? 'strategy' : 'guide',
                priority:
                    guide.priority === 'urgent' || guide.priority === 'important' || guide.priority === 'normal'
                        ? guide.priority
                        : 'normal',
                expires_at: typeof guide.expires_at === 'string' && guide.expires_at ? guide.expires_at : null,
                is_published: guide.is_published !== false,
            }))
            .sort((first, second) => first.id - second.id);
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
