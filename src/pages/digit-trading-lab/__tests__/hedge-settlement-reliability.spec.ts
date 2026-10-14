/**
 * Hedge settlement reliability — the "purchased but never settled" guards.
 *
 * A purchased contract is real money: its settlement must reach the lab
 * (journal, session accounting, money management, next-hedge scheduling)
 * no matter what happens to the socket between the buy and the expiry.
 * These tests pin the three guarantees:
 *   1. Real-time push settlement lands (baseline).
 *   2. Poll-only settlement lands when the push is missed.
 *   3. A streak of failed reads (thrown OR API-error responses) forces a
 *      rate-limited connection revival, after which the settlement still
 *      lands — and a permanently broken transport can delay a settlement
 *      but can never fabricate one.
 */
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { subscribeToContractSettlement } from '../digit-trading-engine';

type AnyRecord = Record<string, unknown>;

const POLL_INTERVAL_MS = 25;

let fakeClockBase = 1_700_000_000_000;

describe('settlement reliability (push, poll, revival, no fabrication)', () => {
    let pushHandler: ((message: unknown) => void) | null = null;
    let sendMock: jest.Mock;
    let initMock: jest.Mock;

    const installApi = (sendImpl: (request: AnyRecord) => Promise<AnyRecord>) => {
        pushHandler = null;
        sendMock = jest.fn(sendImpl);
        initMock = jest.fn().mockResolvedValue(undefined);
        (api_base as unknown as { api: unknown; init: jest.Mock }).api = {
            send: sendMock,
            onMessage: jest.fn(() => ({
                subscribe: jest.fn((handler: (message: unknown) => void) => {
                    pushHandler = handler;
                    return { unsubscribe: jest.fn() };
                }),
            })),
        };
        (api_base as unknown as { init: jest.Mock }).init = initMock;
    };

    const push = (payload: unknown) => {
        pushHandler?.({ data: payload });
    };

    beforeEach(() => {
        jest.useFakeTimers();
        // Each test gets its own revival-rate-limit window (the limiter is
        // module-wide by design — concurrent hedge legs share one clock).
        fakeClockBase += 60_000;
        jest.setSystemTime(fakeClockBase);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('reports a settlement that arrives through the real-time push', async () => {
        installApi(async request => {
            if (request.proposal_open_contract && request.subscribe) {
                return { proposal_open_contract: { contract_id: '55011', is_sold: 0, status: 'open' } };
            }
            return {};
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55011', onSettled, 60_000);

        push({
            proposal_open_contract: { contract_id: 55011, is_sold: 1, status: 'won', profit: '0.61' },
        });

        expect(onSettled).toHaveBeenCalledTimes(1);
        expect(onSettled).toHaveBeenCalledWith(0.61, expect.objectContaining({ contract_id: 55011 }));
        expect(initMock).not.toHaveBeenCalled();
        subscription.unsubscribe();
    });

    it('reports a settlement detected by polling alone when the push never comes', async () => {
        let pollReads = 0;
        installApi(async request => {
            if (request.proposal_open_contract && request.subscribe) {
                return { proposal_open_contract: { contract_id: '55012', is_sold: 0, status: 'open' } };
            }
            if (request.proposal_open_contract) {
                pollReads += 1;
                if (pollReads < 3) {
                    return { proposal_open_contract: { contract_id: '55012', is_sold: 0, status: 'open' } };
                }
                return { proposal_open_contract: { contract_id: '55012', is_sold: 1, status: 'lost', profit: '-0.35' } };
            }
            return {};
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55012', onSettled, POLL_INTERVAL_MS);

        await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 6);

        expect(onSettled).toHaveBeenCalledTimes(1);
        expect(onSettled).toHaveBeenCalledWith(-0.35, expect.objectContaining({ contract_id: '55012' }));
        expect(initMock).not.toHaveBeenCalled();
        subscription.unsubscribe();
    });

    it('revives the connection after a streak of thrown reads and still settles', async () => {
        let pollReads = 0;
        installApi(async request => {
            if (request.proposal_open_contract && request.subscribe) {
                return { proposal_open_contract: { contract_id: '55013', is_sold: 0, status: 'open' } };
            }
            if (request.proposal_open_contract) {
                pollReads += 1;
                if (pollReads <= 3) {
                    // Dead transport — every read throws until the revival
                    // replaces the socket.
                    throw new Error('WebSocket is closed before the connection is established.');
                }
                return { proposal_open_contract: { contract_id: '55013', is_sold: 1, status: 'won', profit: '0.42' } };
            }
            return {};
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55013', onSettled, POLL_INTERVAL_MS);

        await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);

        expect(initMock).toHaveBeenCalledWith(true);
        expect(onSettled).toHaveBeenCalledTimes(1);
        expect(onSettled).toHaveBeenCalledWith(0.42, expect.objectContaining({ contract_id: '55013' }));
        subscription.unsubscribe();
    });

    it('counts API-error responses as failed reads and revives the same way', async () => {
        let pollReads = 0;
        installApi(async request => {
            if (request.proposal_open_contract && request.subscribe) {
                return { proposal_open_contract: { contract_id: '55014', is_sold: 0, status: 'open' } };
            }
            if (request.proposal_open_contract) {
                pollReads += 1;
                if (pollReads <= 3) {
                    // A live socket that answers with an API error (for
                    // example an unauthorized reconnect) is just as dead
                    // for settlement purposes.
                    return { error: { code: 'AuthorizationRequired', message: 'Please log in' } };
                }
                return { proposal_open_contract: { contract_id: '55014', is_sold: 1, status: 'lost', profit: '-0.7' } };
            }
            return {};
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55014', onSettled, POLL_INTERVAL_MS);

        await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);

        expect(initMock).toHaveBeenCalledWith(true);
        expect(onSettled).toHaveBeenCalledTimes(1);
        expect(onSettled).toHaveBeenCalledWith(-0.7, expect.objectContaining({ contract_id: '55014' }));
        subscription.unsubscribe();
    });

    it('never fabricates a settlement while the transport stays broken', async () => {
        installApi(async () => {
            throw new Error('network unreachable');
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55015', onSettled, POLL_INTERVAL_MS);

        await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 12);

        expect(onSettled).not.toHaveBeenCalled();
        expect(initMock).toHaveBeenCalledWith(true);
        subscription.unsubscribe();
    });

    it('rate-limits the revival so a long outage cannot storm the connection', async () => {
        installApi(async () => {
            throw new Error('network unreachable');
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55016', onSettled, POLL_INTERVAL_MS);

        // Two seconds of continuous failures at a 25 ms cadence: the
        // revival clock (5 s minimum between revivals) must fire at most
        // once in this window.
        await jest.advanceTimersByTimeAsync(2_000);

        expect(onSettled).not.toHaveBeenCalled();
        expect(initMock.mock.calls.length).toBeLessThanOrEqual(1);
        subscription.unsubscribe();
    });

    it('stops polling and never settles after unsubscribe', async () => {
        let pollReads = 0;
        installApi(async request => {
            if (request.proposal_open_contract && !request.subscribe) {
                pollReads += 1;
            }
            return { proposal_open_contract: { contract_id: '55017', is_sold: 0, status: 'open' } };
        });
        const onSettled = jest.fn();
        const subscription = subscribeToContractSettlement('55017', onSettled, POLL_INTERVAL_MS);
        subscription.unsubscribe();

        await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 8);

        expect(onSettled).not.toHaveBeenCalled();
        expect(pollReads).toBe(0);
    });
});
