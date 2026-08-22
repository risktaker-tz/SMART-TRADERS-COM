import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import Tabs from '../tabs';

jest.mock('../../themed-scrollbars/themed-scrollbars', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const history = {
    location: { pathname: '/home' },
    replace: jest.fn(),
} as unknown as History;

const PersistentWorkspace = ({ name, onUnmount }: { name: string; onUnmount: () => void }) => {
    React.useEffect(() => onUnmount, [onUnmount]);
    return <div data-testid={name}>{name}</div>;
};

const renderTabs = (active_index: number, lab_unmounted: () => void, apd_unmounted: () => void, include_apd = true) => (
    <Tabs active_index={active_index} clear_keep_mounted_on_index={0} history={history} top>
        <div key='home' label='Home'>
            Home
        </div>
        <div key='dashboard' label='Dashboard'>
            Dashboard
        </div>
        <div data-keep-mounted key='lab' label='Trading Lab'>
            <PersistentWorkspace name='lab' onUnmount={lab_unmounted} />
        </div>
        {include_apd ? (
            <div data-keep-mounted key='apd' label='APD'>
                <PersistentWorkspace name='apd' onUnmount={apd_unmounted} />
            </div>
        ) : null}
    </Tabs>
);

describe('Tabs keep-mounted children', () => {
    it('keeps visited workspaces mounted and hidden until Home clears them', async () => {
        const lab_unmounted = jest.fn();
        const apd_unmounted = jest.fn();
        const { rerender } = render(renderTabs(0, lab_unmounted, apd_unmounted));

        expect(screen.queryByTestId('lab')).not.toBeInTheDocument();
        expect(screen.queryByTestId('apd')).not.toBeInTheDocument();

        rerender(renderTabs(2, lab_unmounted, apd_unmounted));
        await waitFor(() => expect(screen.getByTestId('lab')).toBeVisible());

        rerender(renderTabs(1, lab_unmounted, apd_unmounted));
        await waitFor(() => expect(screen.getByTestId('lab')).not.toBeVisible());
        expect(lab_unmounted).not.toHaveBeenCalled();

        rerender(renderTabs(3, lab_unmounted, apd_unmounted));
        await waitFor(() => expect(screen.getByTestId('apd')).toBeVisible());
        expect(screen.getAllByTestId('lab')).toHaveLength(1);
        expect(screen.getAllByTestId('apd')).toHaveLength(1);

        rerender(renderTabs(0, lab_unmounted, apd_unmounted));
        await waitFor(() => {
            expect(screen.queryByTestId('lab')).not.toBeInTheDocument();
            expect(screen.queryByTestId('apd')).not.toBeInTheDocument();
        });
        expect(lab_unmounted).toHaveBeenCalledTimes(1);
        expect(apd_unmounted).toHaveBeenCalledTimes(1);
    });

    it('retains a visited workspace when its dynamic tab is removed', async () => {
        const lab_unmounted = jest.fn();
        const apd_unmounted = jest.fn();
        const { rerender } = render(renderTabs(3, lab_unmounted, apd_unmounted));

        await waitFor(() => expect(screen.getByTestId('apd')).toBeVisible());
        rerender(renderTabs(1, lab_unmounted, apd_unmounted, false));

        await waitFor(() => expect(screen.getByTestId('apd')).not.toBeVisible());
        expect(apd_unmounted).not.toHaveBeenCalled();
    });
});
