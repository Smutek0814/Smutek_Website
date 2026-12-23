import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import publicConfig from './astro.config.mjs';

export default defineConfig({
  site: publicConfig.site,
  markdown: publicConfig.markdown,
  srcDir: './workspace',
  publicDir: './workspace/public',
  outDir: './.editor-dist',
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  build: { assets: '_editor-assets' },
});
