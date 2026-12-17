/** Pictogrammes de la nouvelle interface : un trait, une taille, une seule famille. */
const TRACES: Record<string, string[]> = {
  accueil: ['M4 11.5 12 5l8 6.5', 'M6.5 10v9h11v-9', 'M10 19v-5h4v5'],
  schema: ['M4 5h6v5H4z', 'M14 14h6v5h-6z', 'M7 10v4.5a2 2 0 0 0 2 2h5'],
  inventaire: ['M4 6h16', 'M4 12h16', 'M4 18h16', 'M8 4v16'],
  baies: ['M6 3h12v18H6z', 'M9 7h6', 'M9 11h6', 'M9 15h6'],
  flux: ['M4 8h13', 'M14 5l3 3-3 3', 'M20 16H7', 'M10 13l-3 3 3 3'],
  decouverte: ['M12 12 18 6', 'M12 3a9 9 0 1 0 9 9', 'M12 7.5a4.5 4.5 0 1 0 4.5 4.5'],
  dossier: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M9.5 14.5l2 2 3.5-4'],
  guide: ['M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M5 17a3 3 0 0 1 3-3h9'],
  recherche: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-3.8-3.8'],
  micro: ['M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3'],
  plus: ['M12 5v14', 'M5 12h14'],
  replier: ['M15 6l-6 6 6 6'],
  deplier: ['M9 6l6 6-6 6'],
  fermer: ['M6 6l12 12', 'M18 6 6 18'],
  selection: ['M5 4l6 15 2.2-6.2L19.5 10.5z'],
  relier: ['M9 15l6-6', 'M10.5 6.5l1-1a4 4 0 0 1 5.7 5.7l-1 1', 'M13.5 17.5l-1 1a4 4 0 0 1-5.7-5.7l1-1'],
  note: ['M5 5h14v10l-4 4H5z', 'M15 19v-4h4'],
  cadre: ['M4 6h16v12H4z'],
  fleche: ['M6 18 18 6', 'M10 6h8v8'],
  retracer: ['M4 7h7a3 3 0 0 1 3 3v4a3 3 0 0 0 3 3h3', 'M17 14l3 3-3 3', 'M4 4v6'],
  ranger: ['M12 4v4', 'M6 12v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2', 'M4 12h4v4H4z', 'M16 12h4v4h-4z', 'M10 4h4'],
  ajuster: ['M4 9V5h4', 'M20 9V5h-4', 'M4 15v4h4', 'M20 15v4h-4'],
  bibliotheque: ['M4 5h7v6H4z', 'M13 5h7v6h-7z', 'M4 13h7v6H4z', 'M13 13h7v6h-7z'],
  proprietes: ['M5 7h9', 'M18 7h1', 'M5 17h1', 'M10 17h9', 'M16 5v4', 'M8 15v4'],
  voir: ['M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  alerte: ['M12 4 3 19h18z', 'M12 10v4', 'M12 16.5v.5'],
  'chevron-bas': ['M6 9l6 6 6-6'],
  annuler: ['M9 7 4 12l5 5', 'M4 12h10a6 6 0 0 1 0 12h-1'],
  retablir: ['M15 7l5 5-5 5', 'M20 12H10a6 6 0 0 0 0 12h1'],
  copie: ['M9 9h10v10H9z', 'M5 15V5h10'],
  serie: ['M4 8h9v9H4z', 'M8 5h9v9', 'M12 2h9v9'],
  corbeille: ['M5 7h14', 'M10 7V4h4v3', 'M7 7l1 13h8l1-13', 'M10.5 11v5', 'M13.5 11v5'],
  cadenas: ['M6 11h12v9H6z', 'M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11'],
  'cadenas-ouvert': ['M6 11h12v9H6z', 'M8.5 11V7.5a3.5 3.5 0 0 1 6.7-1.4'],
  etiquette: ['M4 7h16', 'M4 12h10', 'M4 17h7'],
  calques: ['M12 4 3 9l9 5 9-5z', 'M3 14l9 5 9-5'],
  assistant: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z'],
  fichier: ['M7 3h7l4 4v14H7z', 'M14 3v4h4'],
  exporter: ['M12 15V4', 'M8 8l4-4 4 4', 'M5 14v5h14v-5'],
  aide: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7', 'M12 16.5v.5'],
  fiche: ['M5 4h14v16H5z', 'M8.5 9h7', 'M8.5 13h7', 'M8.5 17h4'],
  devant: ['M4 4h10v10H4z', 'M10 10h10v10H10z'],
  aligner: ['M4 4v16', 'M8 7h10v4H8z', 'M8 14h6v4H8z'],
  epingle: ['M9 4h6l-1 6 3 3H7l3-3z', 'M12 13v7'],
}

export function Icone({ nom, taille = 18, className }: { nom: string; taille?: number; className?: string }) {
  return (
    <svg
      width={taille}
      height={taille}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {(TRACES[nom] ?? []).map((trace) => (
        <path key={trace} d={trace} />
      ))}
    </svg>
  )
}
