import { captureOptionsRequest } from '../block-options-request';

it('lets the newly hydrated block finish its metadata when the loaded strategy ID is published', () => {
    const workspace = { current_strategy_id: 'old', strategy_is_loading: true, strategy_hydration_epoch: 1 };
    const block = { workspace, selected_symbol: 'R_50', selected_trade_type: 'overunder' };
    const isCurrent = captureOptionsRequest(block, 'request');
    workspace.current_strategy_id = 'restored';
    workspace.strategy_is_loading = false;
    expect(isCurrent()).toBe(true);
    workspace.strategy_hydration_epoch++;
    expect(isCurrent()).toBe(false);
});

it('rejects superseded, disposed and different-market metadata requests', () => {
    const workspace = { current_strategy_id: 'one' };
    const block = { workspace, selected_symbol: 'R_50', selected_trade_type: 'overunder' };
    const older = captureOptionsRequest(block, 'request');
    const latest = captureOptionsRequest(block, 'request');
    expect(older()).toBe(false);
    expect(latest()).toBe(true);
    block.selected_symbol = 'R_100';
    expect(latest()).toBe(false);
    const beforeDispose = captureOptionsRequest(block, 'request');
    block.workspace = null;
    expect(beforeDispose()).toBe(false);
});
