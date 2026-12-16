// Сборка сервера в dist/: код сервера и shared/ собираются в один файл на точку входа,
// зависимости из node_modules подключаются как есть.
import { build } from 'esbuild';

await build({
  entryPoints: { index: 'src/index.ts', migrate: 'src/cli/migrate.ts', seed: 'src/cli/seed.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
