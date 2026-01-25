# Deriv Tech Stack Documentation

**Version:** 1.0  
**Last Updated:** October 2025  
**Target Audience:** Developers working on Deriv Bot Builder and related projects

---

## Table of Contents

1. [Core Technologies & Versions](#1-core-technologies--versions)
2. [Deriv UI Ecosystem](#2-deriv-ui-ecosystem)
3. [UI Component Location Guide](#3-ui-component-location-guide)
4. [Responsive Design System](#4-responsive-design-system)
5. [Dark/Light Mode Theming System](#5-darklight-mode-theming-system)
6. [Styling Architecture](#6-styling-architecture)
7. [State Management with MobX](#7-state-management-with-mobx)
8. [Modal & Dialog Patterns](#8-modal--dialog-patterns)
9. [Icon System](#9-icon-system)
10. [Brand Configuration System](#10-brand-configuration-system)
11. [Form Handling & Validation](#11-form-handling--validation)
12. [Animation & Motion](#12-animation--motion)
13. [Build Configuration](#13-build-configuration)
14. [Key Development Patterns](#14-key-development-patterns)
15. [Quick Reference Guide](#15-quick-reference-guide)
16. [Common Pitfalls & Best Practices](#16-common-pitfalls--best-practices)

---

## 1. Core Technologies & Versions

### Runtime & Languages

| Technology | Version | Purpose |
|------------|---------|---------|
| **Node.js** | 20.x | JavaScript runtime |
| **TypeScript** | 5.5.3 | Primary language (ES2020 target) |
| **JavaScript** | ES2020 | Allowed for legacy code |

### Framework & Core Libraries

| Library | Version | Purpose |
|---------|---------|---------|
| **React** | 18.2.0 | UI framework |
| **React DOM** | 18.2.0 | DOM rendering |
| **React Router DOM** | 6.25.1 | Client-side routing |

### Build & Development Tools

| Tool | Version | Purpose |
|------|---------|---------|
| **Rsbuild** | 1.0.1-beta.1 | Build tool (Rspack-based) |
| **SASS** | 1.80.4 | CSS preprocessor |
| **sass-embedded** | 1.85.1 | Fast SASS compiler |
| **Jest** | 29.7.0 | Testing framework |
| **Testing Library** | 16.0.0 | React testing utilities |

### State Management

| Library | Version | Purpose |
|---------|---------|---------|
| **MobX** | 6.12.3 | Reactive state management |
| **mobx-react-lite** | 4.0.7 | React bindings for MobX |

### TypeScript Configuration

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "jsx": "react-jsx",
    "moduleResolution": "bundler",
    "strict": true,
    "baseUrl": "./src",
    "paths": {
      "@/*": ["./*"]
    }
  }
}
```

**Key Settings:**
- **Strict mode enabled** - Full type safety
- **Path aliases** - Use `@/` for absolute imports from `src/`
- **JSX** - Modern `react-jsx` transform (no React import needed)
- **Module resolution** - Bundler mode for modern tooling

---

## 2. Deriv UI Ecosystem

### Primary UI Libraries

#### @deriv-com/ui (v1.37.1)
Core component library providing foundational UI components.

**Usage:**
```typescript
import { useDevice } from '@deriv-com/ui';

const MyComponent = () => {
  const { isDesktop, isMobile, isTablet } = useDevice();
  return <div>{isDesktop ? 'Desktop' : 'Mobile'}</div>;
};
```

#### @deriv-com/quill-ui (v1.18.1)
Main design system with ThemeProvider and styled components.

**Usage:**
```typescript
import { ThemeProvider } from '@deriv-com/quill-ui';

const App = () => (
  <ThemeProvider theme={is_dark_mode_on ? 'dark' : 'light'}>
    {/* Your app */}
  </ThemeProvider>
);
```

#### @deriv-com/quill-ui-next (v2.4.5)
Next-generation components with improved performance and DX.

#### @deriv/quill-icons (v2.2.0)
Comprehensive icon system organized by categories.

**Categories:**
- **LabelPaired** - Labeled icons for UI elements
- **Legacy** - Legacy icons for backward compatibility
- **Illustration** - Large decorative illustrations

```typescript
import { LabelPairedChartLineCaptionRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { LegacyClose1pxIcon } from '@deriv/quill-icons/Legacy';
import { DerivLightEmptyCardboardBoxIcon } from '@deriv/quill-icons/Illustration';
```

#### @deriv-com/derivatives-charts (v1.1.3)
Trading chart components powered by SmartCharts.

**Setup:**
```typescript
import { setSmartChartsPublicPath } from '@deriv-com/derivatives-charts';

setSmartChartsPublicPath(getUrlBase('/js/smartcharts/'));
```

### Supporting Libraries

#### @deriv-com/translations (v1.3.9)
Internationalization system with Crowdin integration.

**Usage:**
```typescript
import { localize, Localize } from '@deriv-com/translations';

// Function usage
const text = localize('Welcome to Deriv');

// Component usage
<Localize i18n_default_text="Welcome to Deriv" />
```

#### @deriv-com/analytics (v1.31.5)
Rudderstack-based analytics tracking.

**Usage:**
```typescript
import { Analytics } from '@deriv-com/analytics';

Analytics.trackEvent('button_clicked', {
  button_name: 'start_bot',
  location: 'dashboard'
});
```

#### @deriv-com/auth-client (v1.5.1)
OAuth2 authentication client for Deriv ecosystem.

### Where to Get UI Components

1. **Local Shared UI** - `src/components/shared_ui/`
2. **Deriv Components** - `@deriv-com/ui` package
3. **Quill UI** - `@deriv-com/quill-ui` and `@deriv-com/quill-ui-next`
4. **Reference Implementation** - `deriv-app-master/packages/components/src/components/`

---

## 3. UI Component Location Guide

### Shared UI Components (`src/components/shared_ui/`)

#### Layout Components

| Component | Path | Purpose |
|-----------|------|---------|
| **Modal** | `shared_ui/modal/` | Full-featured modal with portal rendering |
| **Dialog** | `shared_ui/dialog/` | Confirmation dialogs with buttons |
| **Drawer** | `shared_ui/drawer/` | Slide-out panel component |
| **MobileDialog** | `shared_ui/mobile-dialog/` | Full-screen mobile modal |
| **MobileFullPageModal** | `shared_ui/mobile-full-page-modal/` | Page-level mobile modal |
| **PageOverlay** | `shared_ui/page-overlay/` | Full-page overlay |
| **DesktopWrapper** | `shared_ui/desktop-wrapper/` | Show content only on desktop |
| **MobileWrapper** | `shared_ui/mobile-wrapper/` | Show content only on mobile |
| **Div100VH** | `shared_ui/div100vh-container/` | Full viewport height container |

#### Form Components

| Component | Path | Purpose |
|-----------|------|---------|
| **Input** | `shared_ui/input/` | Text input field |
| **InputField** | `shared_ui/input-field/` | Input with increment buttons |
| **Checkbox** | `shared_ui/checkbox/` | Checkbox input |
| **RadioGroup** | `shared_ui/radio-group/` | Radio button group |
| **Autocomplete** | `shared_ui/autocomplete/` | Autocomplete input |
| **SelectNative** | `shared_ui/select-native/` | Native select dropdown |
| **InputWithCheckbox** | `shared_ui/input-wth-checkbox/` | Combined input + checkbox |
| **Field** | `shared_ui/field/` | Form field wrapper |

#### Data Display Components

| Component | Path | Purpose |
|-----------|------|---------|
| **DataList** | `shared_ui/data-list/` | Virtualized data list |
| **Text** | `shared_ui/text/` | Typography component |
| **Money** | `shared_ui/money/` | Currency display |
| **Badge** | `shared_ui/badge/` | Status badge |
| **CurrencyBadge** | `shared_ui/currency-badge/` | Currency icon badge |
| **ContractCard** | `shared_ui/contract-card/` | Trading contract card |
| **WalletIcon** | `shared_ui/wallet-icon/` | Wallet icon display |

#### Feedback Components

| Component | Path | Purpose |
|-----------|------|---------|
| **Loading** | `shared_ui/loading/` | Loading spinner |
| **CircularProgress** | `shared_ui/circular-progress/` | Circular progress indicator |
| **ProgressBar** | `shared_ui/progress-bar-tracker/` | Linear progress bar |
| **ProgressSlider** | `shared_ui/progress-slider/` | Progress slider (desktop) |
| **ProgressSliderMobile** | `shared_ui/progress-slider-mobile/` | Progress slider (mobile) |
| **TickProgress** | `shared_ui/tick-progress/` | Tick-based progress |
| **Tooltip** | `shared_ui/tooltip/` | Hover tooltip |
| **Popover** | `shared_ui/popover/` | Popover component |

#### Navigation Components

| Component | Path | Purpose |
|-----------|------|---------|
| **Tabs** | `shared_ui/tabs/` | Tab navigation |
| **Accordion** | `shared_ui/accordion/` | Expandable accordion |
| **ExpansionPanel** | `shared_ui/expansion-panel/` | Collapsible panel |
| **DropdownList** | `shared_ui/dropdown-list/` | Dropdown menu |

#### Container Components

| Component | Path | Purpose |
|-----------|------|---------|
| **ThemedScrollbars** | `shared_ui/themed-scrollbars/` | Custom styled scrollbars |
| **FadeWrapper** | `shared_ui/fade-wrapper/` | Fade animation wrapper |

#### Utility Components

| Component | Path | Purpose |
|-----------|------|---------|
| **Button** | `shared_ui/button/` | Button component |
| **Icon** | `shared_ui/icon/` | Icon wrapper |
| **Counter** | `shared_ui/counter/` | Counter display |
| **RemainingTime** | `shared_ui/remaining-time/` | Countdown timer |
| **ToggleSwitch** | `shared_ui/toggle-switch/` | Toggle switch |
| **StaticUrl** | `shared_ui/static-url/` | Static URL link |
| **OpenLivechatLink** | `shared_ui/open-livechat-link/` | Live chat trigger |

### Layout Components (`src/components/layout/`)

#### Header Components

```
layout/header/
├── header.tsx                    # Main header component
├── account-switcher.tsx          # Account switching functionality
├── account-info-wrapper.tsx      # Account info container
├── menu-items/                   # Navigation menu items
├── mobile-menu/                  # Mobile menu drawer
└── custom-notifications/         # Header notifications
```

#### Footer Components

```
layout/footer/
├── index.tsx                     # Main footer component
├── ChangeTheme.tsx               # Theme toggle button
├── NetworkStatus.tsx             # Connection status indicator
├── ServerTime.tsx                # Server time display
├── LanguageSettings.tsx          # Language selector
├── Endpoint.tsx                  # API endpoint selector
└── FullScreen.tsx                # Fullscreen toggle
```

### Official Deriv Components Reference

For additional components, reference the official Deriv component library:

**Location:** `deriv-app-master/packages/components/src/components/`

**Notable Components:**
- **Wizard** - Multi-step wizard flow
- **Calendar** - Date calendar picker
- **DatePicker** - Date selection component
- **DataTable** - Advanced data table
- **VerticalTab** - Vertical tab navigation
- **Carousel** - Image/content carousel
- **Card** - Card container
- **VideoPlayer** - Video playback component
- **WalletCard** - Wallet display card
- **CfdCompareAccountsCarousel** - Account comparison carousel

---

## 4. Responsive Design System

### Breakpoint System

Deriv uses a mobile-first responsive design approach with standardized breakpoints.

#### SCSS Variables

**File:** `src/components/shared/styles/_devices.scss`

```scss
// Primary breakpoints
$mobile-width: 320px;
$tablet-width: 768px;
$desktop-width: 1024px;

// Specific breakpoints
$max-mobile-width: 767px;
$min-desktop-width: 1025px;
```

#### Breakpoint Ranges

| Device | Width Range | Variable |
|--------|------------|----------|
| **Mobile** | 320px - 767px | `$max-mobile-width: 767px` |
| **Tablet** | 768px - 1024px | `$tablet-width: 768px` |
| **Desktop** | 1025px+ | `$min-desktop-width: 1025px` |

### SCSS Mixins

#### Basic Device Mixins

```scss
// Mobile devices only (320px - 767px)
@include mobile {
  // Mobile styles
}

// Tablet devices only (768px - 1023px)
@include tablet {
  // Tablet styles
}

// Desktop devices only (1024px+)
@include desktop {
  // Desktop styles
}
```

#### Range-Based Mixins

```scss
// Mobile screens (max-width: 767px)
@include mobile-screen {
  // Mobile-specific styles
}

// Tablet screens (768px - 1024px)
@include tablet-screen {
  // Tablet-specific styles
}

// Desktop screens (min-width: 1025px)
@include desktop-screen {
  // Desktop-specific styles
}
```

#### Combination Mixins

```scss
// Mobile or tablet (max-width: 1024px)
@include mobile-or-tablet-screen {
  // Styles for non-desktop devices
}

// Tablet or desktop (min-width: 768px)
@include tablet-or-desktop-screen {
  // Styles for non-mobile devices
}
```

#### Orientation & Special Mixins

```scss
// Mobile landscape orientation
@include mobile-landscape {
  // Landscape-specific styles
}

// Tablet portrait orientation
@include tablet-portrait-screen {
  // Portrait tablet styles
}

// Touch devices (pointer: coarse)
@include touch-device {
  // Touch-optimized styles
}
```

### JavaScript/TypeScript: useDevice Hook

**Source:** `@deriv-com/ui` and `deriv-app-master/packages/components/src/hooks/use-device.ts`

```typescript
import { useDevice } from '@deriv-com/ui';

const MyComponent = () => {
  const { isDesktop, isMobile, isTablet } = useDevice();

  return (
    <div>
      {isDesktop && <DesktopView />}
      {isMobile && <MobileView />}
      {isTablet && <TabletView />}
    </div>
  );
};
```

**Breakpoint Logic:**
```typescript
// Implementation reference
const { width } = useWindowSize();
const isMobile = width > 0 && width <= 767;
const isTablet = width > 767 && width <= 1024;
const isDesktop = width > 1024;
```

### Responsive Wrapper Components

#### Desktop-Only Content

```typescript
import DesktopWrapper from '@/components/shared_ui/desktop-wrapper';

<DesktopWrapper>
  <ComplexTable /> {/* Only rendered on desktop */}
</DesktopWrapper>
```

#### Mobile-Only Content

```typescript
import MobileWrapper from '@/components/shared_ui/mobile-wrapper';

<MobileWrapper>
  <MobileMenu /> {/* Only rendered on mobile */}
</MobileWrapper>
```

### Responsive Design Best Practices

1. **Mobile-First Approach** - Start with mobile styles, then enhance for larger screens
2. **Use Wrapper Components** - Prefer `<MobileWrapper>` and `<DesktopWrapper>` for conditional rendering
3. **Consistent Breakpoints** - Always use the defined SCSS mixins and `useDevice` hook
4. **Touch-Friendly** - Use `@include touch-device` for touch-specific interactions
5. **Test All Breakpoints** - Verify layouts at 320px, 768px, 1024px, and 1280px

### Example: Responsive Component

```typescript
import { useDevice } from '@deriv-com/ui';
import DesktopWrapper from '@/components/shared_ui/desktop-wrapper';
import MobileWrapper from '@/components/shared_ui/mobile-wrapper';

const ResponsiveComponent = () => {
  const { isDesktop } = useDevice();

  return (
    <div className="responsive-component">
      <DesktopWrapper>
        <div className="desktop-layout">
          <Sidebar />
          <MainContent />
        </div>
      </DesktopWrapper>

      <MobileWrapper>
        <div className="mobile-layout">
          <MobileHeader />
          <MainContent />
        </div>
      </MobileWrapper>
    </div>
  );
};
```

**SCSS:**
```scss
.responsive-component {
  padding: 16px;

  @include mobile-screen {
    padding: 8px;
  }

  @include tablet-screen {
    padding: 12px;
  }

  @include desktop-screen {
    padding: 24px;
  }
}
```

---

## 5. Dark/Light Mode Theming System

Deriv implements a comprehensive theming system that supports both dark and light modes through CSS variables and body classes.

### Theme Architecture

#### Storage & State Management

**Storage Location:** `localStorage` with key `'theme'`  
**Values:** `'dark'` or `'light'`  
**Default:** `'light'`

**MobX State:** `ui_store.is_dark_mode_on` (observable boolean)

#### Body Classes

Themes are applied via CSS classes on the `<body>` element:
- **Light Mode:** `theme--light`
- **Dark Mode:** `theme--dark`

### Theme Toggle Hook

**File:** `src/hooks/useThemeSwitcher.tsx`

```typescript
import useThemeSwitcher from '@/hooks/useThemeSwitcher';

const ThemeToggle = () => {
  const { toggleTheme, is_dark_mode_on, setDarkMode } = useThemeSwitcher();

  return (
    <button onClick={toggleTheme}>
      {is_dark_mode_on ? 'Switch to Light' : 'Switch to Dark'}
    </button>
  );
};
```

**Hook Implementation:**
```typescript
const toggleTheme = () => {
  const body = document.querySelector('body');
  if (body.classList.contains('theme--dark')) {
    localStorage.setItem('theme', 'light');
    body.classList.remove('theme--dark');
    body.classList.add('theme--light');
    setDarkMode(false);
  } else {
    localStorage.setItem('theme', 'dark');
    body.classList.remove('theme--light');
    body.classList.add('theme--dark');
    setDarkMode(true);
  }
};
```

### Theme Initialization

**File:** `src/components/layout/main-body/index.tsx`

```typescript
const MainBody = ({ children }) => {
  const current_theme = localStorage.getItem('theme') ?? 'light';

  useEffect(() => {
    const body = document.querySelector('body');
    if (current_theme === 'light') {
      body.classList.remove('theme--dark');
      body.classList.add('theme--light');
    } else {
      body.classList.remove('theme--light');
      body.classList.add('theme--dark');
    }
  }, [current_theme]);

  return <div className='main-body'>{children}</div>;
};
```

### ThemeProvider Integration

**File:** `src/app/app-content.jsx`

```typescript
import { ThemeProvider } from '@deriv-com/quill-ui';

const AppContent = () => {
  const { is_dark_mode_on } = useThemeSwitcher();

  return (
    <ThemeProvider theme={is_dark_mode_on ? 'dark' : 'light'}>
      {/* App content */}
    </ThemeProvider>
  );
};
```

### CSS Variables System

**File:** `src/components/shared/styles/_themes.scss`

#### Color Categories

##### 1. General Colors

```scss
.theme--light {
  --general-main-1: #ffffff;           // Primary background
  --general-main-2: #ffffff;           // Secondary background
  --general-main-3: #c2c2c2;           // Tertiary background
  --general-section-1: #f2f3f4;        // Section background
  --general-disabled: #d6dadb;         // Disabled state
  --general-hover: #e6e9e9;            // Hover state
  --general-active: #b0b3b3;           // Active state
}

.theme--dark {
  --general-main-1: #0e0e0e;           // Primary background
  --general-main-2: #1f1f1f;           // Secondary background
  --general-main-3: #242424;           // Tertiary background
  --general-section-1: #1f1f1f;        // Section background
  --general-disabled: #242424;         // Disabled state
  --general-hover: #323738;            // Hover state
  --general-active: #3e3e3e;           // Active state
}
```

##### 2. Text Colors

```scss
.theme--light {
  --text-prominent: #333333;           // Primary text
  --text-general: #999999;             // Secondary text
  --text-less-prominent: #c2c2c2;      // Tertiary text
  --text-disabled: #d6dadb;            // Disabled text
  --text-profit-success: #4bb4b3;      // Profit/success
  --text-loss-danger: #ec3f3f;         // Loss/danger
  --text-colored-background: #ffffff;  // Text on colored bg
}

.theme--dark {
  --text-prominent: #ffffff;           // Primary text
  --text-general: #999999;             // Secondary text
  --text-less-prominent: #6e6e6e;      // Tertiary text
  --text-disabled: #3e3e3e;            // Disabled text
  --text-profit-success: #00a79e;      // Profit/success
  --text-loss-danger: #ff444f;         // Loss/danger
  --text-colored-background: #ffffff;  // Text on colored bg
}
```

##### 3. Button Colors

```scss
.theme--light {
  --button-primary-default: #ff444f;   // Primary button
  --button-secondary-default: #c2c2c2; // Secondary button
  --button-tertiary-default: transparent;
  --button-primary-hover: #eb3e48;
  --button-secondary-hover: rgba(51, 51, 51, 0.08);
}

.theme--dark {
  --button-primary-default: #ff444f;   // Primary button
  --button-secondary-default: #6e6e6e; // Secondary button
  --button-tertiary-default: transparent;
  --button-primary-hover: #eb3e48;
  --button-secondary-hover: rgba(255, 255, 255, 0.16);
}
```

##### 4. Border Colors

```scss
.theme--light {
  --border-normal: #b0b3b3;            // Default border
  --border-hover: #c2c2c2;             // Hover border
  --border-active: #85acb0;            // Active border (brand)
  --border-disabled: #d6dadb;          // Disabled border
}

.theme--dark {
  --border-normal: #3e3e3e;            // Default border
  --border-hover: #6e6e6e;             // Hover border
  --border-active: #85acb0;            // Active border (brand)
  --border-disabled: #242424;          // Disabled border
}
```

##### 5. Status Colors

```scss
.theme--light, .theme--dark {
  --status-success: #4bb4b3;           // Success state
  --status-danger: #ec3f3f;            // Error/danger state
  --status-warning: #ffad3a;           // Warning state
  --status-info: #377cfc;              // Info state
}
```

##### 6. Brand Colors

```scss
:root {
  // From brand.config.json
  --brand-primary: #ff444f;
  --brand-secondary: #85acb0;
  --brand-tertiary: #2a3052;
  --brand-success: #4bb4b3;
  --brand-danger: #cc2e3d;
  --brand-warning: #ffad3a;
  --brand-info: #377cfc;
  --brand-neutral: #999999;
}
```

### Using Theme Variables

#### In SCSS

```scss
.my-component {
  background: var(--general-main-1);
  color: var(--text-prominent);
  border: 1px solid var(--border-normal);

  &:hover {
    background: var(--general-hover);
    border-color: var(--border-hover);
  }

  &.success {
    color: var(--status-success);
  }
}
```

#### With Icons

```scss
// Theme-aware icon fill
.icon-general-fill-path {
  path {
    fill: var(--text-general);
  }
}
```

```typescript
<LegacyClose1pxIcon
  fill='var(--text-general)'
  className='icon-general-fill-path'
/>
```

### Best Practices

1. **Always Use CSS Variables** - Never hardcode colors
2. **Test Both Themes** - Verify UI in both dark and light modes
3. **Semantic Naming** - Use semantic variables (e.g., `--text-prominent`) not color names
4. **Brand Colors** - Use brand variables for primary actions and branding
5. **Accessibility** - Ensure sufficient contrast in both themes
6. **Consistent States** - Use state variables (`--general-hover`, `--general-active`)

### Theme Decision Tree

```
Need to style a component?
├─ Is it text?
│  ├─ Primary text → --text-prominent
│  ├─ Secondary text → --text-general
│  └─ Disabled text → --text-disabled
├─ Is it a background?
│  ├─ Main background → --general-main-1
│  ├─ Section background → --general-section-1
│  └─ Hover background → --general-hover
├─ Is it a border?
│  ├─ Default → --border-normal
│  ├─ Hover → --border-hover
│  └─ Active → --border-active
├─ Is it a status indicator?
│  ├─ Success → --status-success
│  ├─ Error → --status-danger
│  ├─ Warning → --status-warning
│  └─ Info → --status-info
└─ Is it brand-related?
   └─ Use → --brand-primary/secondary/tertiary
```

---

## 6. Styling Architecture

### CSS Preprocessor

**Tool:** SASS/SCSS with embedded compiler  
**Version:** SASS 1.80.4, sass-embedded 1.85.1

### File Organization

```
src/
├── styles/
│   └── index.scss                 # Global styles entry
├── components/
│   └── shared/
│       └── styles/
│           ├── _themes.scss       # Theme variables
│           ├── _constants.scss    # Color constants
│           ├── _devices.scss      # Responsive mixins
│           └── _mixins.scss       # Utility mixins
```

### Global Styles

**File:** `src/styles/index.scss`

```scss
@use 'components/shared/styles/themes' as *;
@import 'https://fonts.googleapis.com/css?family=IBM+Plex+Sans:300,400,500,700&display=swap&subset=cyrillic,cyrillic-ext,latin-ext,vietnamese';

body {
  font-family: 'IBM Plex Sans', sans-serif;
  background: var(--general-main-1);
}
```

**Key Global Settings:**
- **Font Family:** IBM Plex Sans (weights: 300, 400, 500, 700)
- **Background:** Theme-aware via CSS variable
- **Icon Utilities:** Helper classes for theme-aware icon fills

### Typography System

#### Text Size Variables

```scss
:root {
  --text-size-xxxxs: 0.8rem;  // 8px
  --text-size-xxxs: 1rem;     // 10px
  --text-size-xxs: 1.2rem;    // 12px
  --text-size-xs: 1.4rem;     // 14px
  --text-size-s: 1.6rem;      // 16px
  --text-size-xsm: 1.8rem;    // 18px
  --text-size-sm: 2rem;       // 20px
  --text-size-m: 2.4rem;      // 24px
  --text-size-l: 3.2rem;      // 32px
  --text-size-xl: 4.8rem;     // 48px
  --text-size-xxl: 6.4rem;    // 64px
}
```

#### Line Height Variables

```scss
:root {
  --text-lh-xxs: 1;
  --text-lh-xs: 1.25;
  --text-lh-s: 1.4;
  --text-lh-m: 1.5;
  --text-lh-l: 1.75;
  --text-lh-xl: 2;
  --text-lh-xxl: 2.4;
}
```

#### Font Weight Variables

```scss
:root {
  --text-weight-lighter: lighter;
  --text-weight-normal: normal;
  --text-weight-bold: bold;
  --text-weight-bolder: bolder;
}
```

### Component Styling Pattern

#### Co-located Styles

Each component has its own `.scss` file in the same directory:

```
components/
└── my-component/
    ├── my-component.tsx
    ├── my-component.scss
    └── index.ts
```

#### BEM-like Naming Convention

```scss
// Block
.dc-modal {
  // Element
  &__container {
    // Modifier
    &--small {
      max-width: 400px;
    }
  }

  &__header {
    &__title {
      font-size: var(--text-size-m);
    }
  }
}
```

**Prefix Convention:**
- `dc-` - Deriv Component (e.g., `dc-modal`, `dc-button`)

#### Example Component Style

**File:** `src/components/my-card/my-card.scss`

```scss
@use 'components/shared/styles/devices' as *;

.my-card {
  background: var(--general-main-1);
  border: 1px solid var(--border-normal);
  border-radius: 8px;
  padding: 16px;

  &__header {
    color: var(--text-prominent);
    font-size: var(--text-size-m);
    font-weight: var(--text-weight-bold);
    margin-bottom: 12px;
  }

  &__content {
    color: var(--text-general);
    font-size: var(--text-size-s);
    line-height: var(--text-lh-m);
  }

  // Responsive adjustments
  @include mobile-screen {
    padding: 12px;

    &__header {
      font-size: var(--text-size-sm);
    }

    &__content {
      font-size: var(--text-size-xs);
    }
  }

  @include desktop-screen {
    padding: 24px;
  }

  // State modifiers
  &--disabled {
    opacity: 0.5;
    pointer-events: none;
    background: var(--general-disabled);
  }

  &--highlighted {
    border-color: var(--brand-primary);
    box-shadow: 0 2px 8px var(--shadow-menu);
  }
}
```

### Import Patterns

#### Using `@use` (Modern SASS)

```scss
// Import with namespace
@use 'components/shared/styles/themes' as *;
@use 'components/shared/styles/devices' as *;
@use 'components/shared/styles/mixins' as *;

.my-component {
  @include flex-center;

  @include mobile-screen {
    flex-direction: column;
  }
}
```

#### Import Order

1. External libraries (if any)
2. Theme variables
3. Device/responsive mixins
4. Utility mixins
5. Component-specific styles

### Utility Mixins

**File:** `src/components/shared/styles/_mixins.scss`

```scss
// Flexbox centering
@mixin flex-center($justify-content: center, $align-items: center) {
  display: flex;
  align-items: $align-items;
  justify-content: $justify-content;
}

// Right-to-left support
@mixin rtl {
  [dir='rtl'] & {
    @content;
  }
}

// Example usage
.my-component {
  @include flex-center(space-between, center);

  @include rtl {
    direction: rtl;
  }
}
```

### Best Practices

1. **Use CSS Variables** - For all colors, sizes, and theme-dependent values
2. **Co-locate Styles** - Keep `.scss` files with their components
3. **BEM Naming** - Use consistent `.dc-block__element--modifier` pattern
4. **Mobile-First** - Base styles for mobile, then use `@include desktop-screen`
5. **Semantic Variables** - Use semantic names (e.g., `--text-prominent`) not colors
6. **Responsive Mixins** - Always use predefined breakpoint mixins
7. **No Magic Numbers** - Use variables for spacing, sizes, and breakpoints
8. **Theme-Aware** - All colors should work in both light and dark modes

### Performance Considerations

1. **Avoid Deep Nesting** - Max 3-4 levels deep
2. **Scope Styles** - Use unique class names to avoid global conflicts
3. **Minimize Specificity** - Avoid overly specific selectors
4. **Use Shorthand** - Combine properties where possible
5. **Critical CSS** - Global styles loaded first

---

## 7. State Management with MobX

Deriv uses MobX for reactive state management with a centralized Root Store pattern.

### MobX Configuration

**File:** `src/main.tsx`

```typescript
import { configure } from 'mobx';

configure({ 
  enforceActions: 'observed',  // Strict mode
  isolateGlobalState: true     // Isolation for testing
});
```

**Configuration Options:**
- **enforceActions: 'observed'** - State can only be modified within actions
- **isolateGlobalState: true** - Prevents global state leaking between instances

### Root Store Architecture

**File:** `src/stores/root-store.ts`

```typescript
export default class RootStore {
  // Core stores
  public ui: UiStore;
  public client: ClientStore;
  public common: CommonStore;

  // Feature stores
  public dashboard: DashboardStore;
  public blockly_store: BlocklyStore;
  public chart_store: ChartStore;
  public transactions: TransactionsStore;
  public journal: JournalStore;
  public run_panel: RunPanelStore;

  // Modal stores
  public load_modal: LoadModalStore;
  public save_modal: SaveModalStore;
  public flyout: FlyoutStore;
  public flyout_help: FlyoutHelpStore;

  // Utility stores
  public toolbar: ToolbarStore;
  public toolbox: ToolboxStore;
  public quick_strategy: QuickStrategyStore;
  public summary_card: SummaryCardStore;
  public google_drive: GoogleDriveStore;
  public data_collection_store: DataCollectionStore;

  constructor(dbot) {
    this.dbot = dbot;
    
    // Initialize core stores first
    this.ui = new UiStore();
    this.client = new ClientStore();
    this.common = new CommonStore();

    // Then feature stores with dependencies
    this.dashboard = new DashboardStore(this);
    this.blockly_store = new BlocklyStore(this);
    // ... initialize other stores
  }
}
```

### Store Categories

#### Core Stores

| Store | Purpose |
|-------|---------|
| **UiStore** | Theme, device type, modal visibility states |
| **ClientStore** | User authentication, account data, balance |
| **CommonStore** | Shared app state, network status |

#### Feature Stores

| Store | Purpose |
|-------|---------|
| **DashboardStore** | Dashboard tab state, strategy list |
| **BlocklyStore** | Bot builder workspace, blocks state |
| **ChartStore** | Chart configuration, granularity |
| **TransactionsStore** | Trade transactions, filtering |
| **JournalStore** | Trading journal entries, filters |
| **RunPanelStore** | Bot execution, run/stop controls |

#### Modal Stores

| Store | Purpose |
|-------|---------|
| **LoadModalStore** | Load strategy modal state |
| **SaveModalStore** | Save strategy modal state |
| **FlyoutStore** | Blockly flyout state |

### Creating a MobX Store

```typescript
import { action, makeObservable, observable, computed } from 'mobx';

export default class MyStore {
  // Observable state
  count = 0;
  items: string[] = [];
  is_loading = false;

  constructor() {
    makeObservable(this, {
      // Observables
      count: observable,
      items: observable,
      is_loading: observable,

      // Actions
      increment: action.bound,
      addItem: action.bound,
      setLoading: action.bound,

      // Computed values
      doubleCount: computed,
      itemsCount: computed,
    });
  }

  // Actions (methods that modify state)
  increment = () => {
    this.count += 1;
  };

  addItem = (item: string) => {
    this.items.push(item);
  };

  setLoading = (value: boolean) => {
    this.is_loading = value;
  };

  // Computed values (derived state)
  get doubleCount() {
    return this.count * 2;
  }

  get itemsCount() {
    return this.items.length;
  }
}
```

### Accessing Stores in Components

#### useStore Hook

**File:** `src/hooks/useStore.tsx`

```typescript
import { useStore } from '@/hooks/useStore';
import { observer } from 'mobx-react-lite';

const MyComponent = observer(() => {
  const { ui, client, dashboard } = useStore();

  return (
    <div>
      <p>Theme: {ui.is_dark_mode_on ? 'Dark' : 'Light'}</p>
      <p>User: {client.email}</p>
      <p>Strategies: {dashboard.strategies.length}</p>
    </div>
  );
});
```

#### StoreProvider Setup

**File:** `src/hooks/useStore.tsx`

```typescript
const StoreContext = createContext<RootStore | null>(null);

export const StoreProvider = ({ children }) => {
  const [store, setStore] = useState<RootStore | null>(null);

  useEffect(() => {
    const initializeStore = async () => {
      const rootStore = new RootStore(Bot);
      setStore(rootStore);
    };

    if (!store) {
      initializeStore();
    }
  }, [store]);

  return (
    <StoreContext.Provider value={store}>
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const store = useContext(StoreContext);
  if (!store) throw new Error('Store not initialized');
  return store;
};
```

### Observer Pattern

#### observer() HOC

```typescript
import { observer } from 'mobx-react-lite';

// Wrap component to make it reactive
const MyComponent = observer(() => {
  const { ui } = useStore();

  // Component automatically re-renders when ui.is_dark_mode_on changes
  return <div>{ui.is_dark_mode_on ? 'Dark' : 'Light'}</div>;
});
```

**Important:** Only components wrapped with `observer()` will reactively update when observable values change.

### Example: Complete Store Usage

```typescript
// 1. Define the store
import { action, makeObservable, observable } from 'mobx';

export default class CounterStore {
  count = 0;

  constructor() {
    makeObservable(this, {
      count: observable,
      increment: action.bound,
      decrement: action.bound,
      reset: action.bound,
    });
  }

  increment = () => {
    this.count += 1;
  };

  decrement = () => {
    this.count -= 1;
  };

  reset = () => {
    this.count = 0;
  };
}

// 2. Add to RootStore
export default class RootStore {
  public counter: CounterStore;

  constructor() {
    this.counter = new CounterStore();
  }
}

// 3. Use in component
import { observer } from 'mobx-react-lite';
import { useStore } from '@/hooks/useStore';

const Counter = observer(() => {
  const { counter } = useStore();

  return (
    <div>
      <h1>Count: {counter.count}</h1>
      <button onClick={counter.increment}>+</button>
      <button onClick={counter.decrement}>-</button>
      <button onClick={counter.reset}>Reset</button>
    </div>
  );
});
```

### Store Communication Patterns

#### 1. Parent Store References

```typescript
export default class FeatureStore {
  root_store: RootStore;

  constructor(root_store: RootStore) {
    this.root_store = root_store;
    makeObservable(this, { /* ... */ });
  }

  doSomething = () => {
    // Access other stores via root
    const { ui, client } = this.root_store;
    if (ui.is_mobile) {
      // Mobile-specific logic
    }
  };
}
```

#### 2. Computed Values for Cross-Store Data

```typescript
export default class DashboardStore {
  root_store: RootStore;

  constructor(root_store: RootStore) {
    this.root_store = root_store;
    makeObservable(this, {
      canRunStrategy: computed,
    });
  }

  get canRunStrategy() {
    const { client, run_panel } = this.root_store;
    return client.is_logged_in && !run_panel.is_running;
  }
}
```

### Best Practices

1. **Use action.bound** - Automatically binds `this` context
2. **Keep Stores Focused** - Each store should have a single responsibility
3. **Computed for Derived State** - Use `computed` for values derived from observables
4. **Observer Components** - Wrap consuming components with `observer()`
5. **Avoid Direct Mutations** - Always modify state through actions
6. **Store Initialization** - Initialize stores in constructor, not in actions
7. **Type Safety** - Use TypeScript for store definitions

### Common Pitfalls

❌ **Don't modify state outside actions:**
```typescript
// BAD
component.onClick = () => {
  store.count++; // Direct mutation!
};
```

✅ **Do use actions:**
```typescript
// GOOD
component.onClick = () => {
  store.increment(); // Via action
};
```

❌ **Don't forget observer:**
```typescript
// BAD - Won't update!
const MyComponent = () => {
  const { ui } = useStore();
  return <div>{ui.is_dark_mode_on}</div>;
};
```

✅ **Do wrap with observer:**
```typescript
// GOOD - Updates reactively
const MyComponent = observer(() => {
  const { ui } = useStore();
  return <div>{ui.is_dark_mode_on}</div>;
});
```

---

## 8. Modal & Dialog Patterns

Deriv provides two primary overlay components: **Modal** and **Dialog**, each suited for different use cases.

### Component Decision Tree

```
Need an overlay?
├─ Need custom content with full control?
│  └─ Use Modal
├─ Need a simple confirmation dialog?
│  └─ Use Dialog
├─ Mobile-specific overlay?
│  ├─ Full-screen → MobileDialog
│  └─ Page-level → MobileFullPageModal
└─ Slide-out panel?
   └─ Use Drawer
```

### Modal Component

**File:** `src/components/shared_ui/modal/modal.tsx`

#### Features

- Portal-based rendering (default: `modal_root`)
- CSSTransition animations (250ms default)
- Click-outside-to-close support
- ESC key handling
- Compound component pattern: `Modal.Body`, `Modal.Footer`
- Flexible positioning
- Custom header with title or render function

#### Basic Usage

```typescript
import Modal from '@/components/shared_ui/modal';
import { useState } from 'react';

const MyComponent = () => {
  const [is_open, setIsOpen] = useState(false);

  return (
    <>
      <button onClick={() => setIsOpen(true)}>Open Modal</button>

      <Modal
        is_open={is_open}
        toggleModal={() => setIsOpen(false)}
        title="Modal Title"
        has_close_icon
      >
        <Modal.Body>
          <p>Modal content goes here</p>
        </Modal.Body>
        <Modal.Footer>
          <button onClick={() => setIsOpen(false)}>Close</button>
        </Modal.Footer>
      </Modal>
    </>
  );
};
```

#### Advanced Usage

```typescript
<Modal
  is_open={is_open}
  toggleModal={toggleModal}
  title="Advanced Modal"
  has_close_icon={true}
  has_return_icon={false}
  onReturn={() => console.log('Return clicked')}
  is_vertical_centered={true}
  should_close_on_click_outside={true}
  width="600px"
  height="auto"
  className="custom-modal"
  portalId="modal_root"
  onMount={() => console.log('Modal mounted')}
  onUnmount={() => console.log('Modal unmounted')}
>
  <Modal.Body>
    <div className="modal-content">
      {/* Content */}
    </div>
  </Modal.Body>
  <Modal.Footer>
    <button onClick={handleCancel}>Cancel</button>
    <button onClick={handleConfirm}>Confirm</button>
  </Modal.Footer>
</Modal>
```

#### Modal Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `is_open` | boolean | required | Controls modal visibility |
| `toggleModal` | function | - | Close handler |
| `title` | string/ReactNode | - | Modal title |
| `renderTitle` | function | - | Custom title renderer |
| `header` | ReactNode | - | Custom header content |
| `has_close_icon` | boolean | true | Show close icon |
| `has_return_icon` | boolean | false | Show back arrow |
| `onReturn` | function | - | Back arrow handler |
| `is_vertical_centered` | boolean | false | Center vertically |
| `is_vertical_top` | boolean | false | Align to top |
| `is_vertical_bottom` | boolean | false | Align to bottom |
| `should_close_on_click_outside` | boolean | false | Close on outside click |
| `width` | string | 'auto' | Modal width |
| `height` | string | 'auto' | Modal height |
| `className` | string | - | Custom class name |
| `portalId` | string | 'modal_root' | Portal target element |
| `onMount` | function | - | Mount callback |
| `onUnmount` | function | - | Unmount callback |

#### Positioning

```typescript
// Center vertically
<Modal is_vertical_centered />

// Align to top
<Modal is_vertical_top />

// Align to bottom
<Modal is_vertical_bottom />
```

### Dialog Component

**File:** `src/components/shared_ui/dialog/dialog.tsx`

#### Features

- Confirmation dialog pattern
- Built-in cancel/confirm buttons
- Loading state support
- ESC key dismissal
- Optional portal rendering
- Mobile-friendly

#### Basic Usage

```typescript
import Dialog from '@/components/shared_ui/dialog';

const MyComponent = () => {
  const [is_visible, setIsVisible] = useState(false);

  const handleConfirm = () => {
    console.log('Confirmed');
    setIsVisible(false);
  };

  const handleCancel = () => {
    console.log('Cancelled');
    setIsVisible(false);
  };

  return (
    <>
      <button onClick={() => setIsVisible(true)}>Show Dialog</button>

      <Dialog
        is_visible={is_visible}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
        confirm_button_text="Confirm"
        cancel_button_text="Cancel"
        title="Confirmation"
      >
        Are you sure you want to proceed?
      </Dialog>
    </>
  );
};
```

#### Dialog Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `is_visible` | boolean | required | Controls dialog visibility |
| `onConfirm` | function | required | Confirm button handler |
| `onCancel` | function | - | Cancel button handler |
| `onClose` | function | - | Close handler |
| `confirm_button_text` | string | - | Confirm button label |
| `cancel_button_text` | string | - | Cancel button label |
| `title` | ReactNode | - | Dialog title |
| `has_close_icon` | boolean | false | Show close icon |
| `is_loading` | boolean | false | Loading state |
| `is_content_centered` | boolean | false | Center content |
| `is_mobile_full_width` | boolean | true | Full width on mobile |
| `dismissable` | boolean | true | Click outside to close |
| `portal_element_id` | string | - | Portal target element |

### Mobile Variants

#### MobileDialog

**File:** `src/components/shared_ui/mobile-dialog/mobile-dialog.tsx`

Full-screen modal optimized for mobile devices.

```typescript
import MobileDialog from '@/components/shared_ui/mobile-dialog';

<MobileDialog
  is_visible={is_visible}
  onClose={() => setIsVisible(false)}
  title="Mobile Dialog"
>
  <div>Mobile-optimized content</div>
</MobileDialog>
```

#### MobileFullPageModal

**File:** `src/components/shared_ui/mobile-full-page-modal/mobile-full-page-modal.tsx`

Page-level modal for mobile navigation flows.

```typescript
import MobileFullPageModal from '@/components/shared_ui/mobile-full-page-modal';

<MobileFullPageModal
  is_modal_open={is_open}
  page_header_text="Page Title"
  onClickClose={() => setIsOpen(false)}
>
  <div>Full page content</div>
</MobileFullPageModal>
```

### Drawer Component

**File:** `src/components/shared_ui/drawer/drawer.tsx`

Slide-out panel from left, right, top, or bottom.

```typescript
import Drawer from '@/components/shared_ui/drawer';

<Drawer
  is_open={is_open}
  toggleDrawer={() => setIsOpen(!is_open)}
  anchor="right"  // 'left' | 'right' | 'top' | 'bottom'
  width="300px"
>
  <div className="drawer-content">
    Drawer content
  </div>
</Drawer>
```

### Best Practices

#### 1. Choose the Right Component

```typescript
// ✅ Use Dialog for confirmations
<Dialog
  is_visible={show_delete_confirm}
  onConfirm={handleDelete}
  onCancel={() => setShowDeleteConfirm(false)}
  confirm_button_text="Delete"
  cancel_button_text="Cancel"
>
  Are you sure you want to delete this strategy?
</Dialog>

// ✅ Use Modal for complex forms
<Modal
  is_open={show_settings}
  toggleModal={() => setShowSettings(false)}
  title="Settings"
>
  <Modal.Body>
    <SettingsForm />
  </Modal.Body>
</Modal>

// ✅ Use MobileDialog on mobile
{isMobile ? (
  <MobileDialog {...props} />
) : (
  <Modal {...props} />
)}
```

#### 2. Portal Management

Ensure portal root exists in HTML:

```html
<!-- public/index.html -->
<div id="modal_root"></div>
<div id="popup_root"></div>
```

#### 3. Accessibility

```typescript
<Modal
  is_open={is_open}
  toggleModal={toggleModal}
  title="Accessible Modal"  // Provides h3 heading
  has_close_icon={true}     // Keyboard accessible
>
  {/* Content */}
</Modal>
```

#### 4. Responsive Modals

```typescript
import { useDevice } from '@deriv-com/ui';

const ResponsiveModal = ({ is_open, toggleModal, children }) => {
  const { isMobile } = useDevice();

  if (isMobile) {
    return (
      <MobileFullPageModal
        is_modal_open={is_open}
        onClickClose={toggleModal}
      >
        {children}
      </MobileFullPageModal>
    );
  }

  return (
    <Modal is_open={is_open} toggleModal={toggleModal}>
      <Modal.Body>{children}</Modal.Body>
    </Modal>
  );
};
```

### Common Patterns

#### Confirmation Dialog

```typescript
const DeleteConfirmation = ({ onConfirm, onCancel, item_name }) => (
  <Dialog
    is_visible={true}
    onConfirm={onConfirm}
    onCancel={onCancel}
    confirm_button_text="Delete"
    cancel_button_text="Cancel"
    title="Confirm Deletion"
    is_content_centered
  >
    <p>Are you sure you want to delete "{item_name}"?</p>
    <p>This action cannot be undone.</p>
  </Dialog>
);
```

#### Form Modal

```typescript
const FormModal = ({ is_open, onSave, onCancel }) => {
  const [form_data, setFormData] = useState({});

  return (
    <Modal
      is_open={is_open}
      toggleModal={onCancel}
      title="Edit Strategy"
      is_vertical_centered
      width="600px"
    >
      <Modal.Body>
        <form>
          <Input
            value={form_data.name}
            onChange={(e) => setFormData({ ...form_data, name: e.target.value })}
            label="Strategy Name"
          />
          {/* More form fields */}
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button onClick={onCancel} secondary>
          Cancel
        </Button>
        <Button onClick={() => onSave(form_data)} primary>
          Save
        </Button>
      </Modal.Footer>
    </Modal>
  );
};
```

---

## 9. Icon System

Deriv uses `@deriv/quill-icons` for a comprehensive, categorized icon system.

### Icon Categories

#### 1. LabelPaired Icons

Icons with labels and standard sizes for UI elements.

**Naming Convention:** `LabelPaired{Name}{Size}{Style}Icon`

**Sizes:** `Caption`, `Small`, `Medium`, `Large`, `XLarge`  
**Styles:** `Regular`, `Bold`, `Fill`

```typescript
import {
  LabelPairedChartLineCaptionRegularIcon,
  LabelPairedArrowLeftMdBoldIcon,
  LabelPairedPuzzlePieceSmFillIcon,
} from '@deriv/quill-icons/LabelPaired';

<LabelPairedChartLineCaptionRegularIcon width={16} height={16} />
<LabelPairedArrowLeftMdBoldIcon width={24} height={24} />
<LabelPairedPuzzlePieceSmFillIcon width={20} height={20} />
```

#### 2. Legacy Icons

Legacy icons for backward compatibility.

**Naming Convention:** `Legacy{Name}{Size}Icon`

```typescript
import {
  LegacyClose1pxIcon,
  LegacyChevronDown1pxIcon,
  LegacyCheckmark1pxIcon,
} from '@deriv/quill-icons/Legacy';

<LegacyClose1pxIcon width={20} height={20} />
<LegacyChevronDown1pxIcon width={16} height={16} />
```

#### 3. Illustration Icons

Large decorative illustrations for empty states, errors, etc.

**Naming Convention:** `Deriv{Light|Dark}{Name}Icon`

```typescript
import {
  DerivLightEmptyCardboardBoxIcon,
  DerivDarkErrorIcon,
  DerivLightSuccessIcon,
} from '@deriv/quill-icons/Illustration';

<DerivLightEmptyCardboardBoxIcon width={96} height={96} />
```

### Icon Props

All icons accept standard SVG props:

| Prop | Type | Description |
|------|------|-------------|
| `width` | string/number | Icon width |
| `height` | string/number | Icon height |
| `fill` | string | Fill color (CSS value or variable) |
| `className` | string | CSS class name |
| `onClick` | function | Click handler |
| ...rest | SVGProps | Any standard SVG attribute |

### Theme-Aware Icons

#### Using CSS Variables

```typescript
<LegacyClose1pxIcon
  width={20}
  height={20}
  fill="var(--text-general)"  // Theme-aware color
  className="icon-general-fill-path"
/>
```

#### Helper Classes

**File:** `src/styles/index.scss`

```scss
// Fill all paths with theme color
.icon-general-fill-path {
  path {
    fill: var(--text-general);
  }
}

// Fill nested g > path elements
.icon-general-fill-g-path {
  g {
    path {
      fill: var(--text-general);
    }
  }
}
```

### Common Icon Usage Patterns

#### Close Button

```typescript
<div className="modal-header__close" onClick={onClose}>
  <LegacyClose1pxIcon
    width={20}
    height={20}
    fill="var(--text-general)"
    className="icon-general-fill-path"
  />
</div>
```

#### Navigation Icon

```typescript
<LabelPairedArrowLeftCaptionFillIcon
  onClick={onBack}
  className="navigation-icon"
  width={16}
  height={16}
/>
```

#### Status Icons

```typescript
// Success
<LabelPairedCircleCheckMdFillIcon
  fill="var(--status-success)"
  width={24}
  height={24}
/>

// Error
<LabelPairedCircleExclamationMdFillIcon
  fill="var(--status-danger)"
  width={24}
  height={24}
/>

// Warning
<LabelPairedTriangleExclamationMdFillIcon
  fill="var(--status-warning)"
  width={24}
  height={24}
/>
```

#### Empty State Illustration

```typescript
<div className="empty-state">
  <DerivLightEmptyCardboardBoxIcon
    width={128}
    height={128}
  />
  <Text>No data available</Text>
</div>
```

### Finding Icons

#### 1. Browse LabelPaired Icons

Common LabelPaired icons:
- **Chart/Graph:** `ChartLine`, `ChartBar`, `ChartPie`
- **Navigation:** `ArrowLeft`, `ArrowRight`, `ChevronDown`, `ChevronUp`
- **Actions:** `Plus`, `Minus`, `Edit`, `Trash`, `Save`
- **UI:** `Close`, `Menu`, `Settings`, `Info`, `Help`
- **Shapes:** `Circle`, `Square`, `Star`
- **Files:** `File`, `Folder`, `Download`, `Upload`

#### 2. Browse Legacy Icons

Common Legacy icons:
- `Close1px`, `Checkmark1px`, `ChevronDown1px`
- `Guide1px`, `Menu1px`, `Settings1px`

#### 3. Browse Illustrations

Common Illustrations:
- **Empty States:** `EmptyCardboardBox`, `NoData`
- **Errors:** `Error`, `NotFound`
- **Success:** `Success`, `Complete`

### Best Practices

1. **Use Appropriate Size** - Match icon size to text size
   - Caption icons (16px) with small text
   - Medium icons (24px) with normal text
   - Large icons (32px+) for emphasis

2. **Theme-Aware Colors** - Always use CSS variables
   ```typescript
   fill="var(--text-general)"  // ✅ Good
   fill="#999999"              // ❌ Bad
   ```

3. **Semantic Naming** - Choose icons that match their purpose
   ```typescript
   <LabelPairedCircleCheckMdFillIcon />  // ✅ For success
   <LegacyClose1pxIcon />                // ✅ For close button
   ```

4. **Consistent Sizing** - Use consistent icon sizes within context
   ```typescript
   // All navigation icons same size
   const ICON_SIZE = { width: 20, height: 20 };
   <LabelPairedArrowLeftIcon {...ICON_SIZE} />
   ```

5. **Accessibility** - Add aria labels for icon-only buttons
   ```typescript
   <button aria-label="Close" onClick={onClose}>
     <LegacyClose1pxIcon width={20} height={20} />
   </button>
   ```

### Icon Quick Reference

| Use Case | Recommended Icon | Size |
|----------|------------------|------|
| Close button | `LegacyClose1pxIcon` | 16-20px |
| Back navigation | `LabelPairedArrowLeftCaptionFillIcon` | 16px |
| Dropdown | `LegacyChevronDown1pxIcon` | 16px |
| Success state | `LabelPairedCircleCheckMdFillIcon` | 24px |
| Error state | `LabelPairedCircleExclamationMdFillIcon` | 24px |
| Warning | `LabelPairedTriangleExclamationMdFillIcon` | 24px |
| Info | `LabelPairedCircleInfoMdRegularIcon` | 24px |
| Edit action | `LabelPairedPenMdRegularIcon` | 20px |
| Delete action | `LabelPairedTrashMdRegularIcon` | 20px |
| Empty state | `DerivLightEmptyCardboardBoxIcon` | 96-128px |

---

## 10. Brand Configuration System

Deriv uses a centralized brand configuration system that allows dynamic theming and white-labeling.

### Brand Config File

**File:** `brand.config.json`

```json
{
  "brand_name": "Botblitz",
  "brand_domain": "kaylielabs.store",
  "brand_hostname": "oauth.deriv.com",
  "domain_name": "kaylielabs.store",
  
  "colors": {
    "primary": "#ff444f",
    "secondary": "#85acb0",
    "tertiary": "#2a3052",
    "success": "#4bb4b3",
    "danger": "#cc2e3d",
    "warning": "#ffad3a",
    "info": "#377cfc",
    "neutral": "#999999",
    "black": "#151717",
    "white": "#ffffff",
    "grey": {
      "50": "#f2f3f4",
      "100": "#e6e9e9",
      "200": "#d6dadb",
      "300": "#b0b3b3",
      "400": "#999999",
      "500": "#6e6e6e",
      "600": "#5c5c5c",
      "700": "#424242",
      "800": "#2a2a2a",
      "900": "#151717"
    }
  },

  "color_variants": {
    "light_variants": [100, 200, 300, 400, 500],
    "dark_variants": [600, 700, 800, 900],
    "opacity_variants": [10, 20, 30, 40, 50, 60, 70, 80, 90]
  },

  "theme_config": {
    "enable_dynamic_themes": true,
    "auto_generate_variants": true,
    "css_variable_prefix": "--brand"
  },

  "platform": {
    "name": "Botblitz Bot",
    "primary_color": "secondary",
    "hub_url": "/bot"
  }
}
```

### Generated CSS Variables

The brand configuration automatically generates CSS variables:

```scss
:root {
  // Base colors
  --brand-white: #fff;
  --brand-dark-grey: #151717;
  --brand-red-coral: #ff444f;
  --brand-orange: #2a3052;

  // Dynamic brand colors (from config)
  --brand-primary: #ff444f;
  --brand-secondary: #85acb0;
  --brand-tertiary: #2a3052;
  --brand-success: #4bb4b3;
  --brand-danger: #cc2e3d;
  --brand-warning: #ffad3a;
  --brand-info: #377cfc;
  --brand-neutral: #999;

  // Grey scale (auto-generated)
  --brand-grey-50: #f2f3f4;
  --brand-grey-100: #e6e9e9;
  --brand-grey-200: #d6dadb;
  // ... through grey-900
}
```

### CSS Variable Generation

**Script:** `scripts/generate-brand-css.js`

This script reads `brand.config.json` and generates CSS variables.

**Run:** `npm run generate:brand-css`

### Using Brand Variables

#### In SCSS

```scss
.primary-button {
  background: var(--brand-primary);
  color: var(--brand-white);

  &:hover {
    background: var(--brand-primary); // Auto darkens
    opacity: 0.9;
  }
}

.success-message {
  color: var(--brand-success);
  border-color: var(--brand-success);
}
```

#### In Theme Files

```scss
.theme--light {
  --button-primary-default: var(--brand-red-coral);
  --border-active: var(--brand-secondary);
}

.theme--dark {
  --button-primary-default: var(--brand-red-coral);
  --border-active: var(--brand-secondary);
}
```

### White-Labeling

To customize branding for a different product:

1. **Update brand.config.json:**
```json
{
  "brand_name": "Your Brand",
  "brand_domain": "yourdomain.com",
  "colors": {
    "primary": "#your-color",
    "secondary": "#your-color",
    // ...
  },
  "platform": {
    "name": "Your Platform Name",
    // ...
  }
}
```

2. **Regenerate CSS:**
```bash
npm run generate:brand-css
```

3. **Update environment variables** (if needed)

### Platform Configuration

The brand config also defines platform-specific settings:

```json
{
  "platforms": {
    "trader": {
      "name": "Deriv Trader",
      "icon": "IcRebrandingDerivTrader"
    },
    "dbot": {
      "name": "Botblitz Bot",
      "icon": "IcRebrandingDerivBot"
    },
    "mt5": {
      "name": "Deriv MT5",
      "icon": "IcRebrandingDmt5"
    }
  }
}
```

### Best Practices

1. **Use Brand Variables** - Always use `--brand-*` variables for brand colors
2. **Semantic Mapping** - Map brand colors to semantic theme variables
3. **Regenerate After Changes** - Run `generate:brand-css` after config changes
4. **Version Control** - Commit brand.config.json but review generated CSS
5. **Environment-Specific** - Use different configs for dev/staging/prod if needed

---

## 11. Form Handling & Validation

Deriv uses Formik for form state management and Yup for schema validation.

### Libraries

| Library | Version | Purpose |
|---------|---------|---------|
| **Formik** | 2.4.6 | Form state & submission |
| **Yup** | 1.4.0 | Schema validation |

### Basic Form with Formik

```typescript
import { Formik, Form, Field } from 'formik';
import * as Yup from 'yup';
import Input from '@/components/shared_ui/input';
import Button from '@/components/shared_ui/button';

const validationSchema = Yup.object({
  strategy_name: Yup.string()
    .required('Strategy name is required')
    .min(3, 'Must be at least 3 characters')
    .max(50, 'Must be 50 characters or less'),
  
  description: Yup.string()
    .max(200, 'Must be 200 characters or less'),
});

const StrategyForm = ({ onSubmit }) => {
  return (
    <Formik
      initialValues={{
        strategy_name: '',
        description: '',
      }}
      validationSchema={validationSchema}
      onSubmit={(values, { setSubmitting }) => {
        onSubmit(values);
        setSubmitting(false);
      }}
    >
      {({ errors, touched, isSubmitting, values, setFieldValue }) => (
        <Form>
          <Input
            name="strategy_name"
            label="Strategy Name"
            value={values.strategy_name}
            onChange={(e) => setFieldValue('strategy_name', e.target.value)}
            error={touched.strategy_name && errors.strategy_name}
          />

          <Input
            name="description"
            label="Description"
            value={values.description}
            onChange={(e) => setFieldValue('description', e.target.value)}
            error={touched.description && errors.description}
          />

          <Button
            type="submit"
            disabled={isSubmitting}
            primary
          >
            {isSubmitting ? 'Saving...' : 'Save Strategy'}
          </Button>
        </Form>
      )}
    </Formik>
  );
};
```

### Validation Schemas

#### Common Validation Patterns

```typescript
import * as Yup from 'yup';

// String validations
const stringSchema = Yup.string()
  .required('Required field')
  .min(3, 'Minimum 3 characters')
  .max(50, 'Maximum 50 characters')
  .matches(/^[a-zA-Z0-9_]+$/, 'Alphanumeric and underscore only');

// Number validations
const numberSchema = Yup.number()
  .required('Required field')
  .min(0, 'Must be positive')
  .max(1000, 'Maximum 1000')
  .integer('Must be an integer');

// Email validation
const emailSchema = Yup.string()
  .email('Invalid email address')
  .required('Email is required');

// Conditional validation
const conditionalSchema = Yup.object({
  has_stop_loss: Yup.boolean(),
  stop_loss_value: Yup.number().when('has_stop_loss', {
    is: true,
    then: (schema) => schema.required('Stop loss value required'),
    otherwise: (schema) => schema.notRequired(),
  }),
});
```

### Custom Input Components with Formik

```typescript
import { useFormikContext } from 'formik';

const FormikInput = ({ name, label, ...props }) => {
  const { values, errors, touched, setFieldValue, setFieldTouched } = useFormikContext();

  return (
    <Input
      name={name}
      label={label}
      value={values[name]}
      onChange={(e) => setFieldValue(name, e.target.value)}
      onBlur={() => setFieldTouched(name)}
      error={touched[name] && errors[name]}
      {...props}
    />
  );
};
```

### Form Best Practices

1. **Always validate** - Use Yup schemas for consistent validation
2. **Show errors on blur** - Only show errors after user leaves field
3. **Disable during submission** - Prevent double submissions
4. **Clear feedback** - Show loading states and success/error messages
5. **Accessible forms** - Use proper labels and error associations

---

## 12. Animation & Motion

### Framer Motion

**Version:** 6.5.1

Used for component animations, page transitions, and micro-interactions.

```typescript
import { motion } from 'framer-motion';

// Fade in animation
<motion.div
  initial={{ opacity: 0 }}
  animate={{ opacity: 1 }}
  exit={{ opacity: 0 }}
  transition={{ duration: 0.3 }}
>
  Content
</motion.div>

// Slide in animation
<motion.div
  initial={{ x: -100, opacity: 0 }}
  animate={{ x: 0, opacity: 1 }}
  transition={{ type: 'spring', stiffness: 100 }}
>
  Content
</motion.div>
```

### React Transition Group

**Version:** 4.4.5

Used for CSS transition-based animations in Modal, Dialog components.

```typescript
import { CSSTransition } from 'react-transition-group';

<CSSTransition
  in={is_open}
  timeout={250}
  classNames={{
    enter: 'modal--enter',
    enterDone: 'modal--enter-done',
    exit: 'modal--exit',
  }}
  unmountOnExit
>
  <div className="modal">Content</div>
</CSSTransition>
```

---

## 13. Build Configuration

### Rsbuild Configuration

**File:** `rsbuild.config.ts`

```typescript
import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginSass } from '@rsbuild/plugin-sass';
import { pluginBasicSsl } from '@rsbuild/plugin-basic-ssl';

export default defineConfig({
  plugins: [pluginSass(), pluginReact(), pluginBasicSsl()],
  
  source: {
    entry: {
      index: './src/main.tsx',
    },
    alias: {
      '@/external': path.resolve(__dirname, './src/external'),
      '@/components': path.resolve(__dirname, './src/components'),
      '@/hooks': path.resolve(__dirname, './src/hooks'),
      '@/utils': path.resolve(__dirname, './src/utils'),
      '@/constants': path.resolve(__dirname, './src/constants'),
      '@/stores': path.resolve(__dirname, './src/stores'),
    },
  },

  server: {
    port: 8443,
    compress: true,
  },

  dev: {
    hmr: true,
  },
});
```

### Path Aliases

| Alias | Resolves To |
|-------|-------------|
| `@/external` | `src/external` |
| `@/components` | `src/components` |
| `@/hooks` | `src/hooks` |
| `@/utils` | `src/utils` |
| `@/constants` | `src/constants` |
| `@/stores` | `src/stores` |

**Usage:**
```typescript
import { useStore } from '@/hooks/useStore';
import Button from '@/components/shared_ui/button';
import { DBOT_TABS } from '@/constants/bot-contents';
```

### Scripts

```json
{
  "start": "rsbuild dev -o",              // Dev server
  "build": "rsbuild build",                // Production build
  "build:analyze": "BUNDLE_ANALYZE=true rsbuild build",  // Analyze bundle
  "test": "jest",                          // Run tests
  "test:lint": "prettier --write . && eslint"  // Lint & format
}
```

---

## 14. Key Development Patterns

### Component Patterns

#### 1. Observer Pattern (MobX)

```typescript
import { observer } from 'mobx-react-lite';
import { useStore } from '@/hooks/useStore';

const MyComponent = observer(() => {
  const { ui } = useStore();
  // Automatically re-renders when ui observables change
  return <div>{ui.is_dark_mode_on ? 'Dark' : 'Light'}</div>;
});
```

#### 2. Compound Components

```typescript
<Modal is_open={true}>
  <Modal.Body>Content</Modal.Body>
  <Modal.Footer>Actions</Modal.Footer>
</Modal>
```

#### 3. Render Props

```typescript
<DataList
  data={items}
  renderItem={(item) => <ItemCard item={item} />}
/>
```

#### 4. Portal Rendering

```typescript
ReactDOM.createPortal(
  <ModalContent />,
  document.getElementById('modal_root')
);
```

#### 5. Lazy Loading

```typescript
const Dashboard = lazy(() => import('../pages/dashboard'));

<Suspense fallback={<Loading />}>
  <Dashboard />
</Suspense>
```

### Hook Patterns

```typescript
// Store access
const { ui, client } = useStore();

// Responsive
const { isDesktop, isMobile } = useDevice();

// Theme
const { toggleTheme, is_dark_mode_on } = useThemeSwitcher();

// Outside click
useOnClickOutside(ref, handleClose, () => true);
```

### Styling Patterns

```scss
// Co-located styles
.my-component {
  background: var(--general-main-1);

  @include mobile-screen {
    padding: 8px;
  }
}
```

---

## 15. Quick Reference Guide

### Common Tasks

#### Start a New Component

1. Create directory: `src/components/my-component/`
2. Create files:
   - `my-component.tsx` - Component logic
   - `my-component.scss` - Styles
   - `index.ts` - Exports

3. Basic structure:
```typescript
import { observer } from 'mobx-react-lite';
import './my-component.scss';

const MyComponent = observer(() => {
  return <div className="my-component">Content</div>;
});

export default MyComponent;
```

#### Add Responsive Styles

```scss
.my-component {
  padding: 16px;

  @include mobile-screen {
    padding: 8px;
  }

  @include desktop-screen {
    padding: 24px;
  }
}
```

#### Access Store

```typescript
import { useStore } from '@/hooks/useStore';
import { observer } from 'mobx-react-lite';

const MyComponent = observer(() => {
  const { ui, client } = useStore();
  return <div>{client.email}</div>;
});
```

#### Show Modal

```typescript
const [is_open, setIsOpen] = useState(false);

<Modal
  is_open={is_open}
  toggleModal={() => setIsOpen(false)}
  title="My Modal"
>
  <Modal.Body>Content</Modal.Body>
</Modal>
```

#### Toggle Theme

```typescript
import useThemeSwitcher from '@/hooks/useThemeSwitcher';

const ThemeButton = () => {
  const { toggleTheme } = useThemeSwitcher();
  return <button onClick={toggleTheme}>Toggle Theme</button>;
};
```

### Import Patterns

```typescript
// Deriv UI
import { useDevice } from '@deriv-com/ui';
import { ThemeProvider } from '@deriv-com/quill-ui';
import { localize } from '@deriv-com/translations';

// Icons
import { LabelPairedChartLineCaptionRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { LegacyClose1pxIcon } from '@deriv/quill-icons/Legacy';

// Local (with aliases)
import { useStore } from '@/hooks/useStore';
import Button from '@/components/shared_ui/button';
import { DBOT_TABS } from '@/constants/bot-contents';

// Styles
import './my-component.scss';
```

---

## 16. Common Pitfalls & Best Practices

### ❌ Common Pitfalls

#### 1. Forgetting observer()

```typescript
// ❌ Won't update when store changes
const MyComponent = () => {
  const { ui } = useStore();
  return <div>{ui.is_dark_mode_on}</div>;
};

// ✅ Updates reactively
const MyComponent = observer(() => {
  const { ui } = useStore();
  return <div>{ui.is_dark_mode_on}</div>;
});
```

#### 2. Hardcoding Colors

```scss
// ❌ Doesn't respect theme
.my-component {
  color: #333;
  background: #fff;
}

// ✅ Theme-aware
.my-component {
  color: var(--text-prominent);
  background: var(--general-main-1);
}
```

#### 3. Inconsistent Breakpoints

```scss
// ❌ Custom breakpoint
@media (max-width: 600px) { }

// ✅ Use standard mixin
@include mobile-screen { }
```

#### 4. Modifying Store Without Actions

```typescript
// ❌ Direct mutation
const handleClick = () => {
  store.count++;
};

// ✅ Via action
const handleClick = () => {
  store.increment();
};
```

### ✅ Best Practices

1. **Always use observer()** for components accessing MobX stores
2. **Use CSS variables** for all colors and sizes
3. **Follow naming conventions** - BEM for CSS, PascalCase for components
4. **Use path aliases** - `@/` instead of relative paths
5. **Responsive first** - Use `useDevice()` and SCSS mixins
6. **Type your code** - Use TypeScript for type safety
7. **Test both themes** - Verify in light and dark modes
8. **Portal modals** - Use proper portal IDs for overlays
9. **Lazy load routes** - Use React.lazy() for code splitting
10. **Semantic HTML** - Use proper heading hierarchy and ARIA labels

### Performance Tips

1. **Memo expensive computations** - Use MobX `computed` or React `useMemo`
2. **Lazy load images** - Use loading="lazy" attribute
3. **Code split routes** - Use React.lazy() for route components
4. **Virtualize long lists** - Use react-virtualized for DataList
5. **Optimize re-renders** - Wrap components with observer() only when needed

---

## Appendix A: File Structure Reference

```
src/
├── analytics/              # Analytics tracking
├── app/                    # App root & routing
├── components/
│   ├── layout/            # Header, Footer, MainBody
│   ├── shared/            # Shared utilities
│   └── shared_ui/         # UI component library
├── constants/             # App constants
├── external/              # External libraries (bot-skeleton)
├── hooks/                 # Custom React hooks
├── pages/                 # Page components
│   ├── bot-builder/
│   ├── chart/
│   ├── dashboard/
│   └── tutorials/
├── stores/                # MobX stores
├── styles/                # Global styles
├── types/                 # TypeScript types
├── utils/                 # Utility functions
└── main.tsx               # Entry point
```

## Appendix B: Essential Links

- **TypeScript Docs:** https://www.typescriptlang.org/docs/
- **React Docs:** https://react.dev/
- **MobX Docs:** https://mobx.js.org/
- **Formik Docs:** https://formik.org/
- **Rsbuild Docs:** https://rsbuild.dev/
- **Deriv API Docs:** (Check indexed documentation in Cursor)

---

**Document Version:** 1.0  
**Last Updated:** October 2025  
**Maintained By:** Deriv Development Team

For questions or updates, please refer to the codebase or consult with the development team.

