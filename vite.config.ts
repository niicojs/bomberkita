import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';

const isTest = Boolean(process.env.VITEST);

export default defineConfig({
  plugins: isTest ? [] : [cloudflare({ viteEnvironment: { name: 'worker' } })],
  environments: isTest ? undefined : { worker: { build: { sourcemap: true } } },
  fmt: {
    singleQuote: true,
    printWidth: 100,
  },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ['shared/**/*.test.ts', 'worker/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
  },
});
