import {
    applyScopedThemePreset,
    clearScopedThemePreset,
    deriveNavbarThemeVariables,
    deriveSmartHomeThemeVariables,
    getScopedThemePresetId,
    getThemePresetById,
    hexToRgba,
    mixHex,
    THEME_SCOPE_STORAGE_KEYS,
    THEME_SCOPE_TARGET_SELECTORS,
} from '../theme-presets';

// The Color Modes & Themes menu offers dedicated, independent theme selections
// for the navigation bar and the Home tab. These tests pin the scoped-theme
// contract: isolated storage keys, target selectors, the derived CSS-variable
// maps for both surfaces, live application/clearing on the DOM target, and the
// store-only fallback when the target is not mounted.
describe('scoped theme storage isolation', () => {
    beforeEach(() => window.localStorage.clear());

    it('gives each scope its own storage key, separate from the app-wide key', () => {
        expect(THEME_SCOPE_STORAGE_KEYS.app).toBe('theme_preset');
        expect(THEME_SCOPE_STORAGE_KEYS.navbar).toBe('theme_preset_navbar');
        expect(THEME_SCOPE_STORAGE_KEYS.home).toBe('theme_preset_home');
        expect(new Set(Object.values(THEME_SCOPE_STORAGE_KEYS)).size).toBe(3);
    });

    it('resolves the navigation bar and Home tab targets', () => {
        expect(THEME_SCOPE_TARGET_SELECTORS.navbar).toBe('.dc-tabs--main__tabs');
        expect(THEME_SCOPE_TARGET_SELECTORS.home).toBe('.smart-home');
    });

    it('returns null when no scoped preset is stored yet', () => {
        expect(getScopedThemePresetId('navbar')).toBeNull();
        expect(getScopedThemePresetId('home')).toBeNull();
    });
});

describe('scoped color helpers', () => {
    it('converts 6-digit and 3-digit hex colors to rgba', () => {
        expect(hexToRgba('#ff304f', 0.45)).toBe('rgba(255, 48, 79, 0.45)');
        expect(hexToRgba('#abc', 0.5)).toBe('rgba(170, 187, 204, 0.5)');
    });

    it('passes non-hex colors through unchanged instead of blanking surfaces', () => {
        expect(hexToRgba('rgba(1, 2, 3, 0.4)', 0.9)).toBe('rgba(1, 2, 3, 0.4)');
        expect(mixHex('not-a-color', '#ffffff', 0.5)).toBe('not-a-color');
    });

    it('mixes two hex colors by weight', () => {
        expect(mixHex('#ffffff', '#000000', 0)).toBe('#ffffff');
        expect(mixHex('#ffffff', '#000000', 1)).toBe('#000000');
        expect(mixHex('#ffffff', '#ff304f', 0.04)).toBe('#fff7f8');
    });
});

describe('deriveNavbarThemeVariables', () => {
    it('maps the preset onto the --primary-navigation-* surface variables', () => {
        const preset = getThemePresetById('royal-violet');
        const variables = deriveNavbarThemeVariables(preset);

        expect(variables['--primary-navigation-background']).toBe(preset.bg);
        expect(variables['--primary-navigation-active']).toBe(preset.panel);
        expect(variables['--primary-navigation-icon']).toBe(preset.accent);
        expect(variables['--primary-navigation-text']).toBe(preset.text);
        expect(variables['--primary-navigation-hover']).toBe(hexToRgba(preset.accent, 0.09));
        expect(variables['--primary-navigation-divider']).toBe(hexToRgba(preset.accent, 0.16));
    });
});

