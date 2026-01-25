import React from 'react';
import { useTranslations } from '@deriv-com/translations';
import Modal from '../shared_ui/modal';
import Text from '../shared_ui/text';
import './community-modal.scss';

type TCommunityModalProps = {
    is_open: boolean;
    onClose: () => void;
};

const CommunityModal = ({ is_open, onClose }: TCommunityModalProps) => {
    const { localize } = useTranslations();

    const handleWhatsAppClick = () => {
        window.open('https://chat.whatsapp.com/FozMrNlKDNe5MoSqMYmyhn?mode=hqrc', '_blank', 'noopener,noreferrer');
    };

    return (
        <Modal
            className='community-modal'
            is_open={is_open}
            toggleModal={onClose}
            title={localize('Community')}
            has_close_icon
        >
            <div className='community-modal__content'>
                <div className='community-modal__item' onClick={handleWhatsAppClick}>
                    <div className='community-modal__icon-wrapper'>
                        <i className='fab fa-whatsapp community-modal__whatsapp-icon'></i>
                    </div>
                    <Text
                        className='community-modal__text'
                        size='s'
                        weight='normal'
                    >
                        {localize('Join our WhatsApp group')}
                    </Text>
                </div>
            </div>
        </Modal>
    );
};

export default CommunityModal;