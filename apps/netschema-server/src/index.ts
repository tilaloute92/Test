import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { confinerModules } from './gardeModules.ts'

/**
 * Point d'entrée du service.
 *
 * Deux temps, dans cet ordre : la recherche des modules est d'abord confinée au dossier de
 * l'application, puis seulement le service est chargé — avec tout ce dont il dépend. Le
 * chargement différé garantit que rien n'est cherché avant que le garde-fou soit en place.
 */
confinerModules(resolve(dirname(fileURLToPath(import.meta.url)), '..'))

await import('./service.ts')
