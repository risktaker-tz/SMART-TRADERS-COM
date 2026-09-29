// Local PostCSS config — shadows the parent /home/z/my-project/postcss.config.mjs
// (which uses the Next.js + Tailwind v4 plugin format that this repo's rsbuild
// postcss-load-config version doesn't support). This file disables the
// postcss walk-up search by providing an explicit empty config so the rsbuild
// build succeeds without trying to load the parent's incompatible plugins.
const config = {
    plugins: [],
};

export default config;
