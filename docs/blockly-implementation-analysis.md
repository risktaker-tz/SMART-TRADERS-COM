# Blockly Implementation Analysis & Architecture Guide

**Document Version:** 1.0  
**Date:** November 5, 2025  
**Author:** System Analysis  
**Target:** Development Team & Future Contributors

## Table of Contents
1. [Overview](#overview)
2. [Architecture Analysis](#architecture-analysis)
3. [Directory Structure](#directory-structure)
4. [Block Development Guide](#block-development-guide)
5. [Component Analysis](#component-analysis)
6. [Integration Points](#integration-points)
7. [Configuration System](#configuration-system)
8. [State Management](#state-management)
9. [Code Generation Process](#code-generation-process)
10. [Customization Guidelines](#customization-guidelines)
11. [Best Practices](#best-practices)
12. [Troubleshooting](#troubleshooting)

---

## Overview

This repository implements a sophisticated trading bot builder using **Google Blockly v10**, integrated with Deriv's trading infrastructure. The system provides a visual programming interface for creating automated trading strategies through drag-and-drop blocks.

### Key Features
- **Visual Programming**: Drag-and-drop interface for creating trading logic
- **Real-time Integration**: Live market data and trading execution
- **Advanced Blocks**: Custom trading-specific blocks (indicators, conditions, etc.)
- **Multi-language Support**: Internationalization with `@deriv-com/translations`
- **Code Generation**: Converts visual blocks to executable JavaScript
- **Help System**: Contextual help and examples for each block

---

## Architecture Analysis

### Core Components

```
┌─────────────────────────────────────────────────────────────┐
│                     DBOT ARCHITECTURE                       │
├─────────────────────────────────────────────────────────────┤
│  Frontend (React/TypeScript)                               │
│  ├── Toolbox (Block Categories & Search)                   │
│  ├── Workspace (Visual Editor)                             │
│  ├── Flyout (Block Preview & Help)                         │
│  └── Stores (State Management)                             │
├─────────────────────────────────────────────────────────────┤
│  Blockly Engine (Google Blockly v10)                       │
│  ├── Block Definitions                                     │
│  ├── JavaScript Generators                                 │
│  ├── Workspace Management                                  │
│  └── Event Handling                                        │
├─────────────────────────────────────────────────────────────┤
│  Bot Skeleton (Trading Logic)                              │
│  ├── Trade Engine                                          │
│  ├── API Integration                                       │
│  ├── Indicators & Analysis                                 │
│  └── Risk Management                                       │
├─────────────────────────────────────────────────────────────┤
│  External Services                                          │
│  ├── Deriv API                                            │
│  ├── Market Data Feeds                                     │
│  └── Account Management                                     │
└─────────────────────────────────────────────────────────────┘
```

### Technology Stack
- **Frontend**: React 18+ with TypeScript
- **State Management**: MobX
- **UI Framework**: Deriv UI Components + Custom Components
- **Build System**: Rsbuild (Rspack-based)
- **Testing**: Jest + React Testing Library
- **Internationalization**: `@deriv-com/translations`

---

## Directory Structure

### Primary Locations

```
src/
├── components/                     # UI Components
│   ├── blockly-loading/           # Loading states
│   ├── flyout/                    # Block preview & help
│   │   ├── flyout-block-group.tsx
│   │   └── flyout-block.tsx
│   └── shared_ui/                 # Reusable components
├── external/bot-skeleton/         # Core Blockly Implementation
│   ├── constants/                 # Configuration & constants
│   │   ├── config.ts             # Trading config, currencies, etc.
│   │   ├── messages.ts           # System messages
│   │   └── save-type.ts          # Workspace save types
│   ├── scratch/                   # Blockly core files
│   │   ├── blocks/               # **BLOCK DEFINITIONS**
│   │   │   ├── Advanced/         # Functions, Lists, Loops, Variables
│   │   │   ├── Binary/           # Trading-specific blocks
│   │   │   │   ├── After Purchase/
│   │   │   │   ├── Before Purchase/
│   │   │   │   ├── During Purchase/
│   │   │   │   ├── Indicators/
│   │   │   │   ├── Tick Analysis/
│   │   │   │   ├── Tools/
│   │   │   │   │   ├── Candle/
│   │   │   │   │   ├── Misc/
│   │   │   │   │   └── Time/
│   │   │   │   └── Trade Definition/
│   │   │   ├── Logic/
│   │   │   ├── Math/
│   │   │   ├── Text/
│   │   │   ├── images.js         # Block icons/images
│   │   │   └── index.js          # Block loader
│   │   ├── hooks/                # Blockly customizations
│   │   │   ├── block.js          # Block behavior hooks
│   │   │   ├── colours.js        # Color definitions
│   │   │   ├── constant.js       # Categories & constants
│   │   │   └── workspace.js      # Workspace hooks
│   │   ├── utils/                # Utility functions
│   │   ├── dbot.js              # Main DBot class
│   │   └── index.js             # Entry point
│   ├── services/                 # API & Trading services
│   └── utils/                   # Helper utilities
├── pages/bot-builder/            # Bot Builder UI
│   ├── toolbox/                 # **TOOLBOX IMPLEMENTATION**
│   │   ├── toolbox-items.tsx    # Block categories (XML)
│   │   ├── toolbox.tsx          # Toolbox UI component
│   │   ├── search-box.tsx       # Search functionality
│   │   └── toolbox.scss         # Styling
│   └── workspace.scss           # Workspace styling
├── stores/                      # **STATE MANAGEMENT**
│   ├── blockly-store.ts        # Main workspace state
│   ├── flyout-store.ts         # Block preview & help
│   ├── flyout-help-store.ts    # Help content management
│   └── toolbox-store.ts        # Toolbox & search logic
├── types/                       # TypeScript definitions
│   ├── blockly.types.ts        # Blockly-specific types
│   └── dbot.types.ts           # Bot-specific types
└── utils/help-content/          # Block documentation
    ├── help-content.config.ts   # Help configuration
    └── help-strings/            # Individual block help
```

### Critical Files for Development

| File | Purpose | When to Modify |
|------|---------|----------------|
| `blocks/index.js` | Loads all block definitions | Adding new block categories |
| `blocks/[Category]/index.js` | Category-specific block loader | Adding blocks to existing categories |
| `toolbox-items.tsx` | Defines toolbox structure (XML) | Adding blocks to UI |
| `hooks/constant.js` | Block categories & constants | Adding new categories |
| `hooks/colours.js` | Block color schemes | Customizing appearance |
| `config.ts` | Trading configuration | Adding new trading options |

---

## Block Development Guide

### Block Anatomy

Every block consists of two main parts:

#### 1. Block Definition
```javascript
// src/external/bot-skeleton/scratch/blocks/[Category]/my_block.js
import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../utils';

window.Blockly.Blocks.my_custom_block = {
    init() {
        this.jsonInit(this.definition());
    },
    
    definition() {
        return {
            message0: '%1 %2 %3',           // Block layout template
            args0: [                        // Input fields & dropdowns
                {
                    type: 'input_value',
                    name: 'INPUT_NAME',
                    check: 'Number',        // Type checking
                },
                {
                    type: 'field_dropdown',
                    name: 'DROPDOWN_NAME',
                    options: [
                        ['+', 'ADD'],
                        ['-', 'SUBTRACT'],
                    ],
                },
            ],
            output: 'Number',              // Output type
            inputsInline: true,            // Layout style
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Block description'),
            category: window.Blockly.Categories.Mathematical,
        };
    },
    
    meta() {                              // For search & help
        return {
            display_name: localize('My Custom Block'),
            description: localize('Detailed description for search'),
            key_words: localize('search, keywords, here'),
        };
    },
    
    customContextMenu(menu) {             // Right-click menu
        modifyContextMenu(menu);
    },
    
    onchange(event) {                     // Event handler (optional)
        // Handle block changes, validation, etc.
    },
};
```

#### 2. JavaScript Generator
```javascript
window.Blockly.JavaScript.javascriptGenerator.forBlock.my_custom_block = block => {
    // Extract field values
    const field_value = block.getFieldValue('DROPDOWN_NAME');
    
    // Extract input values with fallbacks
    const input_value = window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block, 'INPUT_NAME', 
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || '0';
    
    // Generate JavaScript code
    const code = `myFunction(${input_value}, '${field_value}')`;
    
    // Return [code, precedence] for expressions
    return [code, window.Blockly.JavaScript.javascriptGenerator.ORDER_FUNCTION_CALL];
    
    // OR return code string for statements
    // return code;
};
```

### Block Types & Shapes

#### Output Shapes
```javascript
window.Blockly.OUTPUT_SHAPE_HEXAGONAL = 1;  // Boolean values
window.Blockly.OUTPUT_SHAPE_ROUND = 2;       // Numbers, strings, objects
```

#### Input Types
```javascript
// Field types (built into block)
type: 'field_input'        // Text input
type: 'field_dropdown'     // Dropdown selection
type: 'field_checkbox'     // Boolean checkbox
type: 'field_number'       // Number input
type: 'field_angle'        // Angle selector

// Connection types (accept other blocks)
type: 'input_value'        // Single value input
type: 'input_statement'    // Statement stack
type: 'input_dummy'        // Spacer/label only
```

### Available Colors & Categories

#### Color Schemes
```javascript
window.Blockly.Colours = {
    RootBlock: {               // Main trade definition blocks
        colour: '#064e72',
        colourSecondary: '#064e72',
        colourTertiary: '#6d7278',
    },
    Base: {                    // General purpose blocks
        colour: '#e5e5e5',
        colourSecondary: '#ffffff',
        colourTertiary: '#6d7278',
    },
    Special1: { /* ... */ },   // Available for custom blocks
    Special2: { /* ... */ },
    Special3: { /* ... */ },
    Special4: { /* ... */ },
};
```

#### Block Categories
```javascript
window.Blockly.Categories = {
    Trade_Definition: 'trade_parameters',
    Before_Purchase: 'purchase_conditions',
    During_Purchase: 'sell_conditions',
    After_Purchase: 'trade_results',
    Mathematical: 'math',
    Logic: 'logic',
    Text: 'text',
    Variables: 'variables',
    Functions: 'custom_functions',
    List: 'lists',
    Indicators: 'indicators',
    Time: 'time',
    Tick_Analysis: 'technical_analysis',
    Candle: 'candle',
    Miscellaneous: 'miscellaneous',
    Loop: 'loops',
};
```

---

## Component Analysis

### Toolbox System (`src/pages/bot-builder/toolbox/`)

#### ToolboxItems Component
- **File**: `toolbox-items.tsx`
- **Purpose**: Defines the block categories and their contents in React-rendered XML
- **Key Feature**: Uses React to generate Blockly-compatible XML structure

```tsx
export const ToolboxItems = () =>
    ReactDomServer.renderToStaticMarkup(
        <Xml xmlns='http://www.w3.org/1999/xhtml' id='toolbox'>
            <Category id='math' name={localize('Math')}>
                <Block type='math_number' />
                <Block type='math_arithmetic'>
                    <Field name='OP'>ADD</Field>
                    <Value name='A'>
                        <Shadow type='math_number'>
                            <Field name='NUM'>1</Field>
                        </Shadow>
                    </Value>
                </Block>
            </Category>
        </Xml>
    );
```

#### Toolbox Component
- **File**: `toolbox.tsx`
- **Purpose**: Main UI component for the block categories sidebar
- **Features**: 
  - Category expansion/collapse
  - Search functionality
  - Mobile responsiveness

#### Search System
- **File**: `search-box.tsx`
- **Features**:
  - Real-time block search
  - Fuzzy matching on block names, descriptions, and keywords
  - Priority-based results (exact matches first)

### Flyout System (`src/components/flyout/`)

#### FlyoutBlockGroup Component
- **Purpose**: Renders individual blocks in the flyout panel
- **Features**:
  - Block preview workspace
  - Add button for dragging blocks
  - Context menu integration

#### Help System Integration
- Block-specific help content
- Example blocks and usage patterns
- Contextual tooltips and descriptions

### Store Architecture (`src/stores/`)

#### ToolboxStore
```typescript
class ToolboxStore {
    // State
    is_toolbox_open: boolean;
    sub_category_index: number[];
    toolbox_dom: HTMLElement;
    
    // Methods
    onMount(toolboxXmlString: string);     // Initialize toolbox
    onToolboxItemClick(category: HTMLElement); // Handle category selection
    getCategoryContents(category: HTMLElement); // Get blocks in category
    onSearch({ search: string });          // Search functionality
    showSearch(search_term: string);       // Filter and display results
}
```

#### FlyoutStore
```typescript
class FlyoutStore {
    // Workspace management
    initFlyout();                          // Initialize flyout panel
    initBlockWorkspace(el: HTMLElement, block: Node); // Create block preview
    setFlyoutWidth(blocks: Element[]);     // Adjust flyout size
    
    // Content management
    setContents(xml_list: Element[], search?: any); // Set flyout contents
}
```

#### BlocklyStore
```typescript
class BlocklyStore {
    // Workspace state
    file_name: string;
    workspace: BlocklyWorkspace;
    
    // File operations
    setLoading(is_loading: boolean);
    setWorkspace(workspace: BlocklyWorkspace);
}
```

---

## Integration Points

### API Integration

#### Market Data
```javascript
// contracts-for.js - Market data integration
class ContractsForService {
    getTradeTypeCategories(market, submarket, symbol);
    getTradeTypes(market, submarket, symbol, category);
    getContractTypes(trade_type);
}
```

#### Trading Engine Integration
```javascript
// Block generators connect to trading API
window.Blockly.JavaScript.javascriptGenerator.forBlock.balance = block => {
    const balanceType = block.getFieldValue('BALANCE_TYPE');
    const code = `Bot.getBalance('${balanceType}')`;
    return [code, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};
```

### Real-time Updates
- **Symbol Changes**: Automatically update available trade types
- **Market Status**: Reflect market hours and availability
- **Account Updates**: Balance, currency, and account type changes

---

## Configuration System

### Main Config (`src/external/bot-skeleton/constants/config.ts`)

```typescript
export const config = () => ({
    lists: {
        PAYOUTTYPE: [
            [localize('Stake'), 'stake'],
        ],
        CRYPTO_CURRENCIES: ['BTC', 'ETH', 'LTC', 'BCH', 'UST'],
        BALANCE_TYPE: [
            [localize('string'), 'STR'],
            [localize('number'), 'NUM'],
        ],
        NOTIFICATION_TYPE: [
            [localize('green'), 'success'],
            [localize('blue'), 'info'],
            [localize('yellow'), 'warn'],
            [localize('red'), 'error'],
        ],
        // ... more configuration options
    },
    opposites: {
        CALLPUT: [
            { CALL: localize('Rise') },
            { PUT: localize('Fall') },
        ],
        // ... contract type mappings
    },
});
```

### Help Content Configuration (`src/utils/help-content/`)

```typescript
// help-content.config.ts
export default (public_path: string) => ({
    math_arithmetic: [
        { type: 'text' },           // Text description
        { type: 'block' },          // Block preview
        { type: 'example', example_id: 'math_example' }, // Usage example
    ],
    // ... help content for all blocks
});
```

---

## State Management

### MobX Integration

The system uses MobX for reactive state management:

```typescript
// Store structure
class RootStore {
    blockly_store: BlocklyStore;
    toolbox: ToolboxStore;
    flyout: FlyoutStore;
    flyout_help: FlyoutHelpStore;
}

// Usage in components
const { toolbox, flyout } = useStore();
const { onToolboxItemClick, getCategoryContents } = toolbox;
```

### Observable Properties
- **Toolbox state**: Open/closed, selected category, search results
- **Flyout content**: Visible blocks, help content, examples
- **Workspace state**: Loading, file operations, block selection

---

## Code Generation Process

### Block to JavaScript Conversion

1. **Block Parsing**: Blockly traverses the workspace blocks
2. **Generator Calls**: Each block type calls its generator function
3. **Code Assembly**: Generators combine to create executable JavaScript
4. **Execution**: Generated code runs in the trading engine

### Example Flow
```
[Visual Blocks] → [Blockly Parser] → [JavaScript Generators] → [Trading Bot Code]

math_arithmetic block  →  "1 + 2"
variables_get block    →  "variables['my_var']"
trade_definition      →  "Bot.init(...)"
```

### Generated Code Structure
```javascript
// Example generated code
BinaryBotPrivateInit = function BinaryBotPrivateInit() {
    Bot.init(Bot.getCurrentToken(), {
        symbol: 'R_100',
        contractTypes: ['CALL', 'PUT'],
        candleInterval: '60',
        shouldRestartOnError: true,
    });
};

BinaryBotPrivateStart = function BinaryBotPrivateStart() {
    // Trading logic blocks generate code here
};
```

---

## Customization Guidelines

### Adding New Blocks

#### Step 1: Create Block Definition
```bash
# Create new block file
touch src/external/bot-skeleton/scratch/blocks/Math/my_new_block.js
```

#### Step 2: Implement Block
```javascript
// Block definition + generator (see Block Development Guide above)
```

#### Step 3: Register Block
```javascript
// In src/external/bot-skeleton/scratch/blocks/Math/index.js
import './my_new_block';
```

#### Step 4: Add to Toolbox
```tsx
// In src/pages/bot-builder/toolbox/toolbox-items.tsx
<Category name={localize('Math')} id='math'>
    <Block type='my_new_block' />
</Category>
```

#### Step 5: Add Help Content
```typescript
// In src/utils/help-content/help-strings/my_new_block.ts
export default {
    text: () => [
        localize('This block does something useful.'),
        localize('Usage instructions here.'),
    ],
};
```

### Adding New Categories

#### Step 1: Define Category Constant
```javascript
// In src/external/bot-skeleton/scratch/hooks/constant.js
window.Blockly.Categories = {
    // ... existing categories
    MyNewCategory: 'my_new_category',
};
```

#### Step 2: Create Block Directory
```bash
mkdir src/external/bot-skeleton/scratch/blocks/MyNewCategory
touch src/external/bot-skeleton/scratch/blocks/MyNewCategory/index.js
```

#### Step 3: Add to Toolbox
```tsx
// In src/pages/bot-builder/toolbox/toolbox-items.tsx
<Category id='my_new_category' name={localize('My New Category')}>
    <Block type='my_block_type' />
</Category>
```

### Customizing Block Appearance

#### Colors
```javascript
// Add new color scheme in hooks/colours.js
workspace.Colours.MyCustomColor = {
    colour: '#ff6b6b',
    colourSecondary: '#ff5252',
    colourTertiary: '#c62828',
};

// Use in block definition
colour: window.Blockly.Colours.MyCustomColor.colour,
```

#### Icons
```javascript
// Add icon to block definition
args0: [
    {
        type: 'field_image',
        src: 'path/to/icon.svg',
        width: 25,
        height: 25,
        alt: 'Icon',
    },
    // ... other args
],
```

---

## Best Practices

### Block Development
1. **Always use `localize()`** for user-facing strings
2. **Implement `meta()`** for search functionality
3. **Include error handling** in generators
4. **Use type checking** with `check` property
5. **Provide meaningful tooltips** and help content

### Code Organization
1. **Group related blocks** in directories
2. **Use consistent naming** conventions
3. **Document complex logic** in comments
4. **Follow existing patterns** for consistency

### Performance
1. **Avoid heavy computations** in block definitions
2. **Use debouncing** for search and dynamic updates
3. **Optimize workspace** rendering for mobile
4. **Cache generated code** when possible

### Internationalization
```javascript
// Good
tooltip: localize('This block adds two numbers together.'),
display_name: localize('Addition'),

// Bad
tooltip: 'This block adds two numbers together.',
display_name: 'Addition',
```

### Type Safety
```typescript
// Use proper TypeScript types
interface CustomBlockType extends BlocklyBlock {
    getCustomValue(): string;
}

// Define generator return types
const generator = (block: BlocklyBlock): [string, number] => {
    // ... implementation
    return [code, order];
};
```

---

## Troubleshooting

### Common Issues

#### Block Not Appearing in Toolbox
1. **Check registration**: Ensure block is imported in category `index.js`
2. **Verify toolbox XML**: Confirm `<Block type='...' />` entry exists
3. **Check console**: Look for JavaScript errors during loading

#### Generator Not Working
1. **Verify generator name**: Must match `forBlock.block_type_name`
2. **Check return format**: `[code, order]` for expressions, `code` for statements
3. **Test inputs**: Ensure `valueToCode()` calls have proper fallbacks

#### Search Not Finding Block
1. **Implement `meta()`**: Must return `display_name` and `description`
2. **Add keywords**: Use `key_words` property for additional search terms
3. **Check localization**: Ensure all text uses `localize()`

#### Styling Issues
1. **CSS specificity**: Blockly styles may need `!important`
2. **Mobile rendering**: Test on different screen sizes
3. **Color inheritance**: Verify color scheme application

### Debugging Tools

#### Browser DevTools
```javascript
// Access workspace
window.Blockly.derivWorkspace

// Get all blocks
window.Blockly.derivWorkspace.getAllBlocks()

// Generate code
window.Blockly.JavaScript.javascriptGenerator.workspaceToCode(window.Blockly.derivWorkspace)
```

#### Console Commands
```javascript
// Check block definition
console.log(window.Blockly.Blocks.block_type_name);

// Check generator
console.log(window.Blockly.JavaScript.javascriptGenerator.forBlock.block_type_name);

// Test block creation
const workspace = window.Blockly.derivWorkspace;
const block = workspace.newBlock('block_type_name');
```

---

## Future Considerations

### Planned Enhancements
- **Advanced Indicators**: More technical analysis blocks
- **Strategy Templates**: Pre-built strategy patterns
- **Backtesting**: Historical strategy testing
- **Advanced Risk Management**: Stop-loss, take-profit blocks

### Maintenance Tasks
- **Regular Updates**: Keep Blockly version current
- **Performance Optimization**: Workspace rendering improvements
- **Accessibility**: Screen reader and keyboard navigation
- **Mobile Experience**: Touch-optimized interactions

### Extension Points
- **Custom Renderers**: Alternative block appearances
- **Plugin System**: Third-party block integration
- **Theme System**: User-customizable color schemes
- **Advanced Serialization**: Custom workspace formats

---

## Conclusion

This Blockly implementation provides a robust foundation for visual trading bot development. The architecture is well-structured, extensible, and follows modern development practices. Key strengths include:

- **Modular Design**: Easy to extend and customize
- **TypeScript Integration**: Type safety and developer experience
- **Comprehensive Testing**: Reliable functionality
- **International Support**: Multi-language capability
- **Performance Optimized**: Smooth user experience

The system is ready for customization and enhancement while maintaining stability and usability.

---

**For additional questions or clarification on any section, please refer to the existing codebase or consult the development team.**