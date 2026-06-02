export type TBlocklyEvents = {
    type: string;
    element: string;
    group: string;
    oldValue: string;
    blockId: string;
};

// Define Blockly types for consistent usage across the application
export interface BlocklyBlock {
    type: string;
    getFieldValue: (fieldName: string) => string;
    setFieldValue: (value: string, fieldName: string) => void;
    getChildByType: (type: string) => BlocklyBlock | null;
}

export interface BlocklyWorkspace {
    getAllBlocks: () => BlocklyBlock[];
    addChangeListener: (listener: (event: BlocklyEvent) => void) => void;
    removeChangeListener: (listener: (event: BlocklyEvent) => void) => void;
    render: () => void;
    // Additional methods used in load-modal-store
    asyncClear: () => void;
    cleanUp: () => void;
    clearUndo: () => void;
    dispose: () => void;
    zoomCenter: (amount: number) => void;
    // Additional methods used in toolbox-store
    getToolboxCategoryCallback: (dynamic: string) => any;
    getVariablesOfType: (type: string) => any[];
    getButtonCallback: (callbackKey: string | null) => any;
    getGesture: () => any;
    getVariableMap: () => any;
    createPotentialVariableMap: () => void;
    // Additional properties
    cached_xml?: { main: string };
    strategy_to_load?: string;
    current_strategy_id?: string;
    RTL?: boolean;
    isFlyoutVisible?: boolean;
    horizontalLayout?: boolean;
    targetWorkspace?: BlocklyWorkspace;
    VariableMap?: any;
    options?: {
        readOnly?: boolean;
        collapse?: boolean;
        comments?: boolean;
        disable?: boolean;
        hasCategories?: boolean;
        languageTree?: HTMLElement | null;
    };
    svgBlockCanvas_?: SVGElement;
}

export interface BlocklyEvent {
    type: string;
    element?: string;
    name?: string;
    oldValue?: string;
    newValue?: string;
}

export interface BlocklyEvents {
    BlockChange: new (
        block: BlocklyBlock,
        element: string,
        name: string,
        oldValue: string,
        newValue: string
    ) => BlocklyEvent;
    fire: (event: BlocklyEvent) => void;
    setGroup: (group: string) => void;
    getGroup: () => string;
}

export interface BlocklyXml {
    domToWorkspace: (xml: Element, workspace: BlocklyWorkspace) => void;
    clearWorkspaceAndLoadFromXml: (xml: Element, workspace: BlocklyWorkspace) => void;
    textToDom: (text: string) => Element;
}

export interface BlocklyUtils {
    xml: {
        textToDom: (text: string) => Element;
    };
    idGenerator: {
        genUid: () => string;
    };
}

export interface BlocklyThemes {
    zelos_renderer?: any;
}

export interface BlocklyXmlValues {
    strategy_id?: string;
    convertedDom: Element;
    block_string?: string;
    from?: string;
    file_name?: string;
}

export interface BlocklyProcedures {
    allProcedures: (workspace: BlocklyWorkspace) => any[][];
    populateDynamicProcedures: (procedures: any) => any[];
}

export interface BlocklyDataCategory {
    search: (variables: any[]) => any[];
}

// Extend the Window interface to include Blockly types
declare global {
    interface Window {
        Blockly: {
            derivWorkspace?: BlocklyWorkspace;
            Events: BlocklyEvents;
            Xml: BlocklyXml;
            utils: BlocklyUtils;
            Themes?: BlocklyThemes;
            inject: (container: HTMLElement | null, options: any) => BlocklyWorkspace;
            getMainWorkspace: () => BlocklyWorkspace;
            xmlValues?: BlocklyXmlValues;
            Procedures: BlocklyProcedures;
            DataCategory: BlocklyDataCategory & ((workspace: BlocklyWorkspace) => any[]);
            Blocks: { [key: string]: any };
            HorizontalFlyout: any;
            VerticalFlyout: any;
            Options: any;
            browserEvents: any;
            svgResize: (workspace: BlocklyWorkspace) => void;
            Block: {
                getDimensions: (node: Element) => { width: number; height: number };
            };
        };
    }
}
