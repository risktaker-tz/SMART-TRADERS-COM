import { TBotCategory, TBotData, TBotFormData } from '@/types/bot';
import { adminLogin, requireAdminSessionToken, setAdminSession, TAdminLoginResult } from './adminSession';
import { supabase } from './client';

const withCategoryNames = async (bots: TBotData[]): Promise<TBotData[]> => {
    const categories = await fetchAllBotCategories();
    const categoryById = new Map(categories.map(category => [category.id, category.category_name]));

    return bots.map(bot => ({
        ...bot,
        category_name: bot.category_name || (bot.category_id ? categoryById.get(bot.category_id) : undefined),
    }));
};

const getSortTime = (bot: TBotData) =>
    new Date(bot.featured_at || bot.updated_at || bot.created_at).getTime();

const sortBotsForDisplay = (bots: TBotData[]) =>
    bots.slice().sort((first, second) => {
        if (Boolean(first.is_featured) !== Boolean(second.is_featured)) {
            return first.is_featured ? -1 : 1;
        }

        if (first.is_featured && second.is_featured) {
            const firstOrder = first.featured_order ?? Number.MAX_SAFE_INTEGER;
            const secondOrder = second.featured_order ?? Number.MAX_SAFE_INTEGER;

            if (firstOrder !== secondOrder) return firstOrder - secondOrder;
            return getSortTime(second) - getSortTime(first);
        }

        return new Date(second.created_at).getTime() - new Date(first.created_at).getTime();
    });

type TGeneratedFreeBot = Omit<TBotData, 'category_id' | 'category_name'> & {
    category_hint: string;
    category_fallback: string;
};

const GENERATED_FREE_BOTS: TGeneratedFreeBot[] = [
    {
        uuid: 'generated-odd-under7-even-over2-distribution',
        bot_id: '7107',
        bot_name: 'Odd Under 7 / Even Over 2 Distribution',
        bot_description:
            'Trades UNDER 7 when the last two digits are odd digits below 7 and the top-three digit distribution excludes 7, 8, and 9. Otherwise it waits for an OVER 2 setup where the last two digits are even digits above 2 and the top-three distribution excludes 0, 1, and 2. Run-start controls use 10% of balance by default, then 20% of balance after a loss until a win resets the stake.',
        bot_file_url: '/generated-bots/odd-under7-even-over2-distribution.xml?v=1780775000',
        created_at: '2026-06-06T00:00:00.000Z',
        updated_at: '2026-06-06T00:00:00.000Z',
        is_archived: false,
        is_featured: false,
        featured_order: null,
        featured_at: null,
        category_hint: 'DIGITS',
        category_fallback: 'DIGITS TRADING BOTS',
    },
    {
        uuid: 'generated-candle-master-pro-smart-trader',
        bot_id: '3150',
        bot_name: 'CANDLE MASTER PRO SMART TRADER BOT',
        bot_description:
            'A high-timeframe Candle Open family bot. It scans Rise/Fall compatible market groups, uses top-down market alignment by default, waits for a confirmed 15-minute execution breakout, then enters selected markets at the opening of the next candle with synchronized multi-market execution, independent position recovery, and profit-cycle control.',
        bot_file_url: '/generated-bots/candle-master-pro-smart-trader.xml?v=1781097000',
        created_at: '2026-06-10T00:00:00.000Z',
        updated_at: '2026-06-10T00:00:00.000Z',
        is_archived: false,
        is_featured: false,
        featured_order: null,
        featured_at: null,
        category_hint: 'UP',
        category_fallback: 'UP AND DOWN BOTS',
    },
];

const getGeneratedFreeBots = (categories: TBotCategory[]): TBotData[] => {
    return GENERATED_FREE_BOTS.map(({ category_fallback, category_hint, ...bot }) => {
        const category = categories.find(category =>
            category.category_name.trim().toUpperCase().includes(category_hint)
        );

        return {
            ...bot,
            category_id: category?.id || null,
            category_name: category?.category_name || category_fallback,
        };
    });
};

const mergeGeneratedFreeBots = (bots: TBotData[], categories: TBotCategory[]) => {
    const existingIds = new Set(bots.map(bot => bot.bot_id));
    const generatedBots = getGeneratedFreeBots(categories).filter(bot => !existingIds.has(bot.bot_id));

    return [...bots, ...generatedBots];
};

/**
 * Fetch all non-archived bots from the database (for public Free Bots page)
 */
