import React, { useEffect, useState } from 'react';
import { useTranslations } from '@deriv-com/translations';
import Modal from '../shared_ui/modal';
import Text from '../shared_ui/text';
import { 
    getCommunityLinks, 
    PLATFORM_CONFIG, 
    TCommunityLink 
} from '@/utils/supabase/communityLinks';
import './community-modal.scss';

type TCommunityModalProps = {
    is_open: boolean;
    onClose: () => void;
};

// Get display text for each platform
const getPlatformText = (platform: string, localize: (text: string) => string): string => {
    const textMap: Record<string, string> = {
        whatsapp: localize('Join our WhatsApp group'),
        telegram: localize('Join our Telegram channel'),
        tiktok: localize('Follow us on TikTok'),
        facebook: localize('Follow us on Facebook'),
        youtube: localize('Subscribe to our YouTube'),
        twitter: localize('Follow us on X (Twitter)'),
        instagram: localize('Follow us on Instagram'),
        website: localize('Visit our website'),
        email: localize('Contact us via Email'),
        phone: localize('Call us'),
    };
    return textMap[platform] || localize('Visit link');
};

// Handle link click based on platform type
const handleLinkClick = (link: TCommunityLink) => {
    let url = link.url;
    
    // Handle special URL formats
    if (link.platform === 'email' && !url.startsWith('mailto:')) {
        url = `mailto:${url}`;
    } else if (link.platform === 'phone' && !url.startsWith('tel:')) {
        url = `tel:${url}`;
    }
    
    window.open(url, '_blank', 'noopener,noreferrer');
};

const CommunityModal = ({ is_open, onClose }: TCommunityModalProps) => {
    const { localize } = useTranslations();
    const [links, setLinks] = useState<TCommunityLink[]>([]);
    const [loading, setLoading] = useState(true);

    // Fetch community links when modal opens
    useEffect(() => {
        if (is_open) {
            const fetchLinks = async () => {
                setLoading(true);
                try {
                    const data = await getCommunityLinks();
                    setLinks(data);
                } catch (error) {
                    console.error('Failed to fetch community links:', error);
                } finally {
                    setLoading(false);
                }
            };
            fetchLinks();
        }
    }, [is_open]);

    return (
        <Modal
            className='community-modal'
            is_open={is_open}
            toggleModal={onClose}
            title={localize('Community')}
            has_close_icon
        >
            <div className='community-modal__content'>
                {loading ? (
                    <div className='community-modal__loading'>
                        <Text size='xs'>{localize('Loading...')}</Text>
                    </div>
                ) : links.length > 0 ? (
                    links.map((link) => {
                        const platformConfig = PLATFORM_CONFIG[link.platform];
                        return (
                            <div 
                                key={link.id} 
                                className='community-modal__item' 
                                onClick={() => handleLinkClick(link)}
                            >
                                <div className={`community-modal__icon-wrapper community-modal__icon-wrapper--${link.platform}`}>
                                    <i className={`${platformConfig.icon} community-modal__icon`}></i>
                                </div>
                                <Text
                                    className='community-modal__text'
                                    size='s'
                                    weight='normal'
                                >
                                    {getPlatformText(link.platform, localize)}
                                </Text>
                            </div>
                        );
                    })
                ) : (
                    <div className='community-modal__empty'>
                        <Text size='xs'>{localize('No community links available')}</Text>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default CommunityModal;