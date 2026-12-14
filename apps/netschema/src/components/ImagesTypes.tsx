import { useMemo, useRef, useState } from 'react'
import { allDevices, deviceMeta, hasDevice } from '../lib/catalog'
import { downloadBlob } from '../lib/exportImage'
import {
  ajouterLot,
  definirImage,
  ecrireLot,
  imagesDuPoste,
  lireLot,
  provenanceDuType,
  retirerImage,
  typeDuNom,
  typesImages,
  type ImageType,
} from '../lib/imagesTypes'
import { imageAffichable, preparerImage } from '../lib/preparerImage'
import { useDiagram } from '../store/useDiagram'
import { FigureType } from './FigureType'
import { Btn, Field, Select } from './ui'

/**
 * Images personnalisées des types : le réglage rapide depuis la fiche d'un équipement, et la
 * gestion d'ensemble dans l'onglet Catalogue. Voir `lib/imagesTypes.ts` pour le principe.
 */

const FORMATS = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,.svg'

const PROVENANCE = {
  poste: 'Votre image, gardée sur ce poste',
  installation: 'Image de l’installation',
} as const

/** Prépare le fichier et le pose sur le type. Rend ce qu'il faut dire à l'utilisateur. */
async function poser(type: string, fichier: Blob): Promise<{ ok: boolean; message: string }> {
  const prete = await preparerImage(fichier)
  if (!prete.ok) return { ok: false, message: prete.raison }
  const gardee = definirImage(type, prete.image)
  if (!gardee.ok) return { ok: false, message: gardee.raison }
  return { ok: true, message: `Image posée sur le type « ${deviceMeta(type).label} ».` }
}

function Vignette({ type, taille = 56 }: { type: string; taille?: number }) {
  return (
    <svg width={taille} height={(taille * 3) / 4} viewBox="0 0 80 60" aria-hidden className="shrink-0">
      <FigureType type={deviceMeta(type)} />
    </svg>
  )
}