export const fetchBots = async (): Promise<TBotData[]> => {
    try {
        const { data, error } = await supabase
            .from('bots_data')
            .select('*')
            .eq('is_archived', false)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error fetching bots:', error);
            throw error;
        }

        const categories = await fetchAllBotCategories();
        const categoryById = new Map(categories.map(category => [category.id, category.category_name]));
        const botsWithCategories = ((data || []) as TBotData[]).map(bot => ({
            ...bot,
            category_name: bot.category_name || (bot.category_id ? categoryById.get(bot.category_id) : undefined),
        }));

        return sortBotsForDisplay(mergeGeneratedFreeBots(botsWithCategories, categories));
    } catch (error) {
        console.error('Failed to fetch bots:', error);
        return sortBotsForDisplay(getGeneratedFreeBots([]));
    }
};

/**
 * Fetch all bots including archived ones (for admin management)
 */
export const fetchAllBots = async (): Promise<TBotData[]> => {
    try {
        const { data, error } = await supabase
            .from('bots_data')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error fetching all bots:', error);
            throw error;
        }

        const botsWithCategories = await withCategoryNames((data || []) as TBotData[]);
        return sortBotsForDisplay(botsWithCategories);
    } catch (error) {
        console.error('Failed to fetch all bots:', error);
        return [];
    }
};

/**
 * Fetch a single bot by bot_id
 */
export const fetchBotById = async (bot_id: string): Promise<TBotData | null> => {
    try {
        const { data, error } = await supabase
            .from('bots_data')
            .select('*')
            .eq('bot_id', bot_id)
            .eq('is_archived', false)
            .single();

        if (error) {
            console.error('Error fetching bot:', error);
            return null;
        }

        return data as TBotData;
    } catch (error) {
        console.error('Failed to fetch bot:', error);
        return null;
    }
};

/**
 * Create a new bot
 */
export const createBot = async (botData: TBotFormData): Promise<TBotData | null> => {
    try {
        const { data, error } = await supabase.rpc('admin_create_bot', {
            p_session_token: requireAdminSessionToken(),
            p_bot: botData,
        });

        if (error) {
            console.error('Error creating bot:', error);
            throw error;
        }

        return data as TBotData;
    } catch (error) {
        console.error('Failed to create bot:', error);
        throw error;
    }
};

/**
 * Update an existing bot
 */
export const updateBot = async (
    bot_id: string,
    updates: Partial<TBotFormData>
): Promise<TBotData | null> => {
    try {
        const { data, error } = await supabase.rpc('admin_update_bot', {
            p_session_token: requireAdminSessionToken(),
            p_bot_id: bot_id,
            p_updates: updates,
        });

        if (error) {
            console.error('Error updating bot:', error);
            throw error;
        }

        return data as TBotData;
    } catch (error) {
        console.error('Failed to update bot:', error);
        throw error;
    }
};

export const setBotFeatured = async (
    bot_id: string,
    is_featured: boolean,
    featured_order?: number | null
): Promise<TBotData | null> =>
    updateBot(bot_id, {
        is_featured,
        featured_order: featured_order ?? null,
    });

/**
 * Archive a bot (set is_archived to true)
 */
export const archiveBot = async (bot_id: string): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_archive_bot', {
            p_session_token: requireAdminSessionToken(),
            p_bot_id: bot_id,
            p_is_archived: true,
        });

        if (error) {
            console.error('Error archiving bot:', error);
            throw error;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to archive bot:', error);
        throw error;
    }
};

/**
 * Unarchive a bot (set is_archived to false)
 */
export const unarchiveBot = async (bot_id: string): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_archive_bot', {
            p_session_token: requireAdminSessionToken(),
            p_bot_id: bot_id,
            p_is_archived: false,
        });

        if (error) {
            console.error('Error unarchiving bot:', error);
            throw error;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to unarchive bot:', error);
        throw error;
    }
};

/**
 * Delete a bot completely (with cascading file deletion)
 * This permanently deletes the bot row and associated files from storage
 */
export const deleteBot = async (bot_id: string): Promise<boolean> => {
    try {
        // Use the database function for cascading deletion
        const { data, error } = await supabase.rpc('admin_delete_bot_cascade', {
            p_session_token: requireAdminSessionToken(),
            p_bot_id: bot_id,
        });

        if (error) {
            console.error('Error deleting bot:', error);
            throw error;
        }

        if (data === false) {
            throw new Error('Cascade delete function returned false');
        }

        return true;
    } catch (error) {
        console.error('Failed to delete bot:', error);
        throw error;
    }
};

