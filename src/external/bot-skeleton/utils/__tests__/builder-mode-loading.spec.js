import { prepareStrategyWorkspaceMode, resolveBuilderMode } from '../builder-mode-loading';

const xml = attributes => new DOMParser().parseFromString(`<xml ${attributes}/>`, 'application/xml').documentElement;
const toolbar = () => ({
    builder_mode: 'advanced', prepareBuilderModes: jest.fn(), switchBuilderMode: jest.fn(), rollbackBuilderMode: jest.fn(),
    mode_session: { registries: { advanced: { fixture: 'advanced' }, deriv_default: { fixture: 'native' } } },
    registry_module: { bindWorkspaceRegistry: jest.fn(), withBuilderRegistry: (_registry, operation) => operation() },
});

it('keeps untagged legacy bots Advanced and rejects inconsistent or unknown mode metadata', () => {
    expect(resolveBuilderMode(xml(''))).toBe('advanced');
    expect(resolveBuilderMode(xml('builder_mode="deriv_default"'))).toBe('deriv_default');
    expect(() => resolveBuilderMode(xml('builder_mode="advanced"'), 'deriv_default')).toThrow('inconsistent');
    expect(() => resolveBuilderMode(xml('builder_mode="unknown"'))).toThrow('invalid');
    expect(resolveBuilderMode(xml('strategy_schema_version="1"'))).toBe('advanced');
    expect(() => resolveBuilderMode(xml('strategy_schema_version="2"'))).toThrow('unsupported');
});

it('binds a native preview without switching the current Advanced editor', async () => {
    const main = {};
    const preview = {};
    window.Blockly = { derivWorkspace: main };
    const store = toolbar();
    await prepareStrategyWorkspaceMode(preview, 'deriv_default', store);
    expect(store.switchBuilderMode).not.toHaveBeenCalled();
    expect(store.registry_module.bindWorkspaceRegistry).toHaveBeenCalledWith(preview, store.mode_session.registries.deriv_default);
    expect(preview.builder_mode).toBe('deriv_default');
});

it('provides non-destructive rollback when a main-editor load needs another mode', async () => {
    const main = {};
    window.Blockly = { derivWorkspace: main };
    const store = toolbar();
    const prepared = await prepareStrategyWorkspaceMode(main, 'deriv_default', store);
    expect(store.switchBuilderMode).toHaveBeenCalledWith('deriv_default', true);
    await prepared.rollback();
    expect(store.rollbackBuilderMode).toHaveBeenCalledWith('advanced');
});

it('rejects overlapping editor loads during the first mode initialization', async () => {
    const store = { is_mode_switching: true, prepareBuilderModes: jest.fn() };
    await expect(prepareStrategyWorkspaceMode({}, 'advanced', store)).rejects.toThrow('Wait for the builder switch');
    expect(store.prepareBuilderModes).not.toHaveBeenCalled();
});
