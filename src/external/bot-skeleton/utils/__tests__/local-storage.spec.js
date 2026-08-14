import { getLatestWorkspace } from '../workspace-selection';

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
});
