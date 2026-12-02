import * as maplibregl from "maplibre-gl";

/**
 * MapLibre v6 ships its web worker as a separate ES module and locates it via `import.meta.url`, which a
 * bundler rewrites. The `new URL("<literal>", import.meta.url)` pattern below makes Turbopack emit the
 * worker file as a static asset (served from /_next/static, i.e. same origin → CSP `worker-src 'self'`).
 */
const workerUrl = new URL("../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url);
if (typeof window !== "undefined") maplibregl.setWorkerUrl(workerUrl.href);

export default maplibregl;
