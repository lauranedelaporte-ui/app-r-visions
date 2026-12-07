/// <reference types="vitest/config" />
/**
 * Build « artefact claude.ai » : une seule page HTML autonome (JS et CSS intégrés),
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
            '</title>\n    <meta name="claude:search" content="Application personnelle de pilotage de vie en français : vision, objectifs imbriqués, projets, agenda idéal et réel, chronomètre, habitudes, journal, bilans et finances. On y planifie ses semaines, chronomètre son temps et suit sa progression avec XP, niveaux et badges, et un assistant Claude analyse ses vraies données. Interface douce et colorée, pensée pour l’iPhone, façon tableau de bord personnel ou bullet journal numérique." />',
          ),
    },
    {
      // Le service d'artefacts refuse le caractère U+FFFD littéral : on l'écrit sous forme d'échappement JS
      // (il n'apparaît que dans le code des bibliothèques, dans des chaînes ou expressions régulières).
      name: 'artifact-escape-fffd',
      enforce: 'post',
      closeBundle() {
        const file = fileURLToPath(new URL('./dist-artifact/index.html', import.meta.url));
        const html = readFileSync(file, 'utf8');
        if (html.includes('\uFFFD')) writeFileSync(file, html.split('\uFFFD').join('\\uFFFD'));
      },
    },
  ],
  build: { outDir: 'dist-artifact', emptyOutDir: true, chunkSizeWarningLimit: 5000 },
});
