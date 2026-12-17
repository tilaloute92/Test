import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { GardeFou } from './components/GardeFou'
import { bootstrapCatalog } from './lib/catalogSource'
import './index.css'
import { suiviDuPlan } from './lib/planSuivi'
import { useDiagram } from './store/useDiagram'

// Construction d'essai uniquement (`VITE_ESSAIS=1`) : le magasin d'état et le suivi du tracé
// sont accessibles aux scripts de capture. Une construction ordinaire ne contient pas ces lignes.
if (import.meta.env?.VITE_ESSAIS) {
  const fenetre = window as unknown as { __netschema?: typeof useDiagram; __netschemaPlan?: typeof suiviDuPlan }
  fenetre.__netschema = useDiagram
  fenetre.__netschemaPlan = suiviDuPlan
}

// Le catalogue d'équipements est chargé avant le premier rendu : lots embarqués, lots
// déposés dans `catalog/` à côté de l'application, source distante configurée, puis lots
// et types enregistrés sur ce poste. Un échec de chargement ne bloque jamais l'affichage.
bootstrapCatalog()
  .catch(() => undefined)
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <GardeFou>
          <App />
        </GardeFou>
      </StrictMode>,
    )
  })
