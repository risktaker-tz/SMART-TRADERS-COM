(() => {
    const installPath = '/admin_tz/install';
    const installUrl = new URL(installPath, window.location.origin).href;
    const appId = new URL('/admin_tz', window.location.origin).href;
    const manifestUrl = new URL('/admin-manifest.json', window.location.origin).href;
    if (window.location.pathname === '/admin-install.html') {
        window.location.replace(installUrl);
        return;
    }

    const button = document.getElementById('install');
    const status = document.getElementById('status');
    const copyLink = document.getElementById('copy-link');
    const isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let installPrompt = null;
    let installing = false;
    let installed = false;

    // A public or Premium app window can also be standalone. Use this only
    // to offer browser instructions, never as proof that Main Admin is installed.
    const isAppWindow = () =>
        window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const browserHelp = () => isAppWindow()
        ? 'Open the Admin install link in your browser, not in an installed app, then use the install option there.'
        : isAppleMobile
            ? 'In Safari, use Share → Add to Home Screen.'
            : 'In Chrome or Edge, open the browser menu and choose Install app or Add to Home screen.';
    const normaliseUrl = value => {
        try { return typeof value === 'string' && value ? new URL(value, window.location.origin).href : null; }
        catch { return null; }
    };
    const isAdminApp = app => app?.platform === 'webapp' &&
        (app.id ? normaliseUrl(app.id) === appId && (!app.url || normaliseUrl(app.url) === manifestUrl)
            : normaliseUrl(app.url) === manifestUrl);
    const showInstalled = () => {
        installed = true;
        button.disabled = true;
        button.textContent = 'Admin App Installed';
        copyLink.hidden = true;
        status.textContent = 'The Smart Traders Admin app is installed and ready.';
    };
    const checkTargetInstallation = async () => {
        if (typeof navigator.getInstalledRelatedApps !== 'function') return;
        try {
            const apps = await navigator.getInstalledRelatedApps();
            if (Array.isArray(apps) && apps.some(isAdminApp)) showInstalled();
        } catch {
            // Some browsers cannot query installed PWAs. Keep installation available.
        }
    };

    status.textContent = browserHelp();
    copyLink.hidden = typeof navigator.clipboard?.writeText !== 'function';

    window.addEventListener('beforeinstallprompt', event => {
        if (installed) return;
        event.preventDefault();
        installPrompt = event;
        status.textContent = 'Install Smart Traders Admin separately from your other Smart Traders apps.';
    });
    window.addEventListener('appinstalled', () => {
        // This document has only the Admin manifest. Trust the event for an
        // explicit targeted prompt; otherwise confirm the app's exact identity.
        if (installing) showInstalled();
        else void checkTargetInstallation();
    });
    window.addEventListener('focus', () => { if (!installed) void checkTargetInstallation(); });
    void checkTargetInstallation();

    // Keep the existing main worker without modifying public PWA behavior.
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {});
    }

    copyLink.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(installUrl);
            status.textContent = 'Link copied. Paste it into your browser to install Smart Traders Admin.';
        } catch {
            status.textContent = `Open this address in your browser: ${installUrl}`;
        }
    });

    button.addEventListener('click', async () => {
        if (installed || installing) return;
        const prompt = installPrompt;
        installPrompt = null;
        installing = true;
        button.disabled = true;
        try {
            if (prompt) {
                await prompt.prompt();
                const choice = await prompt.userChoice;
                if (!installed) status.textContent = choice.outcome === 'accepted'
                    ? 'Install accepted. Finish in the browser and look for ST Admin on your device.'
                    : 'Installation cancelled. You can try again.';
                if (choice.outcome === 'accepted') void checkTargetInstallation();
            } else if (typeof navigator.install === 'function') {
                // This page links only the Admin manifest; the documented
                // no-argument API explicitly targets that app.
                const result = await navigator.install();
                if (!result?.manifestId || normaliseUrl(result.manifestId) === appId) showInstalled();
                else status.textContent = browserHelp();
            } else {
                status.textContent = browserHelp();
            }
        } catch (error) {
            if (!installed) status.textContent = error?.name === 'AbortError'
                ? 'Installation cancelled. You can try again.'
                : browserHelp();
        } finally {
            installing = false;
            if (!installed) button.disabled = false;
        }
    });
})();
