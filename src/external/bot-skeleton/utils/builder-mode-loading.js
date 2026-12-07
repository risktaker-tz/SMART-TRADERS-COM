export const resolveBuilderMode = (xml, recordMode) => {
    const version = xml.getAttribute('strategy_schema_version');
    if (version !== null && version !== '1') throw new Error('This strategy format is unsupported. Its original source has been retained.');
    const encoded = xml.getAttribute('builder_mode');
    const mode = recordMode ?? encoded ?? 'advanced';
    if (!['advanced', 'deriv_default'].includes(mode) || (recordMode && encoded && encoded !== recordMode)) {
        throw new Error('This strategy has invalid or inconsistent builder-mode metadata. Its source has been retained.');
    }
    return mode;
};

// Only new external imports inherit the user's selected environment. Existing
// saved records still use resolveBuilderMode's legacy Advanced interpretation.
export const resolveImportedBuilderMode = (source, selectedMode = 'advanced') => {
    if (typeof source !== 'string') return undefined;
    const document = new DOMParser().parseFromString(source, 'application/xml');
    const xml = document.documentElement;
    // The existing loader owns invalid-XML reporting and non-destructive rollback.
    if (document.querySelector('parsererror') || xml.nodeName !== 'xml') return undefined;
    return resolveBuilderMode(xml, xml.getAttribute('builder_mode') ?? selectedMode);
};

export const prepareStrategyWorkspaceMode = async (workspace, mode, toolbar) => {
    if (toolbar?.is_mode_switching) throw new Error('Wait for the builder switch to finish before opening another strategy.');
    if (mode === 'advanced' && !toolbar?.mode_session) {
        workspace.builder_mode = 'advanced';
        return { withRegistry: operation => operation() };
    }
    if (!toolbar?.prepareBuilderModes) throw new Error('The requested builder mode is not available yet.');
    await toolbar.prepareBuilderModes();
    const registry = toolbar.mode_session.registries[mode];
    const isMain = workspace === window.Blockly.derivWorkspace;
    const previousMode = toolbar.builder_mode;
    if (isMain && mode !== previousMode) await toolbar.switchBuilderMode(mode, true);
    toolbar.registry_module.bindWorkspaceRegistry(workspace, registry);
    workspace.builder_mode = mode;
    return {
        withRegistry: operation => toolbar.registry_module.withBuilderRegistry(registry, operation),
        rollback: isMain && mode !== previousMode ? () => toolbar.rollbackBuilderMode(previousMode) : undefined,
    };
};
