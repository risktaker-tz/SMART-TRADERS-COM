import { supabase } from './client';

export const uploadBotFile = async (
    file: File,
    bot_id: string
): Promise<string | null> => {
    try {
        const fileExt = file.name.split('.').pop();
        const fileName = `${bot_id}_${Date.now()}.${fileExt}`;
        // Use just fileName - bucket is specified in .from()
        const filePath = fileName;

        const { data, error } = await supabase.storage
            .from('bots')
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false,
                contentType: 'application/xml',
            });

        if (error) {
            console.error('Error uploading bot file:', error);
            throw error;
        }

        // Get public URL
        const {
            data: { publicUrl },
        } = supabase.storage.from('bots').getPublicUrl(filePath);

        return publicUrl;
    } catch (error) {
        console.error('Failed to upload bot file:', error);
        return null;
    }
};

/**
 * Delete a bot file from storage
 */
export const deleteBotFile = async (fileUrl: string): Promise<boolean> => {
    try {
        // Extract the file name from the URL
        // URL format: https://project.supabase.co/storage/v1/object/public/bots/filename.ext
        let fileName = '';
        
        // Try to extract from /bots/ in the URL
        const botsIndex = fileUrl.indexOf('/bots/');
        if (botsIndex !== -1) {
            const pathAfterBucket = fileUrl.substring(botsIndex + '/bots/'.length);
            // Remove any query parameters
            fileName = pathAfterBucket.split('?')[0].split('#')[0];
        } else {
            // Fallback: try to extract just the filename from the end of the URL
            const urlParts = fileUrl.split('/');
            fileName = urlParts[urlParts.length - 1].split('?')[0].split('#')[0];
        }

        if (!fileName) {
            console.error('Failed to extract file name from URL:', fileUrl);
            return false;
        }

        const { error } = await supabase.storage
            .from('bots')
            .remove([fileName]);

        if (error) {
            console.error('Error deleting bot file:', error);
            throw error;
        }

        return true;
    } catch (error) {
        console.error('Failed to delete bot file:', error);
        return false;
    }
};
