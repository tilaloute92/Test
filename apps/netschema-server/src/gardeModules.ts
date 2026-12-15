import Module from 'node:module'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Confine la recherche des modules au dossier de l'application.
 *
 * Quand un module demandé n'est pas dans le `node_modules` de l'application, Node ne
 * s'arrête pas là : il remonte de dossier en dossier — `C:\Apps\node_modules`, puis
 * `C:\node_modules` — et charge le premier qu'il trouve. Or plusieurs bibliothèques demandent
 * un module facultatif, absent en temps normal (`debug` cherche `supports-color`). Sur un
 * serveur Windows, tout compte ouvert sur la machine peut créer `C:\node_modules` : il lui
 * suffirait d'y poser un fichier au bon nom pour le faire exécuter par le service, qui
 * tourne avec les droits du système.
 *
 * Ici, tout ce qui se trouve au-dessus du dossier de l'application est retiré de la
 * recherche : un module facultatif absent reste absent.
 */

type Trouve = { url: string }
type Suivant = (demande: string, contexte: unknown) => Trouve
type Interne = {
  _nodeModulePaths?: (depuis: string) => string[]
  registerHooks?: (crochets: { resolve: (demande: string, contexte: unknown, suivant: Suivant) => Trouve }) => unknown
}

/** Vrai si ce chemin est le dossier `racine` ou se trouve dedans. */
export function estDedans(racine: string, chemin: string): boolean {
  // Windows ne distingue pas la casse des noms de fichiers.
  const norme = (texte: string) => (process.platform === 'win32' ? texte.toLowerCase() : texte)
  const base = norme(racine.endsWith(sep) ? racine.slice(0, -1) : racine)
  const cible = norme(chemin)
  return cible === base || cible.startsWith(base + sep)
}

let confine = false

export function confinerModules(racine: string): void {
  if (confine) return
  confine = true
  const interne = Module as unknown as Interne

  // Modules chargés par `require` — c'est le cas de presque toutes les dépendances : la
  // liste des dossiers où chercher ne garde que ceux de l'application.
  const chemins = interne._nodeModulePaths
  if (typeof chemins === 'function') {
    interne._nodeModulePaths = function (this: unknown, depuis: string): string[] {
      return chemins.call(this, depuis).filter((chemin) => estDedans(racine, chemin))
    }
  }

  // Modules chargés par `import` : là où Node le permet (22.15 et suivants), un fichier
  // trouvé hors de l'application est refusé, quelle que soit la façon dont il a été demandé.
  if (typeof interne.registerHooks === 'function') {
    try {
      interne.registerHooks({
        resolve(demande, contexte, suivant) {
          const trouve = suivant(demande, contexte)
          if (typeof trouve?.url === 'string' && trouve.url.startsWith('file:') && !estDedans(racine, fileURLToPath(trouve.url))) {
            throw Object.assign(new Error(`Module « ${demande} » trouvé hors du dossier de l'application : refusé.`), {
              code: 'ERR_MODULE_NOT_FOUND',
            })
          }
          return trouve
        },
      })
    } catch {
      // Version de Node où ces crochets ne s'installent pas : le filtre ci-dessus reste en place.
    }
  }
}
