// Script-type file (no import/export) so wildcard module declarations are global

declare const __APP_VERSION__: string;
/** Unique id of this build; matches `buildId` in the deployed version.json. */
declare const __APP_BUILD_ID__: string;

interface ImportMetaEnv {
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_ENABLE_WEB_LOCAL_FIRST?: string;
  readonly VITE_MENU_PHOTOS_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Figma asset virtual modules resolved by the figmaAssetResolver Vite plugin
declare module 'figma:asset/*' {
  const src: string;
  export default src;
}

// react-dom ships types for react-dom/client since v18 but
// moduleResolution "bundler" sometimes fails to find them
declare module 'react-dom/client' {
  export { createRoot, hydrateRoot } from 'react-dom';
}

declare module 'react-dom/server' {
  import type { ReactElement } from 'react';
  export function renderToStaticMarkup(element: ReactElement): string;
  export function renderToString(element: ReactElement): string;
}
