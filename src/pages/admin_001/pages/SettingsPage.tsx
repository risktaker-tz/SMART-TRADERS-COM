import React, { useEffect, useState, useCallback } from 'react';
import Text from '@/components/shared_ui/text';
import Button from '@/components/shared_ui/button';
import Autocomplete from '@/components/shared_ui/autocomplete';
import { TItem } from '@/components/shared_ui/dropdown-list';
import { useTranslations } from '@deriv-com/translations';
import { 
    getAppSetting, 
    updateAppSetting, 
    clearAppSettingsCache 
} from '@/utils/supabase/appSettings';
import { 
    getAllCommunityLinks, 
    addCommunityLink, 
    updateCommunityLink, 
    deleteCommunityLink,
    PLATFORM_CONFIG,
    AVAILABLE_PLATFORMS,
    TCommunityLink,
    TPlatform 
} from '@/utils/supabase/communityLinks';
import { 
    updateAdminPassword, 
    updateAdminUsername, 
    getCurrentAdminUsername 
} from '@/utils/supabase/adminSettings';
import './settings-page.scss';

// Settings Card Component
const SettingsCard: React.FC<{ 
    title: string; 
    description?: string;
    children: React.ReactNode;
}> = ({ title, description, children }) => (
    <div className='settings-card'>
        <div className='settings-card__header'>
            <Text as='h3' size='s' weight='bold' className='settings-card__title'>
                {title}
            </Text>
            {description && (
                <Text as='p' size='xs' className='settings-card__description'>
                    {description}
                </Text>
            )}
        </div>
        <div className='settings-card__content'>
            {children}
        </div>
    </div>
);

// Save Status Indicator
const SaveStatus: React.FC<{ status: 'idle' | 'saving' | 'saved' | 'error'; message?: string }> = ({ 
    status, 
    message 
}) => {
    if (status === 'idle') return null;
    
    const statusClass = `settings-save-status settings-save-status--${status}`;
    const statusText = {
        saving: 'Saving...',
        saved: 'Saved',
        error: message || 'Error saving',
    };

    return (
        <span className={statusClass}>
            {statusText[status]}
        </span>
    );
};

// App Settings Section (App ID & Affiliate Link)
const AppSettingsSection: React.FC = () => {
    const { localize } = useTranslations();
    const [appId, setAppId] = useState('');
    const [affiliateLink, setAffiliateLink] = useState('');
    const [appIdStatus, setAppIdStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const [affiliateLinkStatus, setAffiliateLinkStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const loadSettings = async () => {
            try {
                const [appIdValue, affiliateLinkValue] = await Promise.all([
                    getAppSetting('app_id'),
                    getAppSetting('affiliate_link'),
                ]);
                setAppId(appIdValue || '');
                setAffiliateLink(affiliateLinkValue || '');
            } catch (error) {
                console.error('Error loading settings:', error);
            } finally {
                setLoading(false);
            }
        };
        loadSettings();
    }, []);

    const handleAppIdBlur = async () => {
        if (!appId.trim()) return;
        
        setAppIdStatus('saving');
        try {
            const success = await updateAppSetting('app_id', appId.trim());
            if (success) {
                // Only update database - localStorage is updated by main.tsx on page refresh
                clearAppSettingsCache();
                setAppIdStatus('saved');
                setTimeout(() => setAppIdStatus('idle'), 2000);
            } else {
                setAppIdStatus('error');
            }
        } catch {
            setAppIdStatus('error');
        }
    };

    const handleAffiliateLinkBlur = async () => {
        if (!affiliateLink.trim()) return;
        
        setAffiliateLinkStatus('saving');
        try {
            const success = await updateAppSetting('affiliate_link', affiliateLink.trim());
            if (success) {
                clearAppSettingsCache();
                setAffiliateLinkStatus('saved');
                setTimeout(() => setAffiliateLinkStatus('idle'), 2000);
            } else {
                setAffiliateLinkStatus('error');
            }
        } catch {
            setAffiliateLinkStatus('error');
        }
    };

    if (loading) {
        return <div className='settings-loading'>Loading settings...</div>;
    }

    return (
        <>
            <SettingsCard 
                title={localize('App ID')} 
                description={localize('The Deriv OAuth App ID used for authentication and API connections.')}
            >
                <div className='settings-field'>
                    <div className='settings-field__input-wrapper'>
                        <input
                            type='text'
                            className='settings-field__input'
                            value={appId}
                            onChange={(e) => setAppId(e.target.value)}
                            onBlur={handleAppIdBlur}
                            placeholder={localize('Enter App ID')}
                        />
                        <SaveStatus status={appIdStatus} />
                    </div>
                </div>
            </SettingsCard>

            <SettingsCard 
                title={localize('Affiliate Link')} 
                description={localize('The redirect URL for signup buttons throughout the application.')}
            >
                <div className='settings-field'>
                    <div className='settings-field__input-wrapper'>
                        <input
                            type='url'
                            className='settings-field__input'
                            value={affiliateLink}
                            onChange={(e) => setAffiliateLink(e.target.value)}
                            onBlur={handleAffiliateLinkBlur}
                            placeholder={localize('Enter affiliate link URL')}
                        />
                        <SaveStatus status={affiliateLinkStatus} />
                    </div>
                </div>
            </SettingsCard>
        </>
    );
};

