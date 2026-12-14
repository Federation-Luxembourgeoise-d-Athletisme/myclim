// Les tests importent du code écrit pour Vite. Deux choses que Vite accepte
// et que Node refuse sont adaptées ici :
// - `import logo from "./x.png"` : Vite donne l'URL du fichier ; ici on
//   renvoie son chemin, pour que les helpers qui affichent des logos se chargent ;
// - `import ... from "./module"` sans extension : on essaie `./module.js`.
// Utilisé par `npm test` (node --import ./tests/setup/assets.mjs --test).
import { registerHooks } from "node:module";

const ASSET = /\.(png|jpe?g|gif|svg|webp|avif|pdf|woff2?)$/i;

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      if (error?.code === "ERR_MODULE_NOT_FOUND" && relative && !/\.[a-z]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.js`, context);
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && ASSET.test(new URL(url).pathname)) {
      return {
        format: "module",
        source: `export default ${JSON.stringify(url)};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
