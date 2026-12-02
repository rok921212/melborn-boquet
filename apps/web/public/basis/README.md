# Basis Universal transcoder (KTX2 textures)

Plain copy of `three/examples/jsm/libs/basis/` used by `KTX2Loader` in the 3D builder
(`components/builder/assets.ts`, transcoder path `/basis/`).

The transcoder must match the installed three.js version. After upgrading `three`, refresh it:

```bash
cd apps/web
cp node_modules/three/examples/jsm/libs/basis/basis_transcoder.{js,wasm} public/basis/
```

Copied from three@0.187.
