import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://zolotar.team',
  base: '/awards/',
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
  },
});
