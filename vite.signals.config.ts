/// <reference types="vitest/config" />
/**
 * Build « artefact claude.ai » du module Signaux d'actualité seul : une page HTML autonome (JS et CSS intégrés),
 * sans service worker. Le cadre isolé de claude.ai n'a alors aucun fichier à charger.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Pas de service worker dans un artefact : module vide à la place
      'virtual:pwa-register': fileURLToPath(new URL('./src/lib/pwa-stub.ts', import.meta.url)),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    {
      name: 'artifact-html',
      transformIndexHtml: (html) =>
        html
          // icônes et méta d'installation : sans objet dans un artefact
          .replace(/\s*<link rel="(icon|apple-touch-icon)"[^>]*>/g, '')
          .replace(/\s*<meta name="apple-mobile-web-app[^>]*>/g, '')
          .replace(
            '</title>',
            '</title>\n    <meta name="claude:search" content="Outil de paper trading en français qui note les actualités, posts de comptes influents et publications économiques de 0 à 100, avec une phrase d’explication. Une étude d’événements mesure le prix 1 min, 5 min, 1 h et 24 h après chaque signal, frais compris, et n’active une stratégie que si l’avantage est prouvé. Ordres virtuels avec stop-loss, journal, alertes et garde-fous contre fausses infos et pump and dump. Interface douce et colorée, façon tableau de bord de trading simulé." />',
          ),
    },
    {
      // Le service d'artefacts refuse le caractère U+FFFD littéral : on l'écrit sous forme d'échappement JS
      // (il n'apparaît que dans le code des bibliothèques, dans des chaînes ou expressions régulières).
      name: 'artifact-escape-fffd',
      enforce: 'post',
      closeBundle() {
        const file = fileURLToPath(new URL('./dist-signals/signals.html', import.meta.url));
        const html = readFileSync(file, 'utf8');
        if (html.includes('\uFFFD')) writeFileSync(file, html.split('\uFFFD').join('\\uFFFD'));
      },
    },
  ],
  build: { outDir: 'dist-signals', rollupOptions: { input: fileURLToPath(new URL('./signals.html', import.meta.url)) }, emptyOutDir: true, chunkSizeWarningLimit: 5000 },
});
