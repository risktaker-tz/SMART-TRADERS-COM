# SMART TRADERS

SMART TRADERS is a branded trading bot web app for Deriv users. It supports the current Deriv OAuth flow, a legacy Deriv login fallback, Supabase-backed platform settings, admin controls, theme presets, and installable web-app/APK workflows.

## Production Links

- Public app: https://dsmarttraders.site
- Admin panel: https://dsmarttraders.site/admin_tz
- Deriv callback: https://dsmarttraders.site/callback
- GitHub repository: https://github.com/risktakertz/SMART-TRADERS

## Requirements

- Node.js 20.x
- npm 9.x or newer

## Setup

```sh
npm install
```

Create local environment variables using the project deployment values. Keep sensitive values such as Supabase service-role keys, database credentials, Vercel tokens, and private secrets outside the client bundle.

## Development

```sh
npm start
```

The local development server is provided by RSBuild.

## Build

```sh
npm run build
```

The production bundle is written to `dist/`.

## Key Areas

- `src/app` - application bootstrap, route handling, and auth flow coordination
- `src/pages/admin_tz` - private admin panel
- `src/pages` - public app pages and trading UI
- `src/services` - Supabase, settings, and integration helpers
- `src/styles` - shared styles and theme behavior
- `migrations` - Supabase schema and RPC updates
- `public` - static icons, manifest files, and public assets

## Platform Notes

- Admin access should remain on `/admin_tz`.
- Public settings should expose only values intended for end users.
- Private keys and backend credentials must stay in environment variables or Supabase secrets, never in admin settings or client code.
- The Deriv App ID and callback URL must match the Deriv developer portal configuration.

## Verification

Before publishing changes:

```sh
npm run build
```

For risky changes, also test the public login flow, admin login, bot management, statistics, platform settings, and theme selector on the deployed site.
