// Sert les fichiers statiques générés par Vite (dist) sur Freebuff Sites.
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
