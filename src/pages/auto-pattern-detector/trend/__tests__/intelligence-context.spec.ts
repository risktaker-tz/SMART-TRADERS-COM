import { AdaptiveIntelligenceService } from '../../intelligence/service';
import { SuperIntelligenceService } from '../../super-intelligence/service';
import { DigitTrendEngine } from '../engine';

const trend = () =>
    new DigitTrendEngine({ historySize: 100 }).seed(
        Array.from({ length: 100 }, (_, index) => ({
            epoch: 1_000 + index,
            price: 100.06,
            digit: 6,
        }))
    );

describe('Digit Trend intelligence context', () => {
    beforeEach(() => localStorage.clear());

    it('shares a defensive read-only snapshot with Adaptive Intelligence and clears it at session stop', () => {
        const service = new AdaptiveIntelligenceService();
        service.setEnabled(true);
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'VRTC100');
        controller.observeTick?.({
            symbol: 'R_10',
            displayName: 'Volatility 10',
            tick: { epoch: 1_101, price: 100.06, digit: 6 },
            trend: trend(),
        });

        const first = service.getDigitTrendContext('R_10');
        expect(first?.overUnder).toMatchObject({ direction: 'over', strength: 'strong' });
        if (first) first.sequence = 0;
        expect(service.getDigitTrendContext('R_10')?.sequence).toBe(100);

        controller.sessionStopped?.();
        expect(service.getDigitTrendContext('R_10')).toBeNull();
    });

    it('shares the same canonical snapshot with Super Intelligence only while learning is enabled', () => {
        const service = new SuperIntelligenceService();
        service.setEnabled(true);
        service.setLearning(true);
        service.setAuthenticatedUser('VRTC100');
        service.syncScope(['R_10'], new Set());
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'VRTC100', 'session-1');
        controller.observeTick?.({
            symbol: 'R_10',
            displayName: 'Volatility 10',
            tick: { epoch: 1_101, price: 100.06, digit: 6 },
            trend: trend(),
        });

        expect(service.getDigitTrendContext('R_10')?.overUnder).toMatchObject({
            direction: 'over',
            strength: 'strong',
        });

        controller.sessionStopped?.();
        expect(service.getDigitTrendContext('R_10')).toBeNull();
    });
});