/** Dans la fiche d'un équipement : l'image de son type, qui vaut pour tous ses semblables. */
export function ImageDuTypeField({ kind }: { kind: string }) {
  useDiagram((s) => s.catalogRevision)
  const symboles = useDiagram((s) => s.apparence === 'symboles')
  const bump = useDiagram((s) => s.bumpCatalog)
  const notify = useDiagram((s) => s.notify)
  const fichier = useRef<HTMLInputElement>(null)
  const [occupe, setOccupe] = useState(false)
  // Les images ne s'affichent qu'en symboles : en cartes, le réglage ne montrerait aucun effet.
  if (!symboles || !hasDevice(kind)) return null
  const meta = deviceMeta(kind)
  const provenance = provenanceDuType(kind)

  const choisir = async (choisi: File | undefined) => {
    if (!choisi) return
    setOccupe(true)
    try {
      const resultat = await poser(kind, choisi)
      if (resultat.ok) bump()
      notify(resultat.message)
    } finally {
      setOccupe(false)
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2" role="group" aria-label={`Symbole du type ${meta.label}`}>
      <div className="flex items-center gap-2.5">
        <Vignette type={kind} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium text-slate-700">Symbole des « {meta.label} »</p>
          <p className="text-[11px] text-slate-500">{provenance ? PROVENANCE[provenance] : 'Silhouette de l’application'}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Btn onClick={() => fichier.current?.click()} disabled={occupe} title="PNG, JPEG, WebP, GIF, BMP ou SVG — l’image est rognée et réduite à l’arrivée">
          {occupe ? 'Préparation…' : provenance === 'poste' ? 'Changer l’image…' : 'Choisir une image…'}
        </Btn>
        {provenance === 'poste' && (
          <Btn
            onClick={() => {
              retirerImage(kind)
              bump()
              notify(`Le type « ${meta.label} » retrouve ${provenanceDuType(kind) ? 'l’image de l’installation' : 'sa silhouette'}.`)
            }}
          >
            Retirer
          </Btn>
        )}
      </div>
      <input
        ref={fichier}
        type="file"
        accept={FORMATS}
        aria-label={`Image du type ${meta.label}`}
        className="hidden"
        onChange={(event) => {
          void choisir(event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <p className="mt-1.5 text-[11px] leading-snug text-slate-500">Vaut pour tous les équipements de ce type, sur tous vos schémas.</p>
    </div>
  )
}

/** Dans l'onglet Catalogue : toutes les images, leur import en nombre, leur partage par lot. */
export function ImagesTypesSection() {
  const revision = useDiagram((s) => s.catalogRevision)
  const bump = useDiagram((s) => s.bumpCatalog)
  const notify = useDiagram((s) => s.notify)
  const unFichier = useRef<HTMLInputElement>(null)
  const plusieurs = useRef<HTMLInputElement>(null)
  const lot = useRef<HTMLInputElement>(null)
  const [occupe, setOccupe] = useState(false)

  const { types, images } = useMemo(() => {
    void revision
    const tous = allDevices().sort((a, b) => a.label.localeCompare(b.label, 'fr'))
    return {
      types: tous,
      images: typesImages()
        .filter((entree) => hasDevice(entree.type))
        .sort((a, b) => deviceMeta(a.type).label.localeCompare(deviceMeta(b.type).label, 'fr')),
    }
  }, [revision])
  const [type, setType] = useState(() => types[0]?.id ?? '')

  const pendant = async (travail: () => Promise<void>) => {
    setOccupe(true)
    try {
      await travail()
    } finally {
      setOccupe(false)
    }
  }

  const choisirUn = (fichier: File | undefined) =>
    pendant(async () => {
      if (!fichier || !type) return
      const resultat = await poser(type, fichier)
      if (resultat.ok) bump()
      notify(resultat.message)
    })

  /** Plusieurs fichiers : chacun va au type dont il porte le nom. */
  const choisirPlusieurs = (fichiers: File[]) =>
    pendant(async () => {
      if (fichiers.length === 0) return
      let posees = 0
      const sansType: string[] = []
      const refusees: string[] = []
      for (const fichier of fichiers.slice(0, 200)) {
        const cible = typeDuNom(fichier.name, types)
        if (!cible) sansType.push(fichier.name)
        else if ((await poser(cible, fichier)).ok) posees += 1
        else refusees.push(fichier.name)
      }
      if (posees > 0) bump()
      const apercu = (noms: string[]) => `${noms.slice(0, 3).join(', ')}${noms.length > 3 ? '…' : ''}`
      notify(
        [
          `${posees} image(s) posée(s).`,
          sansType.length > 0 ? `${sansType.length} sans type de ce nom (${apercu(sansType)}).` : '',
          refusees.length > 0 ? `${refusees.length} refusée(s) (${apercu(refusees)}).` : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
    })

  const importerLot = (fichier: File | undefined) =>
    pendant(async () => {
      if (!fichier) return
      try {
        if (fichier.size > 40 * 1024 * 1024) throw new Error('Ce lot dépasse 40 Mo.')
        const lu = lireLot(JSON.parse(await fichier.text()))
        // Seules les images que le navigateur sait afficher entrent sur le poste.
        const bonnes = new Map<string, ImageType>()
        let ecartees = lu.ecartees
        for (const [cle, image] of lu.images) {
          if (await imageAffichable(image)) bonnes.set(cle, image)
          else ecartees += 1
        }
        const resultat = ajouterLot(bonnes)
        if (!resultat.ok) throw new Error(resultat.raison)
        bump()
        notify(`${resultat.ajoutees ?? 0} image(s) importée(s)${ecartees > 0 ? `, ${ecartees} écartée(s)` : ''}.`)
      } catch (error) {
        notify(error instanceof SyntaxError ? 'Ce fichier n’est pas un lot d’images NetSchema.' : error instanceof Error ? error.message : 'Lot illisible.')
      }
    })

  const exporterLot = () => {
    const miennes = imagesDuPoste()
    if (miennes.size === 0) {
      notify('Aucune image à exporter : posez d’abord une image sur un type.')
      return
    }
    downloadBlob(new Blob([ecrireLot(miennes)], { type: 'application/json' }), 'netschema-images-types.json')
  }

  return (
    <section aria-label="Images des types">
      <h2 className="pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Images des types</h2>
      <p className="pb-2 text-[11px] leading-snug text-slate-500">
        En apparence « Symboles », un type peut porter votre image à la place de la silhouette : export d’un gabarit de
        dessin, pictogramme maison, photo du matériel. L’image est rognée et réduite à l’arrivée.
      </p>
      <div className="flex flex-col gap-2">
        <Field label="Type d’équipement">
          <Select value={type} onChange={setType} options={types.map((t) => ({ value: t.id, label: `${t.label} — ${t.family}` }))} />
        </Field>
        <Btn onClick={() => unFichier.current?.click()} disabled={occupe || !type}>
          {occupe ? 'Préparation…' : 'Choisir l’image de ce type…'}
        </Btn>
        <Btn onClick={() => plusieurs.current?.click()} disabled={occupe} title="Chaque fichier est posé sur le type dont il porte le nom : « pare-feu.png », « routeur.svg »">
          Importer plusieurs images…
        </Btn>
        <p className="text-[11px] leading-snug text-slate-500">
          Plusieurs fichiers à la fois : chacun va au type dont il porte le nom — « pare-feu.png », « routeur.svg ».
        </p>
      </div>
      <input
        ref={unFichier}
        type="file"
        accept={FORMATS}
        aria-label="Image du type choisi"
        className="hidden"
        onChange={(event) => {
          void choisirUn(event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <input
        ref={plusieurs}
        type="file"
        accept={FORMATS}
        multiple
        aria-label="Images nommées comme leurs types"
        className="hidden"
        onChange={(event) => {
          void choisirPlusieurs([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />

      {images.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1" aria-label="Types qui ont une image">
          {images.map(({ type: id, provenance }) => (
            <li key={id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5">
              <Vignette type={id} taille={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-slate-700">{deviceMeta(id).label}</p>
                <p className="text-[10.5px] text-slate-500">{provenance === 'poste' ? 'Ce poste' : 'Installation'}</p>
              </div>
              {provenance === 'poste' && (
                <button
                  type="button"
                  onClick={() => {
                    retirerImage(id)
                    bump()
                  }}
                  className="shrink-0 text-[11px] text-red-600 hover:underline"
                  aria-label={`Retirer l’image du type ${deviceMeta(id).label}`}
                >
                  Retirer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-col gap-2">
        <Btn onClick={exporterLot}>Exporter mes images (.json)</Btn>
        <Btn onClick={() => lot.current?.click()} disabled={occupe}>
          Importer un lot d’images (.json)
        </Btn>
        <input
          ref={lot}
          type="file"
          accept="application/json,.json"
          aria-label="Lot d’images"
          className="hidden"
          onChange={(event) => {
            void importerLot(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <p className="text-[11px] leading-snug text-slate-500">
          Vos images restent sur ce poste. Pour que tous les postes les voient, déposez le lot exporté dans le dossier{' '}
          <code>symboles/</code> de l’installation, sous le nom <code>index.json</code>.
        </p>
      </div>
    </section>
  )
}
