import React from 'react';
import { render } from '@testing-library/react';
import { DBOT_TABS } from '@/constants/bot-contents';
import SaveModal from './save-modal';

const mockStore = {
    save_modal: { bot_name: 'Configured strategy', updateBotName: jest.fn(), is_save_modal_open: true },
    load_modal: { dashboard_strategies: [{ id: 'newest', name: 'Untitled Bot' }, { id: 'editing', name: 'Configured strategy' }] },
    dashboard: { active_tab: DBOT_TABS.BOT_BUILDER },
    google_drive: {}, ui: {},
};
jest.mock('@/hooks/useStore', () => ({ useStore: () => mockStore }));
jest.mock('mobx-react-lite', () => ({ observer: (component: unknown) => component }));
jest.mock('@deriv-com/ui', () => ({ useDevice: () => ({ isMobile: false }) }));
jest.mock('@/external/bot-skeleton', () => ({ config: () => ({ default_file_name: 'Untitled Bot' }), save_types: {} }));
jest.mock('formik', () => ({ Formik: () => null }));
jest.mock('@/components/shared_ui/modal', () => {
    const React = jest.requireActual<typeof import('react')>('react');
    const Wrapper = ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children);
    return { __esModule: true, default: Object.assign(Wrapper, { Body: Wrapper, Footer: Wrapper }) };
});
jest.mock('@/components/shared_ui/mobile-full-page-modal', () => () => null);

beforeEach(() => {
    window.Blockly = { derivWorkspace: { current_strategy_id: 'editing' } } as never;
    mockStore.save_modal.updateBotName.mockClear();
});

it('does not rename the open strategy from an unrelated newer Dashboard row', () => {
    render(<SaveModal />);
    expect(mockStore.save_modal.updateBotName).not.toHaveBeenCalledWith('Untitled Bot');
});

it('retains a new editor name when its ID has not been saved yet', () => {
    window.Blockly.derivWorkspace!.current_strategy_id = 'unsaved-editor';
    render(<SaveModal />);
    expect(mockStore.save_modal.updateBotName).not.toHaveBeenCalled();
});