describe('deriveSmartHomeThemeVariables', () => {
    it('derives the full --smart-home-* set from the preset', () => {
        const preset = getThemePresetById('carbon-ruby');
        const variables = deriveSmartHomeThemeVariables(preset);

        expect(variables['--smart-home-bg-2']).toBe(preset.bg);
        expect(variables['--smart-home-text']).toBe(preset.text);
        expect(variables['--smart-home-eyebrow']).toBe(preset.accent);
        expect(variables['--smart-home-balance']).toBe(preset.accent2);
        expect(variables['--smart-home-glow-1']).toBe(hexToRgba(preset.accent, 0.2));
        expect(variables['--smart-home-card-bg']).toBe(hexToRgba(preset.bg, 0.78));
        expect(variables['--smart-home-comp-active-bg']).toBe(
            `linear-gradient(135deg, ${hexToRgba(preset.text, 0.96)}, ${hexToRgba(preset.accent2, 0.9)})`
        );
    });

    it('keeps the light preset derivation close to the original hardcoded Home look', () => {
        const variables = deriveSmartHomeThemeVariables(getThemePresetById('default-light'));

        // The original gradient stops were #fff3f6 → #ffffff → #eef5ff.
        expect(variables['--smart-home-bg-2']).toBe('#ffffff');
        expect(variables['--smart-home-bell-count-bg']).toBe('#ff444f');
    });
});

describe('applyScopedThemePreset', () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.body.innerHTML = '';
    });

    it('applies the preset inline on the live navigation bar and stores the choice', () => {
        const navbar = document.createElement('div');
        navbar.className = 'dc-tabs--main__tabs';
        document.body.appendChild(navbar);

        const preset = applyScopedThemePreset('navbar', 'royal-violet');

        expect(preset?.id).toBe('royal-violet');
        expect(getScopedThemePresetId('navbar')).toBe('royal-violet');
        expect(navbar.dataset.themePreset).toBe('royal-violet');
        expect(navbar.classList.contains('theme--dark')).toBe(true);
        expect(navbar.style.getPropertyValue('--primary-navigation-background')).toBe(preset?.bg);
        expect(navbar.style.getPropertyValue('--primary-navigation-icon')).toBe(preset?.accent);
    });

    it('applies the --smart-home-* set on the live Home tab', () => {
        const home = document.createElement('section');
        home.className = 'smart-home';
        document.body.appendChild(home);

        const preset = applyScopedThemePreset('home', 'crystal-mint');

        expect(preset?.id).toBe('crystal-mint');
        expect(getScopedThemePresetId('home')).toBe('crystal-mint');
        expect(home.classList.contains('theme--light')).toBe(true);
        expect(home.style.getPropertyValue('--smart-home-bg-2')).toBe(preset?.bg);
        expect(home.style.getPropertyValue('--smart-home-card-bg')).toBe(hexToRgba(preset?.bg || '', 0.78));
    });

    it('still stores the choice when the target is not mounted (Home tab while on another tab)', () => {
        const preset = applyScopedThemePreset('home', 'deep-cyan');

        expect(preset?.id).toBe('deep-cyan');
        expect(getScopedThemePresetId('home')).toBe('deep-cyan');
        expect(document.querySelector('.smart-home')).toBeNull();
    });

    it('is a no-op when nothing is stored and no preset is passed', () => {
        const navbar = document.createElement('div');
        navbar.className = 'dc-tabs--main__tabs';
        document.body.appendChild(navbar);

        expect(applyScopedThemePreset('navbar')).toBeNull();
        expect(navbar.getAttribute('style')).toBeNull();
    });

    it('keeps scopes independent: a navbar theme never writes the home or app keys', () => {
        applyScopedThemePreset('navbar', 'trader-blue');

        expect(getScopedThemePresetId('home')).toBeNull();
        expect(window.localStorage.getItem('theme_preset')).toBeNull();
    });
});

describe('clearScopedThemePreset', () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.body.innerHTML = '';
    });

    it('removes the stored preset and strips the inline variables from the target', () => {
        const navbar = document.createElement('div');
        navbar.className = 'dc-tabs--main__tabs';
        document.body.appendChild(navbar);

        applyScopedThemePreset('navbar', 'royal-violet');
        expect(navbar.style.getPropertyValue('--primary-navigation-background')).not.toBe('');

        clearScopedThemePreset('navbar');

        expect(getScopedThemePresetId('navbar')).toBeNull();
        expect(navbar.style.getPropertyValue('--primary-navigation-background')).toBe('');
        expect(navbar.classList.contains('theme--dark')).toBe(false);
        expect(navbar.hasAttribute('data-theme-preset')).toBe(false);
    });

    it('leaves the other scope untouched', () => {
        window.localStorage.setItem('theme_preset_home', 'midnight-mint');

        clearScopedThemePreset('navbar');

        expect(getScopedThemePresetId('home')).toBe('midnight-mint');
    });
});
