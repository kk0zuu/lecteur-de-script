import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Le phonémiseur espeak de piper-wasm n'est pas exposé par le paquet vits-web :
      // on pointe directement sur son fichier pour l'utiliser dans notre worker.
      'piper-phonemize': fileURLToPath(
        new URL('./node_modules/@diffusionstudio/vits-web/dist/piper-DeOu3H9E.js', import.meta.url),
      ),
    },
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
});