export const fetchAllBotCategories = async (): Promise<TBotCategory[]> => {
    try {
        const { data, error } = await supabase
            .from('bot_categories')
            .select('*')
            .order('display_order', { ascending: true })
            .order('created_at', { ascending: true });

        if (error) {
            console.error('Error fetching bot categories:', error);
            return [];
        }

        return (data || []) as TBotCategory[];
    } catch (error) {
        console.error('Failed to fetch bot categories:', error);
        return [];
    }
};

export const fetchActiveBotCategories = async (): Promise<TBotCategory[]> => {
    const categories = await fetchAllBotCategories();
    return categories.filter(category => !category.is_archived);
};

export const createBotCategory = async (category_name: string): Promise<TBotCategory | null> => {
    try {
        const { data, error } = await supabase.rpc('admin_create_bot_category', {
            p_session_token: requireAdminSessionToken(),
            p_category_name: category_name,
        });

        if (error) throw error;
        return data as TBotCategory;
    } catch (error) {
        console.error('Failed to create bot category:', error);
        throw error;
    }
};

export const archiveBotCategory = async (category_id: string, is_archived: boolean): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_archive_bot_category', {
            p_session_token: requireAdminSessionToken(),
            p_category_id: category_id,
            p_is_archived: is_archived,
        });

        if (error) throw error;
        return data === true;
    } catch (error) {
        console.error('Failed to archive bot category:', error);
        throw error;
    }
};

export const deleteBotCategory = async (category_id: string): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_delete_bot_category', {
            p_session_token: requireAdminSessionToken(),
            p_category_id: category_id,
        });

        if (error) throw error;
        return data === true;
    } catch (error) {
        console.error('Failed to delete bot category:', error);
        throw error;
    }
};

/**
 * Check if admin login is active (for UI feedback)
 */
export const checkAdminLoginActive = async (username: string): Promise<{
    active: boolean;
    count: number;
} | null> => {
    try {
        const { data, error } = await supabase.rpc('check_admin_login_active', {
            p_username: username,
        });

        if (error) {
            console.error('Error checking admin login status:', error);
            return null;
        }

        return data as { active: boolean; count: number };
    } catch (error) {
        console.error('Failed to check admin login status:', error);
        return null;
    }
};

/**
 * Verify admin credentials with rate limiting
 * - First checks if login_active is true
 * - If false, rejects login (rate limit reached)
 * - If credentials are wrong, increments wrong_credentials_count
 * - If count reaches 3, sets login_active to false
 * - On successful login, resets wrong_credentials_count to 0
 */
export const verifyAdminCredentials = async (
    username: string,
    password: string
): Promise<{ success: boolean; rateLimited: boolean; remainingAttempts?: number }> => {
    try {
        try {
            const loginResult: TAdminLoginResult = await adminLogin(username, password);

            if (loginResult.success && loginResult.session_token && loginResult.expires_at) {
                setAdminSession(loginResult.username || username, loginResult.session_token, loginResult.expires_at);
                return { success: true, rateLimited: false };
            }

            if (loginResult.rateLimited) {
                return { success: false, rateLimited: true };
            }

            return {
                success: false,
                rateLimited: false,
                remainingAttempts: loginResult.remainingAttempts,
            };
        } catch {
            // Older Supabase projects may not have the hardening migration yet.
            // Fall back to the legacy verifier so the admin can still log in and apply it.
        }

        // Use RPC function which handles rate limiting
        const { data, error } = await supabase.rpc('verify_admin', {
            p_username: username,
            p_password: password,
        });

        if (error) {
            console.error('Error verifying admin credentials:', error);
            return { success: false, rateLimited: false };
        }

        // If login failed, check if it's due to rate limiting
        if (data === false) {
            const loginStatus = await checkAdminLoginActive(username);
            if (loginStatus && !loginStatus.active) {
                return { success: false, rateLimited: true };
            }
            // Calculate remaining attempts
            const remainingAttempts = loginStatus ? Math.max(0, 3 - loginStatus.count) : undefined;
            return { success: false, rateLimited: false, remainingAttempts };
        }

        setAdminSession(username);
        return { success: true, rateLimited: false };
    } catch (error) {
        console.error('Error verifying admin credentials:', error);
        return { success: false, rateLimited: false };
    }
};
