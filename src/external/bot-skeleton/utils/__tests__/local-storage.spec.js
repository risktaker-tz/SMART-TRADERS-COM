import {
    ACTIVE_WORKSPACE_SESSION_KEY,
    getLatestWorkspace,
    getSessionWorkspace,
    setSessionWorkspaceId,
} from '../workspace-selection';

describe('recent workspace restoration', () => {
    it('restores the newest edited UNSAVED bot instead of falling back to default', () => {
        const latest = getLatestWorkspace([
            { id: 'saved', save_type: 'local', timestamp: 10, xml: '<xml id="saved" />' },
            { id: 'edited', save_type: 'unsaved', timestamp: 20, xml: '<xml id="edited" />' },
        ]);

        expect(latest).toMatchObject({ id: 'edited', save_type: 'unsaved' });
    });

    it('ignores corrupt entries without XML', () => {
        expect(getLatestWorkspace([{ id: 'broken', save_type: 'unsaved', timestamp: 30 }])).toBeNull();
    });

    it('starts a new browser session from the default workspace', () => {
        const storage = { getItem: jest.fn(() => null) };
        const selected = getSessionWorkspace(
            [{ id: 'latest', save_type: 'unsaved', timestamp: 30, xml: '<xml />' }],
            storage
        );

        expect(selected).toBeNull();
        expect(storage.getItem).toHaveBeenCalledWith(ACTIVE_WORKSPACE_SESSION_KEY);
    });

    it('restores only the workspace active in the same browser session', () => {
        const storage = { getItem: jest.fn(() => 'active') };
        const selected = getSessionWorkspace(
            [
                { id: 'newer', timestamp: 50, xml: '<xml id="newer" />' },
                { id: 'active', timestamp: 10, xml: '<xml id="active" />' },
            ],
            storage
        );

        expect(selected).toMatchObject({ id: 'active' });
    });

    it('updates and clears the active workspace session pointer', () => {
        const storage = { setItem: jest.fn(), removeItem: jest.fn() };

        setSessionWorkspaceId('bot-1', storage);
        setSessionWorkspaceId('', storage);

        expect(storage.setItem).toHaveBeenCalledWith(ACTIVE_WORKSPACE_SESSION_KEY, 'bot-1');
        expect(storage.removeItem).toHaveBeenCalledWith(ACTIVE_WORKSPACE_SESSION_KEY);
    });
});
