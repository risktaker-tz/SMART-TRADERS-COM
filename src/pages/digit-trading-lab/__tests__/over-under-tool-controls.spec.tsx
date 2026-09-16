import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { OverUnderBarrierSelector, OverUnderDigitDistribution } from '../over-under-tool-controls';
import { DEFAULT_OVER_UNDER_BARRIERS } from '../over-under-tool-engine';

jest.mock('@/components/shared_ui/icon/icon', () => ({
    __esModule: true,
    default: ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
        <span className={className} {...props} />
    ),
}));

describe('Over and Under Tool controls', () => {
    it('renders circular ranked digits and keeps the animated latest-tick pointer', () => {
        const percentages = [8, 9, 10, 11, 12, 13, 12, 10, 8, 7];
        render(
            <OverUnderDigitDistribution
                distribution={{
                    counts: percentages,
                    percentages,
                    sampleSize: 100,
                    requiredSampleSize: 100,
                    ready: true,
                    revision: 7,
                    updatedAt: Date.now(),
                }}
                latestDigit={4}
            />
        );

        expect(document.querySelectorAll('.dtl__matches-digit')).toHaveLength(10);
        expect(screen.getByLabelText('Latest digit 4')).toHaveClass('dtl__matches-digit-pointer');
        expect(screen.getAllByText('12.0%')).toHaveLength(2);
    });

    it('lets users add and remove every automatic barrier', () => {
        const onChange = jest.fn();
        render(<OverUnderBarrierSelector selection={DEFAULT_OVER_UNDER_BARRIERS} onChange={onChange} />);

        expect(screen.getByRole('button', { name: /Over 2.*Remove/ })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: /Over 4.*Add/ })).toHaveAttribute('aria-pressed', 'false');

        fireEvent.click(screen.getByRole('button', { name: /Over 2.*Remove/ }));
        expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_OVER_UNDER_BARRIERS, over_2: false });

        fireEvent.click(screen.getByRole('button', { name: /Under 5.*Add/ }));
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_OVER_UNDER_BARRIERS, under_5: true });
    });
});
