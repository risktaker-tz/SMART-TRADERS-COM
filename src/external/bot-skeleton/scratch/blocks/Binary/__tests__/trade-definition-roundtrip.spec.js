/**
 * Save→Load round-trip fidelity tests for the Trade Definition blocks.
 *
 * Reproduces the exact production save serialization (workspaceToDom →
 * domToText with is_dbot, mirroring saveWorkspaceToRecent) and the exact
 * dashboard-load deserialization chain (textToDom →
 * migrateStrategyConfirmationModes → restoreNextTag → domToWorkspace under a
 * dbot-load event group, mirroring scratch/utils load()), then asserts that
 * every block field, the strategy tree topology, and the generated execution
 * configs survive the round trip unchanged.
 */

jest.mock('@/external/bot-skeleton/services/api/api-helpers', () => ({
    __esModule: true,
    default: {
        setInstance: jest.fn(),
        get instance() {
            return undefined;
        },
    },
}));

jest.mock('@/external/bot-skeleton/scratch/dbot-store', () => ({
    __esModule: true,
    default: {
        setInstance: jest.fn(),
        getInstance: jest.fn(),
        get instance() {
            return {
                client: { currency: 'USD', is_virtual: false, loginid: 'CR0001', landing_company_name: 'svg' },
                load_modal: { updateListStrategies: jest.fn() },
                save_modal: { bot_name: 'Roundtrip Bot' },
            };
        },
    },
}));

jest.mock('@/external/bot-skeleton/constants/config', () => ({
    __esModule: true,
    config: () => ({
        default_file_name: 'Untitled Bot',
        lists: { CURRENCY: ['USD'] },
        BARRIER_LABELS: ['Pip', 'Absolute'],
        BARRIER_TYPES: [
            ['Pip', 'pip'],
            ['Absolute', 'absolute'],
        ],
        opposites: {
            CALLPUT: [{ CALL: 'Rise' }, { PUT: 'Fall' }],
            RISEFALL: [{ CALL: 'Rise' }, { PUT: 'Fall' }],
            DIGITOVER: [{ DIGITOVER: 'Over' }],
            DIGITUNDER: [{ DIGITUNDER: 'Under' }],
            DIGITMATCH: [{ DIGITMATCH: 'Match' }],
            DIGITDIFF: [{ DIGITDIFF: 'Differs' }],
        },
        mandatory_blocks: [],
        mandatoryMainBlocks: [],
    }),
}));

jest.mock('@/external/bot-skeleton/scratch/utils', () => {
    const realBlockly = jest.requireActual('blockly');
    return {
        __esModule: true,
        runIrreversibleEvents: callbackFn => {
            const { recordUndo } = realBlockly.Events;
            realBlockly.Events.setRecordUndo(false);
            try {
                return callbackFn();
            } finally {
                realBlockly.Events.setRecordUndo(recordUndo ?? true);
            }
        },
        runInvisibleEvents: callbackFn => {
            realBlockly.Events.disable();
            try {
                return callbackFn();
            } finally {
                realBlockly.Events.enable();
            }
        },
        runGroupedEvents: (use_existing_group, callbackFn, opt_group_name) => {
            const group = (use_existing_group && realBlockly.Events.getGroup()) || opt_group_name || true;
            realBlockly.Events.setGroup(group);
            try {
                return callbackFn();
            } finally {
                if (!use_existing_group) realBlockly.Events.setGroup(false);
            }
        },
        excludeOptionFromContextMenu: jest.fn(),
        modifyContextMenu: jest.fn(),
        setCurrency: jest.fn(),
        saveAs: jest.fn(),
    };
});

jest.mock('@/components/shared/utils/common-data', () => ({
    __esModule: true,
    DURATIONS: [
        { value: 't', label: 'Ticks', min: 1, max: 10 },
        { value: 's', label: 'Seconds', min: 15, max: 3600 },
    ],
}));

const flushAsync = () => new Promise(resolve => setTimeout(resolve, 0));

