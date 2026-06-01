import React, { useEffect, useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { botNotification } from '@/components/bot-notification/bot-notification';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input';
import Text from '@/components/shared_ui/text';
import { fetchAdminGuides, getNextAdminGuideId, saveAdminGuides, TAdminGuide } from '@/utils/supabase/adminGuides';
import { localize } from '@deriv-com/translations';
import '../admin.scss';

const createEmptyGuide = (guides: TAdminGuide[]) => ({
    id: getNextAdminGuideId(guides),
    title: '',
    content: '',
});

const AdminGuidesManagement = observer(() => {
    const [guides, setGuides] = useState<TAdminGuide[]>([]);
    const [draft, setDraft] = useState(() => createEmptyGuide([]));
    const [editingGuideId, setEditingGuideId] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    const sortedGuides = useMemo(() => guides.slice().sort((first, second) => second.id - first.id), [guides]);

    const loadGuides = async () => {
        setIsLoading(true);
        try {
            const loadedGuides = await fetchAdminGuides();
            setGuides(loadedGuides);
            setDraft(createEmptyGuide(loadedGuides));
        } catch (error) {
            console.error('Failed to load admin guides:', error);
            botNotification(localize('Failed to load admin guides.'), undefined, { className: 'error-toast' });
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadGuides();
    }, []);

    const resetDraft = (nextGuides = guides) => {
        setEditingGuideId(null);
        setDraft(createEmptyGuide(nextGuides));
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        const title = draft.title.trim();
        const content = draft.content.trim();

        if (!title || !content) {
            botNotification(localize('Please add both a guide title and guide content.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        setIsSaving(true);
        try {
            const now = new Date().toISOString();
            const nextGuide: TAdminGuide = {
                id: draft.id,
                title,
                content,
                created_at: guides.find(guide => guide.id === draft.id)?.created_at || now,
                updated_at: now,
            };
            const nextGuides =
                editingGuideId === null
                    ? [nextGuide, ...guides]
                    : guides.map(guide => (guide.id === editingGuideId ? nextGuide : guide));

            const saved = await saveAdminGuides(nextGuides);
            if (!saved) throw new Error('Guide save failed');

            setGuides(nextGuides);
            resetDraft(nextGuides);
            botNotification(localize('Admin guide saved successfully.'), undefined, { className: 'success-toast' });
        } catch (error) {
            console.error('Failed to save admin guide:', error);
            botNotification(localize('Failed to save admin guide.'), undefined, { className: 'error-toast' });
        } finally {
            setIsSaving(false);
        }
    };

    const handleEdit = (guide: TAdminGuide) => {
        setEditingGuideId(guide.id);
        setDraft({
            id: guide.id,
            title: guide.title,
            content: guide.content,
        });
    };

    const handleDelete = async (guide: TAdminGuide) => {
        if (!confirm(localize('Delete this admin guide?'))) return;

        setIsSaving(true);
        try {
            const nextGuides = guides.filter(currentGuide => currentGuide.id !== guide.id);
            const saved = await saveAdminGuides(nextGuides);
            if (!saved) throw new Error('Guide delete failed');

            setGuides(nextGuides);
            resetDraft(nextGuides);
            botNotification(localize('Admin guide deleted successfully.'), undefined, { className: 'success-toast' });
        } catch (error) {
            console.error('Failed to delete admin guide:', error);
            botNotification(localize('Failed to delete admin guide.'), undefined, { className: 'error-toast' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className='admin-guides'>
            <form className='admin-form admin-guides__form' onSubmit={handleSave}>
                <div className='admin-form__section'>
                    <Text as='h2' size='m' weight='bold' className='admin-form__section-title'>
                        {editingGuideId === null ? localize('Add Admin Guide') : localize('Edit Admin Guide')}
                    </Text>
                    <Input
                        type='text'
                        label={localize('Guide ID')}
                        value={String(draft.id)}
                        disabled
                        className='admin-form__input'
                    />
                    <Input
                        type='text'
                        label={localize('Guide Title')}
                        value={draft.title}
                        onChange={event => setDraft(previousDraft => ({ ...previousDraft, title: event.target.value }))}
                        placeholder={localize('Example: How to use the newest hedge bot')}
                        className='admin-form__input'
                    />
                    <label className='admin-form__field'>
                        <Text as='p' size='xs' weight='bold'>
                            {localize('Guide Content')}
                        </Text>
                        <textarea
                            className='admin-form__textarea'
                            value={draft.content}
                            onChange={event => setDraft(previousDraft => ({ ...previousDraft, content: event.target.value }))}
                            placeholder={localize('Write the update or guide that public users should see.')}
                            rows={7}
                        />
                    </label>
                </div>
                <div className='admin-form__actions'>
                    {editingGuideId !== null && (
                        <Button text={localize('Cancel')} type='button' onClick={() => resetDraft()} secondary large has_effect />
                    )}
                    <Button
                        type='submit'
                        text={editingGuideId === null ? localize('Publish Guide') : localize('Update Guide')}
                        primary
                        large
                        has_effect
                        is_loading={isSaving}
                        disabled={isSaving}
                    />
                </div>
            </form>

            <div className='admin-guides__list'>
                <div className='admin-management__header'>
                    <Text as='h2' size='l' weight='bold' className='admin-management__title'>
                        {localize('Published Guides')}
                    </Text>
                </div>
                {isLoading ? (
                    <div className='admin-management__loading'>
                        <Text as='p'>{localize('Loading guides...')}</Text>
                    </div>
                ) : sortedGuides.length === 0 ? (
                    <div className='admin-management__empty'>
                        <Text as='p'>{localize('No admin guides published yet.')}</Text>
                    </div>
                ) : (
                    <div className='admin-guides__items'>
                        {sortedGuides.map(guide => (
                            <article className='admin-guides__item' key={guide.id}>
                                <div className='admin-guides__item-copy'>
                                    <Text as='p' size='xs' color='less-prominent'>
                                        {localize('Guide No. {{ id }}', { id: guide.id })}
                                    </Text>
                                    <Text as='h3' size='s' weight='bold'>
                                        {guide.title}
                                    </Text>
                                    <Text as='p' size='xs' color='less-prominent'>
                                        {guide.content}
                                    </Text>
                                </div>
                                <div className='admin-management__actions'>
                                    <Button text={localize('Edit')} onClick={() => handleEdit(guide)} primary small has_effect />
                                    <Button
                                        text={localize('Delete')}
                                        onClick={() => handleDelete(guide)}
                                        transparent
                                        small
                                        has_effect
                                        className='admin-management__delete-button'
                                    />
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
});

export default AdminGuidesManagement;
