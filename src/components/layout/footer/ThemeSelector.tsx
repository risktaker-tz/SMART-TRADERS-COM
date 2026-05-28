import { getThemePresetCategories, THEME_PRESET_STORAGE_KEY } from '@/utils/theme-presets';
import './theme-selector.scss';

type TThemeSelectorProps = {
    activePresetId: string;
    onClose: () => void;
    onSelect: (preset_id: string) => void;
};

const CATEGORY_ORDER = ['Default', 'Neon Glass Light', 'Neon Glass Dark', 'Premium Light', 'Premium Dark'];

const ThemeSelector = ({ activePresetId, onClose, onSelect }: TThemeSelectorProps) => {
    const categories = getThemePresetCategories();

    return (
        <div className='theme-selector' role='dialog' aria-modal='true' aria-label='Color Modes & Themes'>
            <button className='theme-selector__backdrop' type='button' aria-label='Close themes' onClick={onClose} />
            <div className='theme-selector__panel'>
                <div className='theme-selector__header'>
                    <div>
                        <h2>Color Modes & Themes</h2>
                        <p>Choose a premium color style. This only changes CSS colors and keeps app performance intact.</p>
                    </div>
                    <button type='button' className='theme-selector__close' onClick={onClose} aria-label='Close'>
                        ×
                    </button>
                </div>

                <div className='theme-selector__content'>
                    {CATEGORY_ORDER.map(category => (
                        <section className='theme-selector__group' key={category}>
                            <h3>{category}</h3>
                            <div className='theme-selector__grid'>
                                {categories[category]?.map(preset => {
                                    const isActive = preset.id === activePresetId;

                                    return (
                                        <button
                                            type='button'
                                            className={`theme-selector__card ${isActive ? 'theme-selector__card--active' : ''}`}
                                            key={preset.id}
                                            onClick={() => onSelect(preset.id)}
                                            style={{
                                                ['--theme-bg' as string]: preset.bg,
                                                ['--theme-panel' as string]: preset.panel,
                                                ['--theme-accent' as string]: preset.accent,
                                                ['--theme-accent-2' as string]: preset.accent2,
                                                ['--theme-text' as string]: preset.text,
                                                ['--theme-glow' as string]: preset.glow,
                                            }}
                                        >
                                            <span className='theme-selector__preview'>
                                                <span className='theme-selector__chart' />
                                                <span className='theme-selector__profit'>+24%</span>
                                            </span>
                                            <span className='theme-selector__meta'>
                                                <strong>{preset.name}</strong>
                                                <span>{preset.mode === 'dark' ? 'Dark mode' : 'Light mode'}</span>
                                            </span>
                                            <span className='theme-selector__swatches'>
                                                {[preset.bg, preset.panel, preset.accent, preset.accent2].map(color => (
                                                    <span key={color} style={{ background: color }} />
                                                ))}
                                            </span>
                                            {isActive && <span className='theme-selector__selected'>Selected</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            </div>
        </div>
    );
};

export const getActiveThemePresetId = () => {
    if (typeof window === 'undefined') return 'default-light';
    return localStorage.getItem(THEME_PRESET_STORAGE_KEY) || (localStorage.getItem('theme') === 'dark' ? 'default-dark' : 'default-light');
};

export default ThemeSelector;