describe('trade definition save→load round-trip fidelity', () => {
    let Blockly;
    let serializeStrategyPaths;
    let migrateStrategyConfirmationModes;
    let restoreNextTag;

    beforeAll(async () => {
        Blockly = jest.requireActual('blockly');
        window.Blockly = Blockly;

        // The shared translation mock returns text verbatim; the Trade
        // Definition blocks rely on {{placeholder}} interpolation for their
        // message0 token layout (%1, %2 ...), so mirror the real behavior.
        const { localize } = await import('@deriv-com/translations');
        localize.mockImplementation(
            (text, values) =>
                String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) =>
                    Object.prototype.hasOwnProperty.call(values || {}, key) ? values[key] : match
                )
        );

        window.Blockly.Colours = {
            Base: { colour: '#000', colourSecondary: '#111', colourTertiary: '#222' },
            Special1: { colour: '#111', colourSecondary: '#222', colourTertiary: '#333' },
            default: { colour: '#444', colourSecondary: '#555', colourTertiary: '#666' },
        };
        window.Blockly.OUTPUT_SHAPE_ROUND = window.Blockly.OUTPUT_SHAPE_ROUND || 1;
        window.Blockly.derivWorkspace = { isFlyoutVisible: false };
        if (!window.Blockly.Workspace.prototype.isDragging) {
            window.Blockly.Workspace.prototype.isDragging = function isDragging() {
                return false;
            };
        }
        window.Blockly.Categories = window.Blockly.Categories || { Trade_Definition: 'trade_definition' };
        window.Blockly.DropDownDiv = { isVisible: () => false, hideWithoutAnimation: jest.fn() };

        const jsGeneratorModule = jest.requireActual('blockly/javascript');
        const generator = new window.Blockly.Generator('code');
        window.Blockly.JavaScript = {
            ...jsGeneratorModule,
            ...generator,
            javascriptGenerator: jsGeneratorModule.javascriptGenerator,
        };

        // Headless blocks have no SVG; the strategy tree helper calls initSvg.
        if (!window.Blockly.Block.prototype.initSvg) {
            window.Blockly.Block.prototype.initSvg = function initSvg() {
                return this;
            };
        }
        if (!window.Blockly.Block.prototype.renderEfficiently) {
            window.Blockly.Block.prototype.renderEfficiently = function renderEfficiently() {
                return this;
            };
        }
        // Headless-safe visibility: the production setVisible relies on
        // RenderedConnection tracking (start/stopTrackingAll) that does not
        // exist headless. Serialization ignores input visibility, and load
        // re-derives visibility through updatePredictionMode, so toggling the
        // field row is the only behavior the round-trip needs.
        window.Blockly.Input.prototype.setVisible = function setVisible(visible) {
            let rendered = false;
            this.fieldRow.forEach(field => {
                if (typeof field.setVisible === 'function') {
                    rendered = field.setVisible(visible) || rendered;
                }
            });
            return rendered;
        };

        await import('@/external/bot-skeleton/scratch/hooks/field.js');
        await import('../Trade Definition/trade_definition_entry_trigger.js');
        await import('../../Math/math_number.js');
        await import('../../Math/math_number_positive.js');
        await import('../Trade Definition/trade_definition_strategy_builder.js');
        await import('../Trade Definition/trade_definition_tradeoptions.js');

        ({ serializeStrategyPaths } = await import('../Trade Definition/trade_definition_strategy_builder.js'));
        ({ migrateStrategyConfirmationModes } = await import(
            '@/external/bot-skeleton/utils/strategy-confirmation-migration'
        ));
        ({ restoreNextTag } = await import('@/external/bot-skeleton/utils/block-id-protection'));
    });

    const createWorkspace = () => new window.Blockly.Workspace();

    /** Mirrors saveWorkspaceToRecent's serialization. */
    const saveWorkspaceToXml = workspace => {
        const dom = window.Blockly.Xml.workspaceToDom(workspace);
        dom.setAttribute('is_dbot', 'true');
        return window.Blockly.Xml.domToText(dom);
    };

    /** Mirrors scratch/utils load() deserialization into a live workspace. */
    const loadXmlIntoWorkspace = (xmlText, workspace) => {
        const parsed = new window.DOMParser().parseFromString(xmlText, 'text/xml');
        if (parsed.querySelector('parsererror')) throw new Error('invalid xml');
        const xml = parsed.documentElement;
        migrateStrategyConfirmationModes(xml);
        restoreNextTag(xml);
        window.Blockly.Events.setGroup(`dbot-load${Date.now()}`);
        try {
            // Headless equivalent of clearWorkspaceAndLoadFromXml (which needs
            // WorkspaceSvg.setResizesEnabled): dispose existing blocks, then
            // domToWorkspace under the same event group.
            workspace.getTopBlocks(false).forEach(block => block.dispose(false));
            window.Blockly.Xml.domToWorkspace(xml, workspace);
        } finally {
            window.Blockly.Events.setGroup(false);
        }
    };

    const DECORATIVE_FIELD_PATTERN = /(_LABEL|_PREFIX|_BADGE|^ADD_|_ADD$|MANAGE|_ICON)/;

    const collectFieldState = block => {
        const fields = {};
        block.inputList.forEach(input =>
            input.fieldRow.forEach(field => {
                if (!field.name || DECORATIVE_FIELD_PATTERN.test(field.name)) return;
                let value;
                try {
                    value = block.getFieldValue(field.name);
                } catch (error) {
                    value = `<error:${error.message}>`;
                }
                fields[field.name] = value;
            })
        );
        return fields;
    };

    const collectTree = block => {
        const rows = [];
        const walk = (current, depth) => {
            rows.push({
                depth,
                type: current.type,
                isShadow: Boolean(current.isShadow?.()),
                fields: current.isShadow?.() ? {} : collectFieldState(current),
            });
            current.inputList.forEach(input => {
                const child = input.connection?.targetBlock?.();
                if (child) walk(child, depth + 1);
            });
            const next = current.getNextBlock();
            if (next) walk(next, depth);
        };
        walk(block, 0);
        return rows;
    };

    const collectWorkspaceState = workspace => {
        const topBlocks = workspace.getTopBlocks(true);
        const entry = {
            topBlockTypes: topBlocks.map(block => block.type).sort(),
            topBlockCount: topBlocks.length,
        };
        const tradeoptions = topBlocks.find(block => block.type === 'trade_definition_tradeoptions');
        if (tradeoptions) {
            entry.tradeoptions = collectTree(tradeoptions);
            entry.paths = serializeStrategyPaths(tradeoptions, 'DEFAULT_STRATEGY_PATHS');
            entry.advancedPaths = serializeStrategyPaths(tradeoptions, 'ADVANCED_SYNCHRONIZED_PATHS');
        }
        return entry;
    };

    /** Extracts the execution configs the tradeoptions codegen would emit at run time. */
    const generateExecutionConfigs = workspace => {
        const tradeoptions = workspace
            .getTopBlocks(true)
            .find(block => block.type === 'trade_definition_tradeoptions');
        if (!tradeoptions) return null;
        const generator = window.Blockly.JavaScript.javascriptGenerator;
        const code = generator.forBlock.trade_definition_tradeoptions(tradeoptions, generator);
        const extract = key => {
            // JSON.stringify output is single-line and never contains '};' inside,
            // so the first '};' terminates the config literal.
            const match = code.match(new RegExp(`${key}\\s*=\\s*(\\{[\\s\\S]*?\\});`));
            if (!match) return null;
            const literal = match[1].replace(/\s*$/, '');
            // eslint-disable-next-line no-new-func
            return new Function(`return (${literal})`)();
        };
        return {
            defaultExecutionConfig: extract('window\\.BinaryBotDefaultExecutionConfig'),
            defaultStrategyConfig: extract('window\\.BinaryBotDefaultStrategyConfig'),
            synchronizedEntryConfig: extract('window\\.BinaryBotSynchronizedEntryConfig'),
            universalEntryTrigger: extract('window\\.BinaryBotUniversalEntryTrigger'),
        };
    };

    const expectRoundTripPreserves = async configure => {
        const savedWorkspace = createWorkspace();
        configure(savedWorkspace);
        // Let pending validators/onchange timers finish so the captured state
        // matches what a real user sees before pressing Save.
        await flushAsync();
        const xmlText = saveWorkspaceToXml(savedWorkspace);
        const beforeState = collectWorkspaceState(savedWorkspace);
        const beforeConfigs = generateExecutionConfigs(savedWorkspace);

        const loadedWorkspace = createWorkspace();
        loadXmlIntoWorkspace(xmlText, loadedWorkspace);
        await flushAsync();
        const afterState = collectWorkspaceState(loadedWorkspace);
        const afterConfigs = generateExecutionConfigs(loadedWorkspace);

        return { beforeState, afterState, beforeConfigs, afterConfigs, loadedWorkspace };
    };

    const createTradeoptionsBlock = workspace => workspace.newBlock('trade_definition_tradeoptions');

    const configureMode = (block, mode, hedgeMode = 'standard') => {
        block.pendingPredictionMode_ = mode;
        block.pendingHedgeMode_ = hedgeMode;
        block.createPredictionInput([1]);
    };

    const addSiblingCondition = condition => {
        const sibling = condition.workspace.newBlock('default_bot_strategy_condition');
        sibling.initSvg();
        const next = condition.getNextBlock();
        if (next) condition.nextConnection?.disconnect();
        condition.nextConnection?.connect(sibling.previousConnection);
        if (next) sibling.nextConnection?.connect(next.previousConnection);
        sibling.setFieldValue('digits', 'SOURCE');
        sibling.updateVisibleFields?.();
        return sibling;
    };

    const addSiblingAction = action => {
        const sibling = action.workspace.newBlock('default_bot_strategy_action');
        sibling.initSvg();
        const next = action.getNextBlock();
        if (next) action.nextConnection?.disconnect();
        action.nextConnection?.connect(sibling.previousConnection);
        if (next) sibling.nextConnection?.connect(next.previousConnection);
        sibling.setFieldValue('CALL', 'CONTRACT');
        sibling.updateVisibleFields?.();
        return sibling;
    };

    it('preserves a strategy builder bot with entry conditions, chained trade actions and confirmations', async () => {
        const { beforeState, afterState, beforeConfigs, afterConfigs } = await expectRoundTripPreserves(workspace => {
            const block = createTradeoptionsBlock(workspace);
            configureMode(block, 'strategy_builder');
            block.setFieldValue('FALSE', 'STRATEGY_CHECK_CONDITIONS_EACH_TRADE');
            block.setFieldValue('TRUE', 'STRATEGY_RECOVER_FIRST_ENABLED');
            block.setFieldValue('TRUE', 'DEFAULT_AUTO_MARKET_MONITOR_ENABLED');

            const path = block.getInputTargetBlock('DEFAULT_STRATEGY_PATHS');
            const condition = path.getInputTargetBlock('CONDITIONS');
            condition.setFieldValue('digits', 'SOURCE');
            condition.updateVisibleFields?.();
            condition.setFieldValue('even', 'DIGIT_OPERATOR');
            condition.setFieldValue('breakout', 'CONFIRMATION_MODE');
            condition.updateVisibleFields?.();
            condition.setFieldValue('7', 'BREAKOUT_LANDING_VALUE');
            condition.setFieldValue('equal', 'BREAKOUT_LANDING');
            condition.updateVisibleFields?.();

            const action = path.getInputTargetBlock('ACTIONS');
            action.setFieldValue('CALL', 'CONTRACT');
            const secondAction = addSiblingAction(action);
            secondAction.setFieldValue('PUT', 'CONTRACT');
            // A chained action can only reference a PREVIOUS action; the engine
            // caps the field to the previous action's number (series 1→2→3).
            secondAction.setFieldValue('1', 'ACTIVATE_AFTER_ACTION');
            secondAction.setFieldValue('win', 'ACTIVATE_ON_RESULT');
            secondAction.setFieldValue('goto', 'ON_WIN_ROUTE');
            secondAction.setFieldValue('2', 'ON_WIN_TARGET');

            const secondCondition = addSiblingCondition(condition);
            secondCondition.setFieldValue('within_group', 'DIGIT_OPERATOR');
            secondCondition.setFieldValue('1,2,3', 'DIGIT_GROUP_VALUE');
        });
        await flushAsync();

        expect(afterState.topBlockCount).toBe(beforeState.topBlockCount);
        expect(afterState.topBlockTypes).toEqual(beforeState.topBlockTypes);
        expect(afterState.tradeoptions).toEqual(beforeState.tradeoptions);
        expect(afterState.paths).toEqual(beforeState.paths);
        expect(afterConfigs).toEqual(beforeConfigs);
        expect(beforeConfigs.defaultStrategyConfig.paths).toHaveLength(1);
        expect(beforeConfigs.defaultStrategyConfig.paths[0].actions).toHaveLength(2);
        // Action #2 chained to action #1: the serialized reference is 0-indexed.
        expect(beforeConfigs.defaultStrategyConfig.paths[0].actions[1].activateAfterAction).toBe(0);
        expect(beforeConfigs.defaultStrategyConfig.paths[0].conditions[0].digitOperator).toBe('even');
        expect(beforeConfigs.defaultStrategyConfig.paths[0].conditions[0].confirmation.mode).toBe('breakout');
    });

    it('preserves a hedging bot with custom legs, entry conditions and toggles', async () => {
        const { beforeState, afterState, beforeConfigs, afterConfigs } = await expectRoundTripPreserves(workspace => {
            const block = createTradeoptionsBlock(workspace);
            configureMode(block, 'hedging', 'custom');
            block.setFieldValue('FALSE', 'HEDGE_CHECK_CONDITIONS_EACH_TRADE');
            block.setFieldValue('TRUE', 'HEDGE_RECOVER_FIRST_ENABLED');
            block.setFieldValue('TRUE', 'HEDGE_AUTO_MARKET_MONITOR_ENABLED');
            block.setFieldValue('last_digit_equals', 'HEDGE_ENTRY_TRIGGER_MODE');
            block.setFieldValue('7', 'HEDGE_ENTRY_DIGIT_VALUE');
            block.addCustomHedgeLeg();
            const thirdLeg = block.getField('HEDGE_LEG_2_CONTRACT');
            if (thirdLeg) thirdLeg.setValue('DIGITOVER');
        });
        await flushAsync();

        expect(afterState.tradeoptions).toEqual(beforeState.tradeoptions);
        expect(afterConfigs).toEqual(beforeConfigs);
        expect(beforeConfigs.defaultExecutionConfig.predictionMode).toBe('hedging');
    });

    it('preserves a synchronized entry bot with custom interval and sniper window', async () => {
        const { beforeState, afterState, beforeConfigs, afterConfigs } = await expectRoundTripPreserves(workspace => {
            const block = createTradeoptionsBlock(workspace);
            configureMode(block, 'synchronized');
            block.setFieldValue('CUSTOM', 'SYNCHRONIZED_ENTRY_TIMEFRAME');
            block.updateSynchronizedEntryFields('CUSTOM');
            block.setFieldValue('90', 'SYNCHRONIZED_ENTRY_CUSTOM_SECONDS');
            block.setFieldValue('TRUE', 'SYNCHRONIZED_SNIPER_ENABLED');
            block.setFieldValue('ending', 'SYNCHRONIZED_SNIPER_TIMING');
            block.updateSynchronizedSniperFields('TRUE', 'ending');
            block.setFieldValue('7', 'SYNCHRONIZED_SNIPER_VALUE');
            block.setFieldValue('FALSE', 'SYNCHRONIZED_CHECK_CONDITIONS_EACH_TRADE');
            block.setFieldValue('TRUE', 'SYNCHRONIZED_RECOVER_FIRST_ENABLED');
            block.setFieldValue('TRUE', 'DEFAULT_AUTO_MARKET_MONITOR_ENABLED');
        });
        await flushAsync();

        expect(afterState.tradeoptions).toEqual(beforeState.tradeoptions);
        expect(afterConfigs).toEqual(beforeConfigs);
        expect(beforeConfigs.synchronizedEntryConfig.customInterval).toBe(90);
        expect(beforeConfigs.synchronizedEntryConfig.sniperWindow.value).toBe(7);
    });

    it('preserves a normal trade bot', async () => {
        const { beforeState, afterState, beforeConfigs, afterConfigs } = await expectRoundTripPreserves(workspace => {
            const block = createTradeoptionsBlock(workspace);
            configureMode(block, 'normal');
        });
        await flushAsync();

        expect(afterState.tradeoptions).toEqual(beforeState.tradeoptions);
        expect(afterConfigs).toEqual(beforeConfigs);
        expect(beforeConfigs.defaultExecutionConfig.predictionMode).toBe('normal');
    });

    it('preserves an advanced synchronized bot tree', async () => {
        const { beforeState, afterState, beforeConfigs, afterConfigs } = await expectRoundTripPreserves(workspace => {
            const block = createTradeoptionsBlock(workspace);
            configureMode(block, 'advanced_synchronized');
            block.setFieldValue('FALSE', 'ADVANCED_SYNCHRONIZED_CHECK_CONDITIONS_EACH_TRADE');
            const path = block.getInputTargetBlock('ADVANCED_SYNCHRONIZED_PATHS');
            const condition = path.getInputTargetBlock('CONDITIONS');
            condition.setFieldValue('percentage', 'SOURCE');
            condition.updateVisibleFields?.();
            condition.setFieldValue('least_2', 'PERCENTAGE_RANK');
            condition.setFieldValue('below', 'PERCENTAGE_TEST');
            condition.updateVisibleFields?.();
            condition.setFieldValue('breakout_reappearance', 'CONFIRMATION_MODE');
            condition.updateVisibleFields?.();
        });
        await flushAsync();

        expect(afterState.topBlockCount).toBe(beforeState.topBlockCount);
        expect(afterState.advancedPaths).toEqual(beforeState.advancedPaths);
        expect(afterState.tradeoptions).toEqual(beforeState.tradeoptions);
        expect(afterConfigs).toEqual(beforeConfigs);
        expect(beforeConfigs.defaultStrategyConfig.paths[0].conditions[0].percentageRank).toBe('least_2');
        expect(beforeConfigs.defaultStrategyConfig.paths[0].conditions[0].confirmation.mode).toBe(
            'breakout_reappearance'
        );
    });
});
