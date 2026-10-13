export type TThemeMode = 'light' | 'dark';

export type TThemePreset = {
    accent: string;
    accent2: string;
    bg: string;
    category: string;
    glow: string;
    id: string;
    mode: TThemeMode;
    name: string;
    panel: string;
    text: string;
};

export const THEME_PRESET_STORAGE_KEY = 'theme_preset';

export const DEFAULT_THEME_PRESETS: TThemePreset[] = [
    {
        id: 'default-light',
        name: 'Default Light',
        category: 'Default',
        mode: 'light',
        bg: '#ffffff',
        panel: '#f2f3f4',
        accent: '#ff444f',
        accent2: '#2bbade',
        glow: 'rgba(255, 68, 79, 0.14)',
        text: '#151717',
    },
    {
        id: 'default-dark',
        name: 'Default Dark',
        category: 'Default',
        mode: 'dark',
        bg: '#0e0e0e',
        panel: '#151717',
        accent: '#ff444f',
        accent2: '#2bbade',
        glow: 'rgba(255, 68, 79, 0.18)',
        text: '#ffffff',
    },
];

export const THEME_PRESETS: TThemePreset[] = [
    ...DEFAULT_THEME_PRESETS,
    { id: 'ice-ruby', name: 'Ice Ruby', category: 'Neon Glass Light', mode: 'light', bg: '#ffffff', panel: '#f5f8ff', accent: '#ff2d55', accent2: '#00d4ff', glow: 'rgba(255,45,85,.18)', text: '#111827' },
    { id: 'crystal-mint', name: 'Crystal Mint', category: 'Neon Glass Light', mode: 'light', bg: '#fbfffd', panel: '#effaf6', accent: '#00e5a8', accent2: '#0066ff', glow: 'rgba(0,229,168,.18)', text: '#102018' },
    { id: 'solar-cyan', name: 'Solar Cyan', category: 'Neon Glass Light', mode: 'light', bg: '#fffdf7', panel: '#f2fbff', accent: '#00c8ff', accent2: '#ffb000', glow: 'rgba(0,200,255,.2)', text: '#111827' },
    { id: 'pearl-violet', name: 'Pearl Violet', category: 'Neon Glass Light', mode: 'light', bg: '#ffffff', panel: '#f7f3ff', accent: '#8b5cf6', accent2: '#ff2d8d', glow: 'rgba(139,92,246,.18)', text: '#171026' },
    { id: 'frost-lime', name: 'Frost Lime', category: 'Neon Glass Light', mode: 'light', bg: '#fcfffb', panel: '#f2fff1', accent: '#5acf00', accent2: '#00a3ff', glow: 'rgba(124,255,0,.16)', text: '#13200f' },
    { id: 'aurora-rose', name: 'Aurora Rose', category: 'Neon Glass Light', mode: 'light', bg: '#fffafa', panel: '#fff1f6', accent: '#ff3b7f', accent2: '#00f0ff', glow: 'rgba(255,59,127,.18)', text: '#1f1117' },
    { id: 'diamond-blue', name: 'Diamond Blue', category: 'Neon Glass Light', mode: 'light', bg: '#ffffff', panel: '#eef7ff', accent: '#147cff', accent2: '#00ffd1', glow: 'rgba(20,124,255,.18)', text: '#0f172a' },
    { id: 'champagne-neon', name: 'Champagne Neon', category: 'Neon Glass Light', mode: 'light', bg: '#fffdf8', panel: '#fff5df', accent: '#c99a00', accent2: '#ff3355', glow: 'rgba(255,204,0,.2)', text: '#1f2937' },
    { id: 'opal-green', name: 'Opal Green', category: 'Neon Glass Light', mode: 'light', bg: '#fbfffc', panel: '#edfdf5', accent: '#00c878', accent2: '#7b61ff', glow: 'rgba(0,200,120,.18)', text: '#10201d' },
    { id: 'cloud-magenta', name: 'Cloud Magenta', category: 'Neon Glass Light', mode: 'light', bg: '#ffffff', panel: '#f8f4ff', accent: '#d946ef', accent2: '#00eaff', glow: 'rgba(217,70,239,.16)', text: '#160d1f' },
    { id: 'quantum-lilac', name: 'Quantum Lilac', category: 'Neon Glass Light', mode: 'light', bg: '#ffffff', panel: '#f6f2ff', accent: '#a855f7', accent2: '#22d3ee', glow: 'rgba(168,85,247,.18)', text: '#191024' },
    { id: 'volt-tangerine', name: 'Volt Tangerine', category: 'Neon Glass Light', mode: 'light', bg: '#fffdf9', panel: '#fff1e4', accent: '#ff7a00', accent2: '#b249f8', glow: 'rgba(255,122,0,.18)', text: '#241305' },
    { id: 'hyper-jade', name: 'Hyper Jade', category: 'Neon Glass Light', mode: 'light', bg: '#fcfffe', panel: '#e9fbf4', accent: '#10e08c', accent2: '#ff5ca8', glow: 'rgba(16,224,140,.18)', text: '#0a2318' },
    { id: 'citrus-pulse', name: 'Citrus Pulse', category: 'Neon Glass Light', mode: 'light', bg: '#fbfff0', panel: '#f2fcd9', accent: '#a3e600', accent2: '#00d0ff', glow: 'rgba(163,230,0,.18)', text: '#1c230a' },
    { id: 'carbon-ruby', name: 'Carbon Ruby', category: 'Neon Glass Dark', mode: 'dark', bg: '#07080c', panel: '#11131a', accent: '#ff2d55', accent2: '#00d4ff', glow: 'rgba(255,45,85,.22)', text: '#f8fafc' },
    { id: 'midnight-mint', name: 'Midnight Mint', category: 'Neon Glass Dark', mode: 'dark', bg: '#050b0a', panel: '#0e1715', accent: '#00ffb3', accent2: '#1f8bff', glow: 'rgba(0,255,179,.2)', text: '#ecfdf5' },
    { id: 'deep-cyan', name: 'Deep Cyan', category: 'Neon Glass Dark', mode: 'dark', bg: '#050914', panel: '#0b1324', accent: '#00d9ff', accent2: '#ffb000', glow: 'rgba(0,217,255,.22)', text: '#e0faff' },
    { id: 'royal-violet', name: 'Royal Violet', category: 'Neon Glass Dark', mode: 'dark', bg: '#090713', panel: '#151026', accent: '#9b5cff', accent2: '#ff2dc4', glow: 'rgba(155,92,255,.22)', text: '#eef2ff' },
    { id: 'black-lime', name: 'Black Lime', category: 'Neon Glass Dark', mode: 'dark', bg: '#070a07', panel: '#101710', accent: '#8dff00', accent2: '#00b7ff', glow: 'rgba(141,255,0,.18)', text: '#ecfdf5' },
    { id: 'neon-rose', name: 'Neon Rose', category: 'Neon Glass Dark', mode: 'dark', bg: '#0c0508', panel: '#1a0d13', accent: '#ff3b7f', accent2: '#00f0ff', glow: 'rgba(255,59,127,.22)', text: '#fff1f2' },
    { id: 'trader-blue', name: 'Trader Blue', category: 'Neon Glass Dark', mode: 'dark', bg: '#05070d', panel: '#0d1320', accent: '#248bff', accent2: '#00ffd1', glow: 'rgba(36,139,255,.22)', text: '#eef7ff' },
    { id: 'gold-circuit', name: 'Gold Circuit', category: 'Neon Glass Dark', mode: 'dark', bg: '#0b0904', panel: '#181306', accent: '#ffd000', accent2: '#ff3b55', glow: 'rgba(255,208,0,.2)', text: '#fff8e1' },
    { id: 'emerald-night', name: 'Emerald Night', category: 'Neon Glass Dark', mode: 'dark', bg: '#040a07', panel: '#0c1811', accent: '#00d47e', accent2: '#8b5cff', glow: 'rgba(0,212,126,.2)', text: '#ecfdf5' },
    { id: 'plasma-magenta', name: 'Plasma Magenta', category: 'Neon Glass Dark', mode: 'dark', bg: '#09050d', panel: '#160d1f', accent: '#e044ff', accent2: '#00eaff', glow: 'rgba(224,68,255,.2)', text: '#f8f4ff' },
    { id: 'ultraviolet-pulse', name: 'Ultraviolet Pulse', category: 'Neon Glass Dark', mode: 'dark', bg: '#060312', panel: '#120a24', accent: '#b026ff', accent2: '#00e5ff', glow: 'rgba(176,38,255,.22)', text: '#f3ebff' },
    { id: 'titanium-cyan', name: 'Titanium Cyan', category: 'Neon Glass Dark', mode: 'dark', bg: '#04090c', panel: '#0b151a', accent: '#22d3ee', accent2: '#a3e635', glow: 'rgba(34,211,238,.22)', text: '#e8fbff' },
    { id: 'infra-orange', name: 'Infrared Orange', category: 'Neon Glass Dark', mode: 'dark', bg: '#0b0503', panel: '#1c0d06', accent: '#ff5e00', accent2: '#ffd166', glow: 'rgba(255,94,0,.22)', text: '#fff3e8' },
    { id: 'chrome-violet', name: 'Chrome Violet', category: 'Neon Glass Dark', mode: 'dark', bg: '#08040d', panel: '#150b1e', accent: '#c084fc', accent2: '#2dd4bf', glow: 'rgba(192,132,252,.2)', text: '#f5efff' },
    { id: 'lagoon-breeze', name: 'Lagoon Breeze', category: 'Water Light', mode: 'light', bg: '#f7fdfd', panel: '#e9f7f8', accent: '#00b4d8', accent2: '#0077b6', glow: 'rgba(0,180,216,.18)', text: '#0b2e33' },
    { id: 'coral-reef', name: 'Coral Reef', category: 'Water Light', mode: 'light', bg: '#fffdfb', panel: '#fff0ea', accent: '#ff6f61', accent2: '#00b4d8', glow: 'rgba(255,111,97,.18)', text: '#2b1a16' },
    { id: 'glacier-mist', name: 'Glacier Mist', category: 'Water Light', mode: 'light', bg: '#fbfeff', panel: '#ecf6fa', accent: '#48cae4', accent2: '#2a9d8f', glow: 'rgba(72,202,228,.18)', text: '#0f2a33' },
    { id: 'aqua-pearl', name: 'Aqua Pearl', category: 'Water Light', mode: 'light', bg: '#fdfffe', panel: '#e8faf4', accent: '#06d6a0', accent2: '#118ab2', glow: 'rgba(6,214,160,.18)', text: '#0c2b24' },
    { id: 'tide-pool', name: 'Tide Pool', category: 'Water Light', mode: 'light', bg: '#f9fcfd', panel: '#e4f1f5', accent: '#0096c7', accent2: '#f4a261', glow: 'rgba(0,150,199,.16)', text: '#102a32' },
    { id: 'rainfall-mint', name: 'Rainfall Mint', category: 'Water Light', mode: 'light', bg: '#fbfdfc', panel: '#eaf4ef', accent: '#2a9d8f', accent2: '#264653', glow: 'rgba(42,157,143,.16)', text: '#132620' },
    { id: 'abyss-blue', name: 'Abyss Blue', category: 'Water Dark', mode: 'dark', bg: '#020a12', panel: '#061826', accent: '#00e5ff', accent2: '#48cae4', glow: 'rgba(0,229,255,.22)', text: '#e5faff' },
    { id: 'midnight-lagoon', name: 'Midnight Lagoon', category: 'Water Dark', mode: 'dark', bg: '#02100e', panel: '#06201c', accent: '#00ffd0', accent2: '#90e0ef', glow: 'rgba(0,255,208,.2)', text: '#eafff9' },
    { id: 'deep-sea-glow', name: 'Deep Sea Glow', category: 'Water Dark', mode: 'dark', bg: '#010b10', panel: '#05202a', accent: '#00f5d4', accent2: '#00bbf9', glow: 'rgba(0,245,212,.22)', text: '#e6fffb' },
    { id: 'twilight-tide', name: 'Twilight Tide', category: 'Water Dark', mode: 'dark', bg: '#050d18', panel: '#0a1b2e', accent: '#4cc9f0', accent2: '#7ee8fa', glow: 'rgba(76,201,240,.2)', text: '#eaf6ff' },
    { id: 'navy-current', name: 'Navy Current', category: 'Water Dark', mode: 'dark', bg: '#040e16', panel: '#0a1c2a', accent: '#2ec4b6', accent2: '#cbf3f0', glow: 'rgba(46,196,182,.2)', text: '#e8fbf8' },
    { id: 'moonlit-ocean', name: 'Moonlit Ocean', category: 'Water Dark', mode: 'dark', bg: '#030a12', panel: '#0a1826', accent: '#38bdf8', accent2: '#a5f3fc', glow: 'rgba(56,189,248,.2)', text: '#eff9ff' },
    { id: 'clean-deriv-red', name: 'Clean Deriv Red', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#f7f8fa', accent: '#ff444f', accent2: '#111827', glow: 'rgba(255,68,79,.14)', text: '#111827' },
    { id: 'fintech-blue', name: 'Fintech Blue', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#eef6ff', accent: '#2563eb', accent2: '#0f172a', glow: 'rgba(37,99,235,.14)', text: '#0f172a' },
    { id: 'success-green', name: 'Success Green', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#effaf4', accent: '#00a86b', accent2: '#102018', glow: 'rgba(0,168,107,.14)', text: '#102018' },
    { id: 'platinum-slate', name: 'Platinum Slate', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#f2f4f7', accent: '#475569', accent2: '#0f172a', glow: 'rgba(71,85,105,.14)', text: '#0f172a' },
    { id: 'executive-gold', name: 'Executive Gold', category: 'Premium Light', mode: 'light', bg: '#fffdf7', panel: '#f8f1df', accent: '#c28b00', accent2: '#1f2937', glow: 'rgba(194,139,0,.16)', text: '#1f2937' },
    { id: 'signal-cyan', name: 'Signal Cyan', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#eefcff', accent: '#0891b2', accent2: '#111827', glow: 'rgba(8,145,178,.14)', text: '#111827' },
    { id: 'soft-rose', name: 'Soft Rose', category: 'Premium Light', mode: 'light', bg: '#fffafa', panel: '#fff1f3', accent: '#e11d48', accent2: '#1f2937', glow: 'rgba(225,29,72,.14)', text: '#1f2937' },
    { id: 'trust-indigo', name: 'Trust Indigo', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#f3f4ff', accent: '#4f46e5', accent2: '#111827', glow: 'rgba(79,70,229,.14)', text: '#111827' },
    { id: 'market-teal', name: 'Market Teal', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#eefcf8', accent: '#0f766e', accent2: '#10201d', glow: 'rgba(15,118,110,.14)', text: '#10201d' },
    { id: 'minimal-red-black', name: 'Minimal Red Black', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#f5f5f5', accent: '#e31b2f', accent2: '#111111', glow: 'rgba(227,27,47,.14)', text: '#111111' },
    { id: 'ivory-royale', name: 'Ivory Royale', category: 'Premium Light', mode: 'light', bg: '#fffef9', panel: '#f6f1e4', accent: '#a67c2e', accent2: '#1f2a44', glow: 'rgba(166,124,46,.16)', text: '#241d10' },
    { id: 'marble-sky', name: 'Marble Sky', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#eef3f9', accent: '#2f6fdf', accent2: '#0f2a52', glow: 'rgba(47,111,223,.14)', text: '#101c2c' },
    { id: 'champagne-cream', name: 'Champagne Cream', category: 'Premium Light', mode: 'light', bg: '#fffcf5', panel: '#f7eedd', accent: '#c9a227', accent2: '#3f4a5a', glow: 'rgba(201,162,39,.16)', text: '#2c2415' },
    { id: 'nautical-light', name: 'Nautical Light', category: 'Premium Light', mode: 'light', bg: '#ffffff', panel: '#edf2f7', accent: '#1d5b8c', accent2: '#e07a5f', glow: 'rgba(29,91,140,.14)', text: '#12212e' },
    { id: 'deriv-dark-red', name: 'Deriv Dark Red', category: 'Premium Dark', mode: 'dark', bg: '#08090b', panel: '#121417', accent: '#ff444f', accent2: '#f8fafc', glow: 'rgba(255,68,79,.18)', text: '#f8fafc' },
    { id: 'graphite-blue', name: 'Graphite Blue', category: 'Premium Dark', mode: 'dark', bg: '#070b12', panel: '#101827', accent: '#3b82f6', accent2: '#e5e7eb', glow: 'rgba(59,130,246,.18)', text: '#e5e7eb' },
    { id: 'wealth-green', name: 'Wealth Green', category: 'Premium Dark', mode: 'dark', bg: '#050b08', panel: '#101812', accent: '#10b981', accent2: '#ecfdf5', glow: 'rgba(16,185,129,.18)', text: '#ecfdf5' },
    { id: 'black-platinum', name: 'Black Platinum', category: 'Premium Dark', mode: 'dark', bg: '#070707', panel: '#141414', accent: '#94a3b8', accent2: '#f8fafc', glow: 'rgba(148,163,184,.18)', text: '#f8fafc' },
    { id: 'dark-gold', name: 'Dark Gold', category: 'Premium Dark', mode: 'dark', bg: '#0b0905', panel: '#171308', accent: '#f5b700', accent2: '#fff8e1', glow: 'rgba(245,183,0,.18)', text: '#fff8e1' },
    { id: 'cyber-teal', name: 'Cyber Teal', category: 'Premium Dark', mode: 'dark', bg: '#050b0c', panel: '#0d181a', accent: '#06b6d4', accent2: '#e0faff', glow: 'rgba(6,182,212,.18)', text: '#e0faff' },
    { id: 'red-velvet', name: 'Red Velvet', category: 'Premium Dark', mode: 'dark', bg: '#0c0507', panel: '#190c10', accent: '#e11d48', accent2: '#fff1f2', glow: 'rgba(225,29,72,.18)', text: '#fff1f2' },
    { id: 'indigo-pro', name: 'Indigo Pro', category: 'Premium Dark', mode: 'dark', bg: '#080713', panel: '#121026', accent: '#6366f1', accent2: '#eef2ff', glow: 'rgba(99,102,241,.18)', text: '#eef2ff' },
    { id: 'emerald-pro', name: 'Emerald Pro', category: 'Premium Dark', mode: 'dark', bg: '#050907', panel: '#0e1712', accent: '#059669', accent2: '#ecfdf5', glow: 'rgba(5,150,105,.18)', text: '#ecfdf5' },
    { id: 'black-red-elite', name: 'Black Red Elite', category: 'Premium Dark', mode: 'dark', bg: '#050505', panel: '#111111', accent: '#dc2626', accent2: '#f5f5f5', glow: 'rgba(220,38,38,.18)', text: '#f5f5f5' },
    { id: 'obsidian-gold', name: 'Obsidian Gold', category: 'Premium Dark', mode: 'dark', bg: '#0a0906', panel: '#161309', accent: '#d4af37', accent2: '#f2e8c9', glow: 'rgba(212,175,55,.18)', text: '#f7f1e1' },
    { id: 'noir-emerald', name: 'Noir Emerald', category: 'Premium Dark', mode: 'dark', bg: '#050a08', panel: '#0e1a14', accent: '#34d399', accent2: '#d1fae5', glow: 'rgba(52,211,153,.18)', text: '#ecfdf5' },
    { id: 'royal-sapphire', name: 'Royal Sapphire', category: 'Premium Dark', mode: 'dark', bg: '#060a14', panel: '#0d1628', accent: '#4f7cff', accent2: '#dbe4ff', glow: 'rgba(79,124,255,.2)', text: '#eef2ff' },
    { id: 'velvet-noir', name: 'Velvet Noir', category: 'Premium Dark', mode: 'dark', bg: '#0a0608', panel: '#1a1014', accent: '#b76e79', accent2: '#f4dcd8', glow: 'rgba(183,110,121,.2)', text: '#f9edef' },
];

const CUSTOM_THEME_VARIABLES = [
    '--brand-primary',
    '--brand-secondary',
    '--brand-red-coral',
    '--button-primary-default',
    '--button-primary-hover',
    '--button-primary-light-default',
    '--button-primary-light-hover',
    '--button-tertiary-hover',
    '--border-active',
    '--fill-active',
    '--text-profit-success',
    '--general-main-1',
    '--general-main-2',
    '--general-main-3',
    '--general-section-1',
    '--general-section-2',
    '--general-section-3',
    '--general-hover',
    '--state-hover',
    '--border-normal',
    '--border-divider',
    '--text-general',
    '--text-prominent',
    '--text-less-prominent',
    '--theme-premium-glow',
];

export const getThemePresetById = (id?: string | null) =>
    THEME_PRESETS.find(preset => preset.id === id) || DEFAULT_THEME_PRESETS[0];

// ---------------------------------------------------------------------------
// Scoped themes (navigation bar / Home tab)
//
// The navigation bar (.dc-tabs--main__tabs) and the Home tab (.smart-home)
// carry their own color definitions and therefore need their own dedicated
// theme selection in the Color Modes & Themes menu. Each scope resolves its
// own target element and stores its preset id under its own localStorage key;
// when no preset is stored for a scope, the target simply inherits the
// app-wide theme from <body> exactly as before.
// ---------------------------------------------------------------------------

export type TThemeScope = 'app' | 'navbar' | 'home';
export type TScopedThemeTarget = Exclude<TThemeScope, 'app'>;

export const THEME_SCOPE_STORAGE_KEYS: Record<TThemeScope, string> = {
    app: THEME_PRESET_STORAGE_KEY,
    navbar: 'theme_preset_navbar',
    home: 'theme_preset_home',
};

export const THEME_SCOPE_TARGET_SELECTORS: Record<TScopedThemeTarget, string> = {
    navbar: '.dc-tabs--main__tabs',
    home: '.smart-home',
};

export const getScopedThemePresetId = (scope: TScopedThemeTarget) => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(THEME_SCOPE_STORAGE_KEYS[scope]);
};

// Pure color helpers: every THEME_PRESETS color is a #rgb/#rrggbb literal, but
// non-hex inputs (rgb()/rgba()/named colors from future presets) pass through
// untouched so a malformed value can never blank a surface.
const parseHexColor = (color: string) => {
    const hex = color.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(hex)) return null;
    const channels =
        hex.length === 3
            ? hex.split('').map(channel => parseInt(channel + channel, 16))
            : [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    return channels;
};

export const hexToRgba = (color: string, alpha: number) => {
    const channels = parseHexColor(color);
    if (!channels) return color;
    return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`;
};

export const mixHex = (base: string, tint: string, weight: number) => {
    const baseChannels = parseHexColor(base);
    const tintChannels = parseHexColor(tint);
    if (!baseChannels || !tintChannels) return base;
    const mixed = baseChannels.map(
        (channel, index) => Math.round(channel * (1 - weight) + tintChannels[index] * weight)
    );
    return `#${mixed.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
};

// The navigation bar reads the --primary-navigation-* custom properties that
// main.scss defines with the original navy palette; the derived values below
// override them inline on the live element for the chosen preset.
export const deriveNavbarThemeVariables = (preset: TThemePreset): Record<string, string> => ({
    '--primary-navigation-background': preset.bg,
    '--primary-navigation-active': preset.panel,
    '--primary-navigation-icon': preset.accent,
    '--primary-navigation-text': preset.text,
    '--primary-navigation-hover': hexToRgba(preset.accent, 0.09),
    '--primary-navigation-divider': hexToRgba(preset.accent, 0.16),
});

// The Home tab reads the --smart-home-* custom properties that dashboard.scss
// defines with the original light-pink/blue literals as fallbacks, so the
// default (no dedicated Home theme) look is byte-identical to before.
export const deriveSmartHomeThemeVariables = (preset: TThemePreset): Record<string, string> => ({
    '--smart-home-bg-1': mixHex(preset.bg, preset.accent, 0.04),
    '--smart-home-bg-2': preset.bg,
    '--smart-home-bg-3': mixHex(preset.bg, preset.accent2, 0.05),
    '--smart-home-glow-1': hexToRgba(preset.accent, 0.2),
    '--smart-home-glow-2': hexToRgba(preset.accent2, 0.2),
    '--smart-home-text': preset.text,
    '--smart-home-muted': hexToRgba(preset.text, 0.66),
    '--smart-home-bell-bg': hexToRgba(preset.bg, 0.82),
    '--smart-home-bell-border': hexToRgba(preset.text, 0.08),
    '--smart-home-bell-shadow': hexToRgba(preset.accent2, 0.12),
    '--smart-home-bell-count-bg': preset.accent,
    '--smart-home-balance': preset.accent2,
    '--smart-home-notifications-bg': hexToRgba(preset.bg, 0.96),
    '--smart-home-notifications-border': hexToRgba(preset.text, 0.1),
    '--smart-home-notifications-shadow': hexToRgba(preset.text, 0.18),
    '--smart-home-link': preset.accent2,
    '--smart-home-notification-card-bg': preset.bg,
    '--smart-home-unread-border': hexToRgba(preset.accent, 0.45),
    '--smart-home-unread-inset': preset.accent,
    '--smart-home-logo-shadow': hexToRgba(preset.accent, 0.22),
    '--smart-home-eyebrow': preset.accent,
    '--smart-home-card-bg': hexToRgba(preset.bg, 0.78),
    '--smart-home-card-border': hexToRgba(preset.text, 0.09),
    '--smart-home-card-shadow': hexToRgba(preset.accent2, 0.11),
    '--smart-home-card-caption': hexToRgba(preset.text, 0.62),
    '--smart-home-card-hover-border': hexToRgba(preset.accent, 0.28),
    '--smart-home-card-hover-shadow': hexToRgba(preset.accent2, 0.16),
    '--smart-home-comp-border': hexToRgba(preset.accent2, 0.32),
    '--smart-home-comp-badge': preset.accent2,
    '--smart-home-comp-active-bg': `linear-gradient(135deg, ${hexToRgba(preset.text, 0.96)}, ${hexToRgba(preset.accent2, 0.9)})`,
    '--smart-home-comp-active-border': hexToRgba(preset.accent2, 0.6),
    '--smart-home-comp-active-shadow': hexToRgba(preset.accent2, 0.18),
});

export const deriveScopedThemeVariables = (scope: TScopedThemeTarget, preset: TThemePreset) =>
    scope === 'navbar' ? deriveNavbarThemeVariables(preset) : deriveSmartHomeThemeVariables(preset);

const getScopedThemeTarget = (scope: TScopedThemeTarget) =>
    (typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(THEME_SCOPE_TARGET_SELECTORS[scope]));

const removeScopedThemeVariables = (target: HTMLElement, scope: TScopedThemeTarget) => {
    const neutralPreset = DEFAULT_THEME_PRESETS[0];
    Object.keys(deriveScopedThemeVariables(scope, neutralPreset)).forEach(variable =>
        target.style.removeProperty(variable)
    );
    target.removeAttribute('data-theme-preset');
    target.classList.remove('theme--light', 'theme--dark');
};

// Resolves the active app-wide preset id with the same precedence the theme
// selector uses: the stored preset, else the stored light/dark mode, else the
// app default (light).
export const getActiveAppThemePresetId = () => {
    if (typeof window === 'undefined') return DEFAULT_THEME_PRESETS[0].id;
    return (
        localStorage.getItem(THEME_PRESET_STORAGE_KEY) ||
        (localStorage.getItem('theme') === 'dark' ? 'default-dark' : 'default-light')
    );
};

// The navigation bar's default theme IS the Whole App theme — which is light
// by default — so with no dedicated navbar preset chosen, the bar is painted
// with the app preset's colors instead of a hardcoded fallback. Nothing is
// persisted here; picking a dedicated navbar preset always wins.
const applyNavbarFollowTheme = () => {
    const target = getScopedThemeTarget('navbar');
    if (!target) return;

    const appPreset = getThemePresetById(getActiveAppThemePresetId());
    removeScopedThemeVariables(target, 'navbar');
    target.classList.toggle('theme--light', appPreset.mode === 'light');
    target.classList.toggle('theme--dark', appPreset.mode === 'dark');
    Object.entries(deriveNavbarThemeVariables(appPreset)).forEach(([variable, value]) =>
        target.style.setProperty(variable, value)
    );
};

// Applies the scope's stored (or explicitly passed) preset to its live target
// element. When the target is not mounted (e.g. the Home tab while the user is
// on another tab), the choice is still persisted and takes effect the moment
// the target mounts (main.tsx / home.tsx re-apply on mount).
export const applyScopedThemePreset = (scope: TScopedThemeTarget, presetId?: string | null) => {
    if (typeof document === 'undefined') return null;

    const scopeKey = THEME_SCOPE_STORAGE_KEYS[scope];
    const requestedId = presetId ?? localStorage.getItem(scopeKey);
    if (!requestedId) {
        // Without a stored preset the navigation bar follows the Whole App
        // theme (light by default); the Home tab keeps its original look.
        if (scope === 'navbar') applyNavbarFollowTheme();
        return null;
    }

    const preset = getThemePresetById(requestedId);
    localStorage.setItem(scopeKey, preset.id);

    const target = getScopedThemeTarget(scope);
    if (!target) return preset;

    removeScopedThemeVariables(target, scope);
    target.classList.toggle('theme--light', preset.mode === 'light');
    target.classList.toggle('theme--dark', preset.mode === 'dark');
    target.dataset.themePreset = preset.id;
    Object.entries(deriveScopedThemeVariables(scope, preset)).forEach(([variable, value]) =>
        target.style.setProperty(variable, value)
    );

    return preset;
};

// "Reset to app theme": drops the scope's stored preset and returns its target
// to inheriting the app-wide theme from <body>.
export const clearScopedThemePreset = (scope: TScopedThemeTarget) => {
    if (typeof window !== 'undefined') localStorage.removeItem(THEME_SCOPE_STORAGE_KEYS[scope]);
    if (typeof document === 'undefined') return;
    const target = getScopedThemeTarget(scope);
    if (target) removeScopedThemeVariables(target, scope);
    // "Reset to app theme" restores the follow look immediately for the
    // navigation bar; the Home tab returns to its original hardcoded look.
    if (scope === 'navbar') applyNavbarFollowTheme();
};

export const getThemePresetCategories = () =>
    THEME_PRESETS.reduce<Record<string, TThemePreset[]>>((categories, preset) => {
        categories[preset.category] = categories[preset.category] || [];
        categories[preset.category].push(preset);
        return categories;
    }, {});

export const clearCustomThemeVariables = (target: HTMLElement) => {
    CUSTOM_THEME_VARIABLES.forEach(variable => target.style.removeProperty(variable));
    target.removeAttribute('data-theme-preset');
};

export const applyThemePreset = (presetId?: string | null) => {
    if (typeof document === 'undefined') return DEFAULT_THEME_PRESETS[0];

    const preset = getThemePresetById(presetId || localStorage.getItem(THEME_PRESET_STORAGE_KEY));
    const target = document.body;
    clearCustomThemeVariables(target);

    target.classList.toggle('theme--light', preset.mode === 'light');
    target.classList.toggle('theme--dark', preset.mode === 'dark');
    target.dataset.themePreset = preset.id;
    localStorage.setItem('theme', preset.mode);
    localStorage.setItem(THEME_PRESET_STORAGE_KEY, preset.id);

    // Keep the navigation bar locked to the Whole App theme while the user
    // has not chosen a dedicated navigation-bar theme (runs for default and
    // custom presets alike).
    if (!localStorage.getItem(THEME_SCOPE_STORAGE_KEYS.navbar)) {
        applyNavbarFollowTheme();
    }

    if (preset.id.startsWith('default-')) {
        return preset;
    }

    const mutedText = preset.mode === 'dark' ? 'rgba(248, 250, 252, 0.72)' : 'rgba(17, 24, 39, 0.72)';
    const border = preset.mode === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(17, 24, 39, 0.12)';
    const hover = preset.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(17, 24, 39, 0.06)';
    const lightAccent = preset.mode === 'dark' ? `${preset.accent}33` : `${preset.accent}1f`;

    target.style.setProperty('--brand-primary', preset.accent);
    target.style.setProperty('--brand-secondary', preset.accent2);
    target.style.setProperty('--brand-red-coral', preset.accent);
    target.style.setProperty('--button-primary-default', preset.accent);
    target.style.setProperty('--button-primary-hover', preset.accent);
    target.style.setProperty('--button-primary-light-default', lightAccent);
    target.style.setProperty('--button-primary-light-hover', lightAccent);
    target.style.setProperty('--button-tertiary-hover', lightAccent);
    target.style.setProperty('--border-active', preset.accent2);
    target.style.setProperty('--fill-active', preset.accent2);
    target.style.setProperty('--text-profit-success', preset.accent2);
    target.style.setProperty('--general-main-1', preset.bg);
    target.style.setProperty('--general-main-2', preset.bg);
    target.style.setProperty('--general-main-3', preset.panel);
    target.style.setProperty('--general-section-1', preset.panel);
    target.style.setProperty('--general-section-2', preset.panel);
    target.style.setProperty('--general-section-3', preset.panel);
    target.style.setProperty('--general-hover', hover);
    target.style.setProperty('--state-hover', hover);
    target.style.setProperty('--border-normal', border);
    target.style.setProperty('--border-divider', border);
    target.style.setProperty('--text-general', preset.text);
    target.style.setProperty('--text-prominent', preset.text);
    target.style.setProperty('--text-less-prominent', mutedText);
    target.style.setProperty('--theme-premium-glow', preset.glow);

    return preset;
};
