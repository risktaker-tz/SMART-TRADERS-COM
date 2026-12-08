const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const read = path => fs.readFileSync(new URL('../' + path, `file://${__filename}`), 'utf8');
const script = read('public/admin-install.js');
const origin = 'https://dsmarttraders.com';
const run = async ({ standalone = false, installed = [], install, path = '/admin_tz/install', userAgent = 'Android' } = {}) => {
    const elements = new Map(['install', 'status', 'copy-link'].map(key => [key, {
        hidden: true, textContent: '', disabled: false, listeners: new Map(),
        addEventListener(name, listener) { this.listeners.set(name, listener); },
        click() { return this.listeners.get('click')(); },
    }]));
    const matches = mode => mode === '(display-mode: standalone)' && standalone;
    const listeners = new Map();
    let replaced;
    let copied;
    const navigator = { userAgent, standalone, getInstalledRelatedApps: async () => installed, install,
        clipboard: { writeText: async url => { copied = url; } } };
    const window = { location: { origin, pathname: path, replace(url) { replaced = url; } },
        addEventListener(name, callback) { listeners.set(name, callback); },
        matchMedia: mode => ({ matches: matches(mode) }) };
    vm.runInNewContext(script, { window, navigator, document: { getElementById: id => elements.get(id) }, URL });
    await new Promise(resolve => setImmediate(resolve));
    return {
        button: elements.get('install'), status: elements.get('status'), copy: elements.get('copy-link'),
        trigger: (name, event) => listeners.get(name)?.(event),
        get copied() { return copied; }, get replaced() { return replaced; },
    };
};

test('Main Admin has its original app ID, a narrow scope and its own install document', () => {
    const admin = JSON.parse(read('public/admin-manifest.json'));
    const main = JSON.parse(read('public/manifest.json'));
    const vercel = JSON.parse(read('vercel.json'));
    assert.equal(admin.id, '/admin_tz');
    assert.notEqual(admin.id, main.id);
    assert.equal(admin.scope, '/admin_tz');
    assert.ok(admin.start_url.startsWith(admin.scope));
    assert.ok(!'/premium'.startsWith(admin.scope));
    assert.equal(admin.related_applications[0].url, '/admin-manifest.json');
    assert.equal(admin.prefer_related_applications, false);
    const rewrite = vercel.rewrites.findIndex(({ source }) => source === '/admin_tz/install');
    assert.ok(rewrite >= 0 && rewrite < vercel.rewrites.findIndex(({ source }) => source === '/(.*)'));
    assert.equal(vercel.rewrites[rewrite].destination, '/admin-install.html');
    assert.match(read('public/admin-install.html'), /rel="manifest" href="\/admin-manifest.json"/);
    assert.match(read('src/pages/admin_tz/AdminLayout.tsx'), /window.open\('\/admin_tz\/install'/);
});

test('Admin has separate launcher and Apple icon assets without altering the public icon references', () => {
    const admin = JSON.parse(read('public/admin-manifest.json'));
    const main = JSON.parse(read('public/manifest.json'));
    assert.ok(main.icons.every(icon => !icon.src.includes('main-admin')));
    for (const size of [180, 192, 512]) {
        const path = `/custom-logos/main-admin-${size}.png`;
        const png = fs.readFileSync(new URL('../public' + path, `file://${__filename}`));
        assert.equal(png.readUInt32BE(16), size);
        assert.equal(png.readUInt32BE(20), size);
        if (size === 180) assert.match(read('public/admin-install.html'), /rel="apple-touch-icon" href="\/custom-logos\/main-admin-180.png"/);
        else assert.ok(admin.icons.some(icon => icon.src === path && icon.sizes === `${size}x${size}`));
    }
});

test('an installed outer app or legacy .site entry never disables Main Admin install', async () => {
    const ui = await run({ standalone: true, installed: [
        { platform: 'webapp', id: '/', url: '/manifest.json' },
        { platform: 'webapp', id: '/premium/', url: '/premium/manifest.json' },
        { platform: 'webapp', id: '/premium/adminTZ', url: '/premium/admin-manifest.json' },
        { platform: 'webapp', id: 'https://dsmarttraders.site/admin_tz', url: 'https://dsmarttraders.site/admin-manifest.json' },
    ] });
    assert.equal(ui.button.disabled, false);
    assert.match(ui.status.textContent, /in your browser/);
    ui.trigger('appinstalled');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ui.button.disabled, false);
    await ui.copy.click();
    assert.equal(ui.copied, origin + '/admin_tz/install');
});

test('only the browser-confirmed Main Admin identity is marked installed', async () => {
    const ui = await run({ installed: [
        { platform: 'webapp', id: origin + '/admin_tz', url: origin + '/admin-manifest.json' },
    ] });
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.button.textContent, 'Admin App Installed');
});

test('Main Admin event drives install even inside another standalone app window', async () => {
    const ui = await run({ standalone: true });
    let prompts = 0;
    let prevented = false;
    ui.trigger('beforeinstallprompt', { preventDefault() { prevented = true; }, prompt: async () => {
        prompts++;
        ui.trigger('appinstalled');
    }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    await ui.button.click();
    assert.equal(prevented, true);
    assert.equal(prompts, 1);
    assert.equal(ui.button.textContent, 'Admin App Installed');
});

test('Web Install API targets the linked manifest and does not report another app installed', async () => {
    const wrong = await run({ install: async () => ({ manifestId: origin + '/' }) });
    await wrong.button.click();
    assert.equal(wrong.button.disabled, false);
    let calls = 0;
    const correct = await run({ install: async (...args) => {
        calls++;
        assert.deepEqual(args, []);
        return { manifestId: origin + '/admin_tz' };
    } });
    await correct.button.click();
    assert.equal(calls, 1);
    assert.equal(correct.button.textContent, 'Admin App Installed');
});

test('cancelling installation keeps the button available', async () => {
    const ui = await run();
    ui.trigger('beforeinstallprompt', { preventDefault() {}, prompt: async () => {},
        userChoice: Promise.resolve({ outcome: 'dismissed' }) });
    await ui.button.click();
    assert.match(ui.status.textContent, /cancelled/);
    assert.equal(ui.button.disabled, false);
});

test('Safari without native prompts offers Add to Home Screen; the old path redirects', async () => {
    const safari = await run({ userAgent: 'iPhone' });
    assert.match(safari.status.textContent, /Share.*Add to Home Screen/);
    await safari.button.click();
    assert.equal(safari.button.disabled, false);
    const old = await run({ path: '/admin-install.html' });
    assert.equal(old.replaced, origin + '/admin_tz/install');
});
