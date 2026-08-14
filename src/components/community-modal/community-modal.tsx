import React, { useEffect, useState } from 'react';
import {
    getCommunityLinkLabel,
    getCommunityLinks,
    getDefaultCommunityLinkType,
    LINK_TYPE_CONFIG,
    PLATFORM_CONFIG,
    TCommunityLink,
} from '@/utils/supabase/communityLinks';
import { useTranslations } from '@deriv-com/translations';
import Modal from '../shared_ui/modal';
import Text from '../shared_ui/text';
import './community-modal.scss';

type TCommunityModalProps = {
    is_open: boolean;
    onClose: () => void;
};

// Handle link click based on platform type
const handleLinkClick = (link: TCommunityLink) => {
    let url = link.url.trim();

    // Handle special URL formats
    if (link.platform === 'email' && !url.startsWith('mailto:')) {
        url = `mailto:${url}`;
    } else if (link.platform === 'phone' && !url.startsWith('tel:')) {
        url = `tel:${url}`;
    }

    if (link.platform !== 'email' && link.platform !== 'phone') {
        if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
        try {
            const parsed = new URL(url);
            if (!['http:', 'https:'].includes(parsed.protocol)) return;
        } catch {
            return;
        }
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
                    links.map(link => {
                        const platformConfig = PLATFORM_CONFIG[link.platform];
                        return (
                            <button
                                type='button'
                                key={link.id}
                                className='community-modal__item'
                                onClick={() => handleLinkClick(link)}
                            >
                                <div
                                    className={`community-modal__icon-wrapper community-modal__icon-wrapper--${link.platform}`}
                                >
                                    {link.icon_url ? (
                                        <img className='community-modal__custom-icon' src={link.icon_url} alt='' />
                                    ) : (
                                        <i className={`${platformConfig.icon} community-modal__icon`}></i>
                                    )}
                                    <span className='community-modal__type-icon' aria-hidden='true'>
                                        <i
                                            className={
                                                LINK_TYPE_CONFIG[
                                                    link.link_type || getDefaultCommunityLinkType(link.platform)
                                                ].icon
                                            }
                                        ></i>
                                    </span>
                                </div>
                                <span className='community-modal__copy'>
                                    <Text className='community-modal__text' size='s' weight='bold'>
                                        {getCommunityLinkLabel(link)}
                                    </Text>
                                    <Text className='community-modal__meta' size='xxs'>
                                        {platformConfig.label} -{' '}
                                        {
                                            LINK_TYPE_CONFIG[
                                                link.link_type || getDefaultCommunityLinkType(link.platform)
                                            ].label
                                        }
                                    </Text>
                                </span>
                                <i
                                    className='fas fa-arrow-up-right-from-square community-modal__open-icon'
                                    aria-hidden='true'
                                ></i>
                            </button>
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
