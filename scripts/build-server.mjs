// Bundles the server into one file (build/server.mjs) so the deployment runs it with plain Node
// and never has to install packages. Run as part of `npm run build`; commit the result.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.ts'],
  outfile: 'build/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: false,
  legalComments: 'none',
  // pg's optional native driver (not used). The local PGlite database is loaded by a runtime path, so it isn't bundled.
  external: ['pg-native'],
  // Some bundled packages are CommonJS and call require(); give them one.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'warning',
});
console.log('server bundled to build/server.mjs');
