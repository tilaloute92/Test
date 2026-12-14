import { Component, type ErrorInfo, type ReactNode } from 'react'
import { downloadBlob, slugify } from '../lib/exportImage'
import { diagramFileContent, emptyDiagram } from '../lib/storage'
import { useDiagram } from '../store/useDiagram'
import { useSession } from '../store/useSession'

/**
 * Garde-fou d'affichage.
 *
 * Sans lui, une seule exception pendant le rendu démonte toute l'interface : page blanche,
 * sans message ni issue. Or un schéma se partage — il suffisait qu'un document contienne une
 * valeur que le dessin ne savait pas lire pour que tous ceux qui l'ouvrent, administrateur
 * compris, se retrouvent devant cette page blanche, et le serveur le rouvrait à chaque
 * visite.
 *
 * La lecture des documents refuse désormais ces valeurs ; ce composant est la seconde ligne.
 * Il dit ce qui s'est passé et offre trois sorties qui ne perdent rien : réessayer, mettre le
 * document de côté dans un fichier, repartir d'un plan vide sans toucher à la copie du
 * serveur.
 */
export class GardeFou extends Component<{ children: ReactNode }, { erreur: Error | null }> {
  state = { erreur: null as Error | null }

  static getDerivedStateFromError(erreur: unknown) {
    return { erreur: erreur instanceof Error ? erreur : new Error(String(erreur)) }
  }

  componentDidCatch(erreur: Error, info: ErrorInfo) {
    // Pour qui ouvre la console : la pile du composant fautif.
    console.error('Affichage interrompu :', erreur, info.componentStack)
  }

  private telecharger = () => {
    try {
      const classeur = useDiagram.getState().classeur()
      downloadBlob(new Blob([diagramFileContent(classeur)], { type: 'application/json' }), `${slugify(classeur.title)}-a-verifier.json`)
    } catch {
      // Le document lui-même ne se laisse pas écrire : il n'y a rien de plus à sauver ici.
    }
  }

  private repartir = () => {
    // Détaché du serveur d'abord : le plan vide ne doit jamais être enregistré à la place du
    // schéma partagé, et ce schéma ne doit pas se rouvrir tout seul au remontage.
    if (useSession.getState().mode === 'server') useSession.getState().fermer()
    useDiagram.getState().loadClasseur({ title: 'Nouveau schéma réseau', pages: [emptyDiagram()], activePage: 0 })
    this.setState({ erreur: null })
  }

  render() {
    const { erreur } = this.state
    if (!erreur) return this.props.children
    const serveur = useSession.getState().mode === 'server'
    const bouton = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] font-medium text-slate-800 transition hover:bg-slate-50'
    return (
      <div role="alert" className="flex h-screen w-screen items-center justify-center bg-slate-100 p-6 text-slate-900">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-[17px] font-semibold">Ce schéma ne s’affiche pas</h1>
          <p className="pt-2 text-[13px] leading-relaxed text-slate-600">
            Une erreur a interrompu l’affichage. Rien n’a été modifié{serveur ? ' sur le serveur' : ''} : le document est toujours là, et vous pouvez en garder
            une copie avant d’aller plus loin.
          </p>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 font-mono text-[12px] leading-snug text-slate-700">{erreur.message.slice(0, 300) || 'Erreur sans message.'}</p>
          <div className="flex flex-wrap gap-2 pt-4">
            <button type="button" className={bouton} onClick={() => this.setState({ erreur: null })}>
              Réessayer
            </button>
            <button type="button" className={bouton} onClick={this.telecharger}>
              Télécharger le document (.json)
            </button>
            <button type="button" className={bouton} onClick={this.repartir}>
              {serveur ? 'Fermer ce schéma et repartir d’un plan vide' : 'Repartir d’un plan vide'}
            </button>
          </div>
          <p className="pt-3 text-[12px] leading-relaxed text-slate-500">
            {serveur
              ? 'Le plan vide n’est pas enregistré à la place du schéma partagé : vous pourrez en ouvrir un autre depuis « Schémas ».'
              : 'Le plan vide remplacera la copie gardée par ce navigateur : téléchargez d’abord le document si vous y tenez.'}
          </p>
        </div>
      </div>
    )
  }
}
