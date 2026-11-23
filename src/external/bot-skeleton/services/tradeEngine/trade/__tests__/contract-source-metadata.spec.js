import OpenContract from '../OpenContract';
import { api_base } from '../../../api/api-base';
import { contract as broadcastContract } from '../../utils/broadcast';

jest.mock('@/components/shared', () => ({ getRoundedNumber: value => value }));
jest.mock('../../../api/api-base', () => ({ api_base: { account_info: { loginid: 'demo' } } }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/broadcast', () => ({ contract: jest.fn(), contractStatus: jest.fn() }));

const createEngine = () => {
    const Engine = OpenContract(class {});
    const engine = new Engine();
    engine.data = {};
    engine.store = { dispatch: jest.fn() };
    engine.contractId = 'second-leg';
    engine.bulkContractIds = ['first-leg', 'second-leg'];
    engine.strategyRunSnapshot = Object.freeze({ id: 'snapshot', strategyId: 'configured', revision: 5, accountId: 'demo' });
    api_base.account_info.loginid = 'demo';
    return engine;
};

it('tags each owned hedge/bulk leg with the immutable source without altering broker input or scheduling', () => {
    const engine = createEngine();
    const contract = { contract_id: 'first-leg', is_sold: 0, status: 'open', entry_tick: 100 };
    engine.handleOpenContract(contract);
    expect(broadcastContract).toHaveBeenCalledWith(expect.objectContaining({
        contract_id: 'first-leg', run_snapshot_id: 'snapshot', strategy_id: 'configured', strategy_revision: 5,
    }));
    expect(contract).not.toHaveProperty('run_snapshot_id');
    expect(engine.store.dispatch).toHaveBeenCalledTimes(1);
});

it('does not attribute unowned contracts or another account to this run', () => {
    const engine = createEngine();
    expect(engine.getContractSourceMetadata('unowned')).toEqual({});
    engine.handleOpenContract({ contract_id: 'unowned', is_sold: 0 });
    expect(broadcastContract).not.toHaveBeenCalled();
    api_base.account_info.loginid = 'different-demo';
    expect(engine.getContractSourceMetadata('first-leg')).toEqual({});
});

it('retains the original source for a detached late purchase response', () => {
    const engine = createEngine();
    engine.detachedRuntimeContractIds = new Set(['late-leg']);
    engine.handleOpenContract({ contract_id: 'late-leg', is_sold: 0 });
    expect(broadcastContract).toHaveBeenCalledWith(expect.objectContaining({
        contract_id: 'late-leg', run_snapshot_id: 'snapshot', strategy_revision: 5,
    }));
});
