import { runInvisibleEvents } from '../utils';
import { localize } from '@deriv-com/translations';
import { withPreservedBlockLayout } from '../../utils/block-layout';

const applySmartSymbolDropdownClasses = field => {
    const option_meta = field.__smartDropdownOptionMeta;
    const menu = field.menu_;

    if (!option_meta || !menu || typeof menu.getChildCount !== 'function') {
        return;
    }

    const menu_element = menu.getElement?.();
    const rendered_items = Array.from(menu_element?.querySelectorAll?.('.goog-menuitem') || []);

    for (let index = 0; index < menu.getChildCount(); index++) {
        const child = menu.getChildAt(index);
        const value = child?.getValue?.() || field.menuGenerator_?.[index]?.[1];
        const element = child?.getElement?.() || rendered_items[index];
        const meta = value ? option_meta[value] : null;

        if (!element || !meta?.is_market_symbol) {
            continue;
        }

        element.classList.remove('smart-symbol-option--active', 'smart-symbol-option--extended');
        element.classList.add(meta.is_extended ? 'smart-symbol-option--extended' : 'smart-symbol-option--active');
    }
};

if (!window.Blockly.FieldDropdown.prototype.__smartSymbolDropdownStylePatch) {
    const original_show_editor = window.Blockly.FieldDropdown.prototype.showEditor_;

    if (typeof original_show_editor === 'function') {
        window.Blockly.FieldDropdown.prototype.showEditor_ = function (...args) {
            const result = original_show_editor.apply(this, args);

            setTimeout(() => applySmartSymbolDropdownClasses(this), 0);
            setTimeout(() => applySmartSymbolDropdownClasses(this), 80);

            return result;
        };

        window.Blockly.FieldDropdown.prototype.__smartSymbolDropdownStylePatch = true;
    }
}

window.Blockly.FieldDropdown.prototype.updateOptions = function (dropdown_options, options = {}) {
    // A metadata refresh must not dismiss a different field the user is editing.
    window.Blockly.DropDownDiv.hideIfOwner(this, true);

    this.__smartDropdownOptionMeta = options.option_meta || null;

    // Blockly won't actually fire an event if the oldValue and newValue are the same. This prop
    // sets the event's oldValue to an empty string so it's always executed.
    let previous_value = this.getValue();

    if (options.should_pretend_empty) {
        previous_value = '';
    }

    // Set a flag indicating whether the default value passed to this function is available in the newly
    // set dropdown options, if false the default option will be the first available one.
    const has_default_value = dropdown_options.findIndex(item => item[1] === options.default_value) !== -1;
    const block = this.sourceBlock_;
    const hydrating = /^dbot-load/.test(options.event_group || '') ||
        block?.workspace?.strategy_is_loading || block?.restoringStrategy_;
    const unavailable = hydrating && options.default_value != null && String(options.default_value) !== '' && !has_default_value;
    // Metadata can refresh repeatedly while retaining the same saved selection.
    // Keep its undecorated label so the warning prefix is applied exactly once.
    const previousLabel = unavailable ? (
        this.__strategyUnavailableValue === String(options.default_value)
            ? this.__strategyUnavailableLabel ?? String(options.default_value)
            : this.getOptions(false).find(item => item[1] === options.default_value)?.[0]
    ) : null;
    this.__strategyUnavailableValue = unavailable ? String(options.default_value) : undefined;
    this.__strategyUnavailableLabel = unavailable ? (
        typeof previousLabel === 'string' ? previousLabel : String(options.default_value)
    ) : undefined;
    this.menuGenerator_ = unavailable ? [...dropdown_options, [
        localize('Unavailable: {{ saved_selection }}', {
            saved_selection: this.__strategyUnavailableLabel,
        }), options.default_value,
    ]] : dropdown_options;
    block?.setWarningText?.(unavailable ?
        localize('A saved selection is currently unavailable. Choose a supported option before running.') : null,
    'strategy-dropdown-' + this.name);

    const updateValue = () => runInvisibleEvents(() => {
        if (has_default_value || unavailable) {
            this.setValue(options.default_value);
        } else if (dropdown_options.length > 0) {
            // Default to first if option isn't available.
            this.setValue(this.menuGenerator_[0][1]);
        } else {
            this.setValue(previous_value);
        }
    });
    if (block) withPreservedBlockLayout(block, hydrating, updateValue);
    else updateValue();

    // If "should_trigger_event" prop is omitted or set to true, fire an event.
    if (!options.should_trigger_event || options.should_trigger_event === true) {
        const event = new window.Blockly.Events.BlockChange(
            this.sourceBlock_,
            'field',
            this.name,
            previous_value,
            this.getValue()
        );
        event.recordUndo = false;
        event.group = options.event_group;
        window.Blockly.Events.fire(event);
    }
};
