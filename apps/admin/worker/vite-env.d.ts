// The Worker is bundled by Vite (@cloudflare/vite-plugin), which sets
// import.meta.env.DEV: true under `vite dev`, false in the deployed build.
interface ImportMetaEnv {
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
