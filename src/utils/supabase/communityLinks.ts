import { supabase } from './client';
import { requireAdminSessionToken } from './adminSession';

export type TPlatform = 
    | 'whatsapp' 
    | 'telegram' 
    | 'tiktok' 
    | 'facebook' 
    | 'youtube' 
    | 'twitter' 
    | 'instagram' 
    | 'website' 
    | 'email' 
    | 'phone';

export type TCommunityLink = {
    id: string;
    platform: TPlatform;
    url: string;
    display_order: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
};

export type TCommunityLinkInput = {
    platform: TPlatform;
    url: string;
    display_order?: number;
    is_active?: boolean;
};

// Platform configuration with Font Awesome icons and display names
// Using Font Awesome 6.5.1 which includes fa-x-twitter
export const PLATFORM_CONFIG: Record<TPlatform, { icon: string; label: string }> = {
    whatsapp: { icon: 'fab fa-whatsapp', label: 'WhatsApp' },
    telegram: { icon: 'fab fa-telegram', label: 'Telegram' },
    tiktok: { icon: 'fab fa-tiktok', label: 'TikTok' },
    facebook: { icon: 'fab fa-facebook', label: 'Facebook' },
    youtube: { icon: 'fab fa-youtube', label: 'YouTube' },
    twitter: { icon: 'fab fa-x-twitter', label: 'X (Twitter)' },
    instagram: { icon: 'fab fa-instagram', label: 'Instagram' },
    website: { icon: 'fas fa-globe', label: 'Website' },
    email: { icon: 'fas fa-envelope', label: 'Email' },
    phone: { icon: 'fas fa-phone', label: 'Phone' },
};

// List of all available platforms for dropdown
export const AVAILABLE_PLATFORMS: TPlatform[] = [
    'whatsapp',
    'telegram',
    'tiktok',
    'facebook',
    'youtube',
    'twitter',
    'instagram',
    'website',
    'email',
    'phone',
];

/**
 * Fetch all active community links ordered by display_order
 */
export const getCommunityLinks = async (): Promise<TCommunityLink[]> => {
    try {
        const { data, error } = await supabase
            .from('community_links')
            .select('*')
            .eq('is_active', true)
            .order('display_order', { ascending: true });

        if (error) {
            console.error('Error fetching community links:', error);
            return [];
        }

        return data || [];
    } catch (error) {
        console.error('Failed to fetch community links:', error);
        return [];
    }
};

/**
 * Fetch all community links (including inactive) for admin management
 */
export const getAllCommunityLinks = async (): Promise<TCommunityLink[]> => {
    try {
        const { data, error } = await supabase
            .from('community_links')
            .select('*')
            .order('display_order', { ascending: true });

        if (error) {
            console.error('Error fetching all community links:', error);
            return [];
        }

        return data || [];
    } catch (error) {
        console.error('Failed to fetch all community links:', error);
        return [];
    }
};

/**
 * Add a new community link
 */
export const addCommunityLink = async (
    linkData: TCommunityLinkInput
): Promise<TCommunityLink | null> => {
    try {
        const { data, error } = await supabase.rpc('admin_add_community_link', {
            p_session_token: requireAdminSessionToken(),
            p_link: {
                platform: linkData.platform,
                url: linkData.url,
                display_order: linkData.display_order ?? 0,
                is_active: linkData.is_active ?? true,
            },
        });

        if (error) {
            console.error('Error adding community link:', error);
            return null;
        }

        return data;
    } catch (error) {
        console.error('Failed to add community link:', error);
        return null;
    }
};

/**
 * Update an existing community link
 */
export const updateCommunityLink = async (
    id: string,
    updates: Partial<TCommunityLinkInput>
): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_update_community_link', {
            p_session_token: requireAdminSessionToken(),
            p_id: id,
            p_updates: updates,
        });

        if (error) {
            console.error('Error updating community link:', error);
            return false;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to update community link:', error);
        return false;
    }
};

/**
 * Delete a community link
 */
export const deleteCommunityLink = async (id: string): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_delete_community_link', {
            p_session_token: requireAdminSessionToken(),
            p_id: id,
        });

        if (error) {
            console.error('Error deleting community link:', error);
            return false;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to delete community link:', error);
        return false;
    }
};

/**
 * Toggle a community link's active status
 */
export const toggleCommunityLinkActive = async (
    id: string, 
    isActive: boolean
): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_update_community_link', {
            p_session_token: requireAdminSessionToken(),
            p_id: id,
            p_updates: { is_active: isActive },
        });

        if (error) {
            console.error('Error toggling community link:', error);
            return false;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to toggle community link:', error);
        return false;
    }
};

/**
 * Reorder community links
 */
export const reorderCommunityLinks = async (
    orderedIds: string[]
): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_reorder_community_links', {
            p_session_token: requireAdminSessionToken(),
            p_ordered_ids: orderedIds,
        });

        if (error) {
            console.error('Error reordering community links');
            return false;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to reorder community links:', error);
        return false;
    }
};
