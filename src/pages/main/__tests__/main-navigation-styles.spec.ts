import fs from 'node:fs';
import path from 'node:path';

const mainStyles = fs.readFileSync(path.resolve(__dirname, '../main.scss'), 'utf8');

describe('primary navigation style isolation', () => {
    it('keeps the selected navigation item identifiable without the cyan underline', () => {
        expect(mainStyles).toContain('&.dc-tabs__item--is-scrollable-and-active::after');
        expect(mainStyles).toMatch(/&\.dc-tabs__item--is-scrollable-and-active::after\s*\{\s*display:\s*none;/);
    });

    it('applies scrollbar sizing only to the primary navigation header', () => {
        expect(mainStyles).toContain('.dc-tabs__list--main__tabs > .dc-themed-scrollbars-wrapper');
        expect(mainStyles).not.toMatch(/^\s*\.dc-themed-scrollbars-wrapper\s*\{/m);
    });
});
