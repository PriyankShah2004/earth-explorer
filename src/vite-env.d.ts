interface ImportMetaEnv {
  readonly VITE_CESIUM_ION_TOKEN?: string
  readonly VITE_FIREBASE_API_KEY?: string
  readonly VITE_FIREBASE_PROJECT_ID?: string
}

/** The app's version from package.json, injected at build time by vite.config.ts. */
declare const __APP_VERSION__: string