// Community Link Item
const CommunityLinkItem: React.FC<{
    link: TCommunityLink;
    onUpdate: (id: string, url: string) => Promise<void>;
    onDelete: (id: string) => Promise<void>;
}> = ({ link, onUpdate, onDelete }) => {
    const [url, setUrl] = useState(link.url);
    const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const [deleting, setDeleting] = useState(false);

    const platformConfig = PLATFORM_CONFIG[link.platform];

    const handleBlur = async () => {
        if (url === link.url) return;
        
        setStatus('saving');
        try {
            await onUpdate(link.id, url);
            setStatus('saved');
            setTimeout(() => setStatus('idle'), 2000);
        } catch {
            setStatus('error');
        }
    };

    const handleDelete = async () => {
        if (deleting) return;
        setDeleting(true);
        try {
            await onDelete(link.id);
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div className='community-link-item'>
            <div className='community-link-item__platform'>
                <i className={platformConfig.icon}></i>
                <span>{platformConfig.label}</span>
            </div>
            <div className='community-link-item__input-wrapper'>
                <input
                    type='text'
                    className='community-link-item__input'
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onBlur={handleBlur}
                    placeholder={`Enter ${platformConfig.label} link`}
                />
                <SaveStatus status={status} />
            </div>
            <button 
                className='community-link-item__delete'
                onClick={handleDelete}
                disabled={deleting}
                title='Delete link'
            >
                <i className='fas fa-trash'></i>
            </button>
        </div>
    );
};

// Community Links Section
const CommunityLinksSection: React.FC = () => {
    const { localize } = useTranslations();
    const [links, setLinks] = useState<TCommunityLink[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedPlatform, setSelectedPlatform] = useState<TPlatform | ''>('');
    const [newLinkUrl, setNewLinkUrl] = useState('');
    const [adding, setAdding] = useState(false);

    const platformOptions: TItem[] = AVAILABLE_PLATFORMS.map(platform => ({
        text: PLATFORM_CONFIG[platform].label,
        value: platform,
    }));

    const loadLinks = useCallback(async () => {
        try {
            const data = await getAllCommunityLinks();
            setLinks(data);
        } catch (error) {
            console.error('Error loading community links:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadLinks();
    }, [loadLinks]);

    const handlePlatformSelect = (item: TItem) => {
        setSelectedPlatform(item.value as TPlatform);
    };

    const handleAddLink = async () => {
        if (!selectedPlatform || !newLinkUrl.trim() || adding) return;

        setAdding(true);
        try {
            const newLink = await addCommunityLink({
                platform: selectedPlatform,
                url: newLinkUrl.trim(),
                display_order: links.length,
            });
            if (newLink) {
                setLinks([...links, newLink]);
                setSelectedPlatform('');
                setNewLinkUrl('');
            }
        } catch (error) {
            console.error('Error adding link:', error);
        } finally {
            setAdding(false);
        }
    };

    const handleUpdateLink = async (id: string, url: string) => {
        const success = await updateCommunityLink(id, { url });
        if (success) {
            setLinks(links.map(link => 
                link.id === id ? { ...link, url } : link
            ));
        }
    };

    const handleDeleteLink = async (id: string) => {
        const success = await deleteCommunityLink(id);
        if (success) {
            setLinks(links.filter(link => link.id !== id));
        }
    };

    if (loading) {
        return <div className='settings-loading'>Loading community links...</div>;
    }

    const selectedPlatformText = selectedPlatform 
        ? PLATFORM_CONFIG[selectedPlatform].label 
        : '';

    return (
        <SettingsCard 
            title={localize('Community Links')} 
            description={localize('Social media and contact links displayed in the community modal.')}
        >
            <div className='community-links'>
                {/* Existing links */}
                {links.length > 0 ? (
                    <div className='community-links__list'>
                        {links.map(link => (
                            <CommunityLinkItem
                                key={link.id}
                                link={link}
                                onUpdate={handleUpdateLink}
                                onDelete={handleDeleteLink}
                            />
                        ))}
                    </div>
                ) : (
                    <Text as='p' size='xs' className='community-links__empty'>
                        {localize('No community links added yet.')}
                    </Text>
                )}

                {/* Add new link */}
                <div className='community-links__add'>
                    <Text as='p' size='xs' weight='bold' className='community-links__add-title'>
                        {localize('Add New Link')}
                    </Text>
                    <div className='community-links__add-form'>
                        <div className='community-links__platform-select'>
                            <Autocomplete
                                autoComplete='off'
                                className='community-links__dropdown'
                                inputMode='none'
                                readOnly
                                value={selectedPlatformText}
                                list_items={platformOptions}
                                onItemSelection={handlePlatformSelect}
                                data_testid='dt_platform_selector'
                                historyValue=''
                                input_id='platform-selector-input'
                                dropdown_offset='0px'
                                list_height='200px'
                                list_portal_id=''
                                not_found_text='No platforms available'
                                onHideDropdownList={() => {}}
                                should_filter_by_char={false}
                                is_alignment_top={false}
                                placeholder={localize('Select Platform')}
                            />
                        </div>
                        <input
                            type='text'
                            className='community-links__url-input'
                            value={newLinkUrl}
                            onChange={(e) => setNewLinkUrl(e.target.value)}
                            placeholder={localize('Enter URL')}
                            disabled={!selectedPlatform}
                        />
                        <Button
                            onClick={handleAddLink}
                            text={localize('Add')}
                            primary
                            small
                            disabled={!selectedPlatform || !newLinkUrl.trim() || adding}
                        />
                    </div>
                </div>
            </div>
        </SettingsCard>
    );
};

// Admin Credentials Section
const AdminCredentialsSection: React.FC = () => {
    const { localize } = useTranslations();
    const currentUsername = getCurrentAdminUsername() || sessionStorage.getItem('admin_username') || '';

    // Password change state
    const [oldPassword, setOldPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [passwordSuccess, setPasswordSuccess] = useState('');
    const [changingPassword, setChangingPassword] = useState(false);

    // Username change state
    const [newUsername, setNewUsername] = useState('');
    const [usernamePassword, setUsernamePassword] = useState('');
    const [usernameError, setUsernameError] = useState('');
    const [usernameSuccess, setUsernameSuccess] = useState('');
    const [changingUsername, setChangingUsername] = useState(false);

    const handlePasswordChange = async () => {
        setPasswordError('');
        setPasswordSuccess('');

        if (!oldPassword || !newPassword || !confirmPassword) {
            setPasswordError(localize('All fields are required'));
            return;
        }

        if (newPassword !== confirmPassword) {
            setPasswordError(localize('New passwords do not match'));
            return;
        }

        if (newPassword.length < 4) {
            setPasswordError(localize('Password must be at least 4 characters'));
            return;
        }

        setChangingPassword(true);
        try {
            const result = await updateAdminPassword(currentUsername, oldPassword, newPassword);
            if (result.success) {
                setPasswordSuccess(localize('Password updated successfully'));
                setOldPassword('');
                setNewPassword('');
                setConfirmPassword('');
                setTimeout(() => setPasswordSuccess(''), 3000);
            } else {
                setPasswordError(result.error || localize('Failed to update password'));
            }
        } catch {
            setPasswordError(localize('An error occurred'));
        } finally {
            setChangingPassword(false);
        }
    };

    const handleUsernameChange = async () => {
        setUsernameError('');
        setUsernameSuccess('');

        if (!newUsername || !usernamePassword) {
            setUsernameError(localize('All fields are required'));
            return;
        }

        if (newUsername === currentUsername) {
            setUsernameError(localize('New username must be different'));
            return;
        }

        setChangingUsername(true);
        try {
            const result = await updateAdminUsername(currentUsername, newUsername, usernamePassword);
            if (result.success) {
                setUsernameSuccess(localize('Username updated successfully. Please log in again.'));
                // Update session storage with new username
                sessionStorage.setItem('admin_username', newUsername);
                sessionStorage.setItem('adminUser', newUsername);
                setNewUsername('');
                setUsernamePassword('');
                setTimeout(() => setUsernameSuccess(''), 3000);
            } else {
                setUsernameError(result.error || localize('Failed to update username'));
            }
        } catch {
            setUsernameError(localize('An error occurred'));
        } finally {
            setChangingUsername(false);
        }
    };

    return (
        <SettingsCard 
            title={localize('Admin Credentials')} 
            description={localize('Update your admin username and password.')}
        >
            <div className='admin-credentials'>
                {/* Current username display */}
                <div className='admin-credentials__current'>
                    <Text as='span' size='xs' className='admin-credentials__label'>
                        {localize('Current Username:')}
                    </Text>
                    <Text as='span' size='xs' weight='bold'>
                        {currentUsername}
                    </Text>
                </div>

                {/* Change Password */}
                <div className='admin-credentials__section'>
                    <Text as='h4' size='xs' weight='bold' className='admin-credentials__section-title'>
                        {localize('Change Password')}
                    </Text>
                    <div className='admin-credentials__form'>
                        <input
                            type='password'
                            className='admin-credentials__input'
                            value={oldPassword}
                            onChange={(e) => setOldPassword(e.target.value)}
                            placeholder={localize('Current Password')}
                        />
                        <input
                            type='password'
                            className='admin-credentials__input'
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder={localize('New Password')}
                        />
                        <input
                            type='password'
                            className='admin-credentials__input'
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder={localize('Confirm New Password')}
                        />
                        {passwordError && (
                            <Text as='p' size='xs' className='admin-credentials__error'>
                                {passwordError}
                            </Text>
                        )}
                        {passwordSuccess && (
                            <Text as='p' size='xs' className='admin-credentials__success'>
                                {passwordSuccess}
                            </Text>
                        )}
                        <Button
                            onClick={handlePasswordChange}
                            text={changingPassword ? localize('Updating...') : localize('Update Password')}
                            primary
                            small
                            disabled={changingPassword}
                        />
                    </div>
                </div>

                {/* Change Username */}
                <div className='admin-credentials__section'>
                    <Text as='h4' size='xs' weight='bold' className='admin-credentials__section-title'>
                        {localize('Change Username')}
                    </Text>
                    <div className='admin-credentials__form'>
                        <input
                            type='text'
                            className='admin-credentials__input'
                            value={newUsername}
                            onChange={(e) => setNewUsername(e.target.value)}
                            placeholder={localize('New Username')}
                        />
                        <input
                            type='password'
                            className='admin-credentials__input'
                            value={usernamePassword}
                            onChange={(e) => setUsernamePassword(e.target.value)}
                            placeholder={localize('Current Password')}
                        />
                        {usernameError && (
                            <Text as='p' size='xs' className='admin-credentials__error'>
                                {usernameError}
                            </Text>
                        )}
                        {usernameSuccess && (
                            <Text as='p' size='xs' className='admin-credentials__success'>
                                {usernameSuccess}
                            </Text>
                        )}
                        <Button
                            onClick={handleUsernameChange}
                            text={changingUsername ? localize('Updating...') : localize('Update Username')}
                            primary
                            small
                            disabled={changingUsername}
                        />
                    </div>
                </div>
            </div>
        </SettingsCard>
    );
};

// Main Settings Page
const SettingsPage: React.FC = () => {
    const { localize } = useTranslations();

    return (
        <div className='settings-page'>
            <Text as='h2' size='m' weight='bold' className='settings-page__title'>
                {localize('Settings')}
            </Text>
            <Text as='p' size='xs' className='settings-page__subtitle'>
                {localize('Manage application configuration and admin credentials.')}
            </Text>

            <div className='settings-page__sections'>
                <AppSettingsSection />
                <CommunityLinksSection />
                <AdminCredentialsSection />
            </div>
        </div>
    );
};

export default SettingsPage;
