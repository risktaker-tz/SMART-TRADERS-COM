import React, { useState, useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { localize } from '@deriv-com/translations';
import { createBot, updateBot } from '@/utils/supabase/bots';
import { uploadBotFile } from '@/utils/supabase/storage';
import { TBotData, TBotFormData } from '@/types/bot';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input';
import Text from '@/components/shared_ui/text';
import { botNotification } from '@/components/bot-notification/bot-notification';
import '../admin.scss';

type TBotFormProps = {
    bot?: TBotData | null;
    onSuccess: () => void;
    onCancel?: () => void;
};

const BotForm = observer(({ bot, onSuccess, onCancel }: TBotFormProps) => {
    const isEditing = !!bot;
    const [formData, setFormData] = useState<TBotFormData>({
        bot_id: bot?.bot_id || '',
        bot_name: bot?.bot_name || '',
        bot_file_url: bot?.bot_file_url || '',
    });
    const [botFile, setBotFile] = useState<File | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const botFileInputRef = useRef<HTMLInputElement>(null);

    const handleInputChange = (field: keyof TBotFormData, value: string) => {
        setFormData(prev => ({ ...prev, [field]: value }));
    };

    const handleBotFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            if (!file.name.endsWith('.xml')) {
                botNotification(localize('Please select an XML file.'), undefined, {
                    className: 'error-toast',
                });
                return;
            }
            // Check file size (5MB limit)
            const maxSize = 5 * 1024 * 1024; // 5MB in bytes
            if (file.size > maxSize) {
                botNotification(localize('File size exceeds 5MB limit. Please choose a smaller file.'), undefined, {
                    className: 'error-toast',
                });
                return;
            }
            setBotFile(file);
        }
    };

    const handleBotFileDrop = (e: React.DragEvent) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file && file.name.endsWith('.xml')) {
            // Check file size (5MB limit)
            const maxSize = 5 * 1024 * 1024; // 5MB in bytes
            if (file.size > maxSize) {
                botNotification(localize('File size exceeds 5MB limit. Please choose a smaller file.'), undefined, {
                    className: 'error-toast',
                });
                return;
            }
            setBotFile(file);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isEditing && !botFile) {
            botNotification(localize('Please upload a bot XML file.'), undefined, {
                className: 'error-toast',
            });
            return;
        }
        setIsSubmitting(true);

        try {
            let botFileUrl = formData.bot_file_url;

            // Upload bot file if new file selected
            if (botFile) {
                botFileUrl = await uploadBotFile(botFile, formData.bot_id);
                if (!botFileUrl) {
                    throw new Error('Failed to upload bot file');
                }
            }
            if (!botFileUrl) {
                botNotification(localize('Bot file is required.'), undefined, {
                    className: 'error-toast',
                });
                return;
            }

            const submitData: TBotFormData = {
                ...formData,
                bot_file_url: botFileUrl,
            };

            if (isEditing) {
                await updateBot(bot.bot_id, submitData);
                botNotification(localize('Bot updated successfully!'), undefined, {
                    className: 'success-toast',
                });
            } else {
                await createBot(submitData);
                botNotification(localize('Bot created successfully!'), undefined, {
                    className: 'success-toast',
                });
            }

            onSuccess();
        } catch (error) {
            console.error('Error submitting bot:', error);
            botNotification(
                localize(isEditing ? 'Failed to update bot. Please try again.' : 'Failed to create bot. Please try again.'),
                undefined,
                {
                    className: 'error-toast',
                }
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className='admin-form'>
            <div className='admin-form__section'>
                <Text as='h2' size='m' weight='bold' className='admin-form__section-title'>
                    {localize('Bot Information')}
                </Text>
                <Input
                    type='text'
                    label={localize('Bot ID')}
                    value={formData.bot_id}
                    onChange={e => handleInputChange('bot_id', e.target.value)}
                    placeholder={localize('e.g., my-bot-001')}
                    required
                    disabled={isEditing}
                    className='admin-form__input'
                />
                <Input
                    type='text'
                    label={localize('Bot Name')}
                    value={formData.bot_name}
                    onChange={e => handleInputChange('bot_name', e.target.value)}
                    placeholder={localize('Enter bot name')}
                    required
                    className='admin-form__input'
                />
            </div>

            <div className='admin-form__section'>
                <Text as='h2' size='m' weight='bold' className='admin-form__section-title'>
                    {localize('Bot XML File')}
                </Text>
                <div
                    className='admin-form__upload-area'
                    onDrop={handleBotFileDrop}
                    onDragOver={e => e.preventDefault()}
                    onClick={() => botFileInputRef.current?.click()}
                >
                    {botFile ? (
                        <Text as='p' size='s' className='admin-form__upload-text'>
                            {localize('Selected:')} {botFile.name}
                        </Text>
                    ) : formData.bot_file_url ? (
                        <Text as='p' size='s' className='admin-form__upload-text'>
                            {localize('Current file uploaded')}
                        </Text>
                    ) : (
                        <>
                            <Text as='p' size='s' className='admin-form__upload-text'>
                                {localize('Click or drag to upload bot XML file')}
                            </Text>
                            <Text as='p' size='xs' color='less-prominent'>
                                {localize('File must be .xml format (max 5MB)')}
                            </Text>
                        </>
                    )}
                    <input
                        ref={botFileInputRef}
                        type='file'
                        accept='.xml'
                        onChange={handleBotFileSelect}
                        style={{ display: 'none' }}
                    />
                </div>
            </div>

            <div className='admin-form__actions'>
                {onCancel && (
                    <Button
                        text={localize('Cancel')}
                        onClick={onCancel}
                        secondary
                        large
                        has_effect
                    />
                )}
                <Button
                    type='submit'
                    text={localize(isEditing ? 'Update Bot' : 'Create Bot')}
                    primary
                    large
                    has_effect
                    is_loading={isSubmitting}
                    disabled={!formData.bot_id || !formData.bot_name || isSubmitting}
                />
            </div>
        </form>
    );
});

export default BotForm;
