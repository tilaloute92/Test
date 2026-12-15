import type { Diagram, NetLink, NetNode } from '../types'
import { atelier } from './modelesOutils'
import type { Atelier } from './modelesOutils'

/*
  Modèles des niveaux 4 et 5 : une salle serveurs, un campus, une entreprise répartie sur
  plusieurs sites, un centre de données en fabrique.

  Ils suivent les mêmes règles que les précédents, et deux de plus :

  - l'administration a son propre réseau, raccordé aux ports de gestion des équipements : on
    ne dépanne pas un réseau en passant par lui ;
  - le mécanisme de bascule n'est déclaré que lorsqu'il ne dépend d'aucun constructeur. Une
    grappe d'hyperviseurs ou de contrôleurs Wi-Fi reste donc à préciser : c'est la première
    chose que l'application réclamera, et c'est voulu — le modèle ne choisit pas le matériel.
*/

const WAN = 'WAN'
const G1 = '1 Gb/s'
const G10 = '10 Gb/s'
const G25 = '25 Gb/s'
const G100 = '100 Gb/s'

/** Lien de pile d'une paire MLAG : deux brins dans un même agrégat. */
function paire(lien: Atelier['lien'], a: string, b: string, lag: string, vlans: string, speed = G10): NetLink[] {
  const commun = { speed, mode: 'trunk', vlans, lag, lacp: 'active' } as const
  return [lien(a, b, 'stack', { label: 'MLAG', ...commun }), lien(a, b, 'stack', commun)]
}

/** Niveau 4 — une salle serveurs : virtualisation, stockage en double fabrique, sauvegarde, énergie. */
export function salleServeurs(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const SITE = 'Réseau du site'
  const PERIMETRE = 'Périmètre de la salle'
  const PROD = 'Production'
  const STOCKAGE = 'Stockage'
  const SAUVEGARDE = 'Sauvegarde'
  const ADMIN = 'Administration'
  // Les cœurs du site sont l'amont de la salle : on les range tout en haut du plan.
  const site = { zone: SITE, cluster: 'CORE-SITE', haTech: 'mlag', role: 'active-active', vip: '10.40.0.1', vlan: 'VLAN 400', rank: 1, dualPower: true } as const
  const fw = { zone: PERIMETRE, cluster: 'FW-SALLE', haTech: 'fw-ap', vip: '10.40.190.254', vlan: 'VLAN 190', dualPower: true } as const
  const prod = { zone: PROD, cluster: 'PROD-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 100', dualPower: true } as const
  const hv = { zone: PROD, cluster: 'CLUSTER-VM', role: 'active-active', vlan: 'VLAN 100', dualPower: true } as const
  const adm = { zone: ADMIN, vlan: 'VLAN 190' } as const
  const VLANS_PROD = '100,110,120'
  const versSite = { speed: G10, mode: 'access', vlans: '400' } as const
  const versProd = { speed: G10, mode: 'trunk', vlans: VLANS_PROD } as const
  const versHv = { speed: G25, mode: 'trunk', vlans: VLANS_PROD } as const
  const fc = { speed: '32 Gb/s', label: 'Fibre Channel' } as const
  const admin = { speed: G1, mode: 'access', vlans: '190' } as const

  // Implantation : le lourd en bas, le réseau en haut, et chaque moitié de paire dans sa baie.
  const BAIES: Record<string, [baie: string, u: number, hauteur: number]> = {
    upsA: ['baie-s1', 1, 3], pduA: ['baie-s1', 4, 1], baie: ['baie-s1', 6, 4], hv1: ['baie-s1', 11, 2],
    hv3: ['baie-s1', 14, 2], bastion: ['baie-s1', 18, 1], adm: ['baie-s1', 32, 1],
    sanA: ['baie-s1', 35, 1], prod1: ['baie-s1', 38, 1], fw1: ['baie-s1', 40, 1],
    upsB: ['baie-s2', 1, 3], pduB: ['baie-s2', 4, 1], bkp: ['baie-s2', 6, 2], coffre: ['baie-s2', 9, 4],
    hv2: ['baie-s2', 14, 2], gvm: ['baie-s2', 18, 1], nms: ['baie-s2', 20, 1],
    sanB: ['baie-s2', 35, 1], prod2: ['baie-s2', 38, 1], fw2: ['baie-s2', 40, 1],
    site1: ['baie-lt', 20, 1], site2: ['baie-lt', 18, 1],
  }
  const enBaie = (node: NetNode): NetNode => {
    const place = BAIES[node.id]
    return place ? { ...node, rack: place[0], rackUnit: place[1], heightU: place[2] } : node
  }

  const nodes: NetNode[] = [
    noeud('site1', 'core-switch', 'SW-CORE-SITE-01', { ...site, ip: '10.40.0.2', notes: 'Cœur du bâtiment. Le reste du réseau du site n’est pas représenté sur cette page.' }),
    noeud('site2', 'core-switch', 'SW-CORE-SITE-02', { ...site, ip: '10.40.0.3' }),

    noeud('fw1', 'firewall', 'FW-SALLE-01', { ...fw, role: 'active', ip: '10.40.190.251' }),
    noeud('fw2', 'firewall', 'FW-SALLE-02', { ...fw, role: 'passive', ip: '10.40.190.252' }),

    noeud('prod1', 'switch', 'SW-PROD-01', { ...prod, ip: '10.40.100.2' }),
    noeud('prod2', 'switch', 'SW-PROD-02', { ...prod, ip: '10.40.100.3' }),
    noeud('hv1', 'hypervisor', 'HV-01', { ...hv, ip: '10.40.100.11', notes: 'Mécanisme de bascule à déclarer selon l’hyperviseur retenu.' }),
    noeud('hv2', 'hypervisor', 'HV-02', { ...hv, ip: '10.40.100.12' }),
    noeud('hv3', 'hypervisor', 'HV-03', { ...hv, ip: '10.40.100.13', notes: 'Trois hôtes : la grappe tient sans témoin, et un hôte peut être arrêté pour maintenance.' }),

    noeud('sanA', 'san-switch', 'SW-SAN-A', { zone: STOCKAGE, dualPower: true, notes: 'Fabrique A. Les deux fabriques ne sont jamais reliées entre elles.' }),
    noeud('sanB', 'san-switch', 'SW-SAN-B', { zone: STOCKAGE, dualPower: true, notes: 'Fabrique B.' }),
    noeud('baie', 'storage', 'BAIE-01', { zone: STOCKAGE, haTech: 'dual-controller', dualPower: true, notes: 'Deux contrôleurs, un sur chaque fabrique. Une seule baie : après un sinistre, la reprise repose sur la sauvegarde.' }),

    noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { zone: SAUVEGARDE, ip: '10.40.120.10', vlan: 'VLAN 120', dualPower: true }),
    noeud('coffre', 'tape-backup', 'COPIE-IMMUABLE', { zone: SAUVEGARDE, notes: 'Copie hors ligne ou immuable : la seule qui résiste à un rançongiciel.' }),

    noeud('adm', 'access-switch', 'SW-ADM-01', { ...adm, ip: '10.40.190.2' }),
    noeud('bastion', 'bastion', 'BASTION', { ...adm, ip: '10.40.190.10', notes: 'Seul point d’entrée de l’administration.' }),
    noeud('nms', 'nms', 'SUPERVISION', { ...adm, ip: '10.40.190.20' }),
    noeud('gvm', 'server', 'SRV-GESTION-VM', { ...adm, ip: '10.40.190.40', notes: 'Console de gestion de la virtualisation.' }),

    noeud('gen', 'generator', 'Groupe électrogène', { notes: 'Reprend les deux chaînes après la coupure du secteur.' }),
    noeud('upsA', 'ups', 'Onduleur A', { notes: 'Chaîne A, première arrivée électrique.' }),
    noeud('upsB', 'ups', 'Onduleur B', { notes: 'Chaîne B, seconde arrivée électrique.' }),
    noeud('pduA', 'pdu', 'PDU A'),
    noeud('pduB', 'pdu', 'PDU B'),
  ]

  return {
    title: 'Salle serveurs virtualisée',
    racks: [
      { id: 'baie-s1', name: 'Baie S1', room: 'Salle serveurs', units: 42 },
      { id: 'baie-s2', name: 'Baie S2', room: 'Salle serveurs', units: 42 },
      { id: 'baie-lt', name: 'Baie LT', room: 'Local technique du site', units: 24 },
    ],
    nodes: nodes.map(enBaie),
    links: [
      ...paire(lien, 'site1', 'site2', 'Po100', '400'),
      ...agregat(['site1', 'site2'], 'fw1', 'fiber', 'Po1', versSite),
      ...agregat(['site1', 'site2'], 'fw2', 'fiber', 'Po2', versSite),
      lien('fw1', 'fw2', 'heartbeat', { label: 'Synchro HA' }),

      // Production : les hyperviseurs sont raccordés aux deux switchs, par un agrégat.
      ...agregat(['prod1', 'prod2'], 'fw1', 'fiber', 'Po3', versProd),
      ...agregat(['prod1', 'prod2'], 'fw2', 'fiber', 'Po4', versProd),
      ...paire(lien, 'prod1', 'prod2', 'Po200', VLANS_PROD, G25),
      ...agregat(['prod1', 'prod2'], 'hv1', 'trunk', 'Po11', versHv),
      ...agregat(['prod1', 'prod2'], 'hv2', 'trunk', 'Po12', versHv),
      ...agregat(['prod1', 'prod2'], 'hv3', 'trunk', 'Po13', versHv),
      lien('hv1', 'hv2', 'heartbeat', { label: 'Battement de cœur' }),
      lien('hv2', 'hv3', 'heartbeat', { label: 'Battement de cœur' }),

      // Stockage : deux fabriques indépendantes, chaque hôte sur les deux.
      lien('sanA', 'hv1', 'fiber', fc),
      lien('sanA', 'hv2', 'fiber', fc),
      lien('sanA', 'hv3', 'fiber', fc),
      lien('sanB', 'hv1', 'fiber', fc),
      lien('sanB', 'hv2', 'fiber', fc),
      lien('sanB', 'hv3', 'fiber', fc),
      lien('sanA', 'baie', 'fiber', { ...fc, label: 'Contrôleur A' }),
      lien('sanB', 'baie', 'fiber', { ...fc, label: 'Contrôleur B' }),

      // Sauvegarde : sur son propre VLAN, puis une copie que personne ne peut réécrire.
      ...agregat(['prod1', 'prod2'], 'bkp', 'trunk', 'Po21', { speed: G10, mode: 'access', vlans: '120' }),
      lien('baie', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),
      lien('bkp', 'coffre', 'replication', { label: 'Copie immuable' }),

      // Administration : un réseau à part, raccordé aux ports de gestion.
      lien('fw1', 'adm', 'ethernet', admin),
      lien('fw2', 'adm', 'ethernet', { ...admin, redundant: true }),
      lien('adm', 'bastion', 'ethernet', admin),
      lien('adm', 'nms', 'ethernet', admin),
      lien('adm', 'gvm', 'ethernet', admin),
      lien('adm', 'prod1', 'oob'),
      lien('adm', 'prod2', 'oob'),
      lien('adm', 'sanA', 'oob'),
      lien('adm', 'sanB', 'oob'),
      lien('adm', 'baie', 'oob'),
      lien('adm', 'hv1', 'oob', { label: 'Carte de gestion' }),
      lien('adm', 'hv2', 'oob', { label: 'Carte de gestion' }),
      lien('adm', 'hv3', 'oob', { label: 'Carte de gestion' }),
      lien('adm', 'bkp', 'oob', { label: 'Carte de gestion' }),

      // Énergie : deux chaînes complètes, du tableau jusqu'aux deux alimentations.
      lien('gen', 'upsA', 'power'),
      lien('gen', 'upsB', 'power'),
      lien('upsA', 'pduA', 'power', { label: 'Chaîne A' }),
      lien('upsB', 'pduB', 'power', { label: 'Chaîne B' }),
    ],
    vlans: [
      { id: '100', name: 'Production', subnet: '10.40.100.0/24', gateway: '10.40.100.254' },
      { id: '110', name: 'Migration à chaud', subnet: '10.40.110.0/24', gateway: '10.40.110.254' },
      { id: '120', name: 'Sauvegarde', subnet: '10.40.120.0/24', gateway: '10.40.120.254' },
      { id: '190', name: 'Administration', subnet: '10.40.190.0/24', gateway: '10.40.190.254' },
      { id: '400', name: 'Interconnexion avec le site', subnet: '10.40.0.0/29', gateway: '10.40.0.1', usage: 'transit' },
    ],
    flows: [
      { id: 'flux-site-prod', from: SITE, to: PROD, service: 'Applications hébergées', protocol: 'TCP 443', action: 'autorise', purpose: 'Accès des utilisateurs du site aux applications', encryption: 'TLS 1.2+' },
      { id: 'flux-site-admin', from: SITE, to: ADMIN, service: 'Administration', protocol: 'TCP, UDP', action: 'refuse', purpose: 'Le réseau du site n’atteint pas l’administration de la salle' },
      { id: 'flux-admin-prod', from: 'BASTION', to: PROD, service: 'SSH, console des hôtes', protocol: 'TCP 22, TCP 443', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
      { id: 'flux-admin-sauvegarde', from: 'BASTION', to: SAUVEGARDE, service: 'Console de sauvegarde', protocol: 'TCP 443', action: 'autorise', purpose: 'Suivi et restauration' },
    ],
  }
}

/** Niveau 4 — un campus : cœur, distribution par bâtiment, accès, salle serveurs derrière le pare-feu. */
export function campusTroisNiveaux(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const PERIMETRE = 'Périmètre'
  const COEUR = 'Cœur de réseau'
  const BAT_A = 'Bâtiment A'
  const BAT_B = 'Bâtiment B'
  const SALLE = 'Salle serveurs'
  const ADMIN = 'Administration'
  const INVITES = 'Invités'
  const fw = { zone: PERIMETRE, cluster: 'FW-HA', haTech: 'fw-ap', vip: '10.20.0.4', vlan: 'VLAN 100' } as const
  const core = { zone: COEUR, cluster: 'CORE-MLAG', haTech: 'mlag', role: 'active-active', vip: '10.20.99.254', vlan: 'VLAN 99' } as const
  const distA = { zone: BAT_A, cluster: 'DIST-A-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 99' } as const
  const distB = { zone: BAT_B, cluster: 'DIST-B-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 99' } as const
  const dc = { zone: SALLE, cluster: 'SALLE-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 10' } as const
  const srv = { zone: SALLE, vlan: 'VLAN 10' } as const
  const wlc = { zone: SALLE, cluster: 'WLC-HA', vip: '10.20.10.30', vlan: 'VLAN 10' } as const
  const adm = { zone: ADMIN, vlan: 'VLAN 190' } as const
  const VLANS_A = '40,50,99,110,130'
  const VLANS_B = '40,50,99,210,230'
  const VLANS_COEUR = '40,50,99,100,110,130,210,230'
  const versPareFeu = { speed: G10, mode: 'trunk', vlans: '50,100' } as const
  const trunkA = { speed: G10, mode: 'trunk', vlans: VLANS_A } as const
  const trunkB = { speed: G10, mode: 'trunk', vlans: VLANS_B } as const
  const versSalle = { speed: G10, mode: 'access', vlans: '10' } as const
  const borne = { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,50,99' } as const
  const acces = (vlan: string) => ({ speed: G1, mode: 'access', vlans: vlan }) as const
  const admin = acces('190')
  return {
    title: 'Campus à trois niveaux',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('isp1', 'wan', 'Opérateur A', { zone: WAN }),
      noeud('isp2', 'wan', 'Opérateur B', { zone: WAN }),

      noeud('fw1', 'firewall', 'FW-01', { ...fw, role: 'active', ip: '10.20.0.5' }),
      noeud('fw2', 'firewall', 'FW-02', { ...fw, role: 'passive', ip: '10.20.0.6' }),

      noeud('core1', 'core-switch', 'SW-CORE-01', { ...core, ip: '10.20.99.1', notes: 'Le cœur route entre les VLAN du campus et porte leurs passerelles.' }),
      noeud('core2', 'core-switch', 'SW-CORE-02', { ...core, ip: '10.20.99.2' }),

      noeud('distA1', 'switch', 'SW-DIST-A-01', { ...distA, ip: '10.20.99.11' }),
      noeud('distA2', 'switch', 'SW-DIST-A-02', { ...distA, ip: '10.20.99.12' }),
      noeud('accA1', 'access-switch', 'SW-ACC-A-01', { zone: BAT_A, vlan: 'VLAN 99', ip: '10.20.99.31' }),
      noeud('accA2', 'access-switch', 'SW-ACC-A-02', { zone: BAT_A, vlan: 'VLAN 99', ip: '10.20.99.32' }),
      noeud('apA', 'wifi', 'Bornes bât. A', { zone: BAT_A, vlan: 'VLAN 99', notes: 'Réparties sur les deux switchs d’étage : la panne de l’un n’éteint pas le Wi-Fi.' }),
      noeud('pcA', 'workstation', 'Postes bât. A', { zone: BAT_A, vlan: 'VLAN 110' }),
      noeud('telA', 'phone', 'Téléphones bât. A', { zone: BAT_A, vlan: 'VLAN 130', notes: 'Téléphonie hébergée chez l’opérateur : aucun autocommutateur sur le campus.' }),
      noeud('impA', 'printer', 'Copieurs bât. A', { zone: BAT_A, vlan: 'VLAN 110' }),
      noeud('mob', 'workstation', 'Portables', { zone: BAT_A, vlan: 'VLAN 40' }),

      noeud('distB1', 'switch', 'SW-DIST-B-01', { ...distB, ip: '10.20.99.21' }),
      noeud('distB2', 'switch', 'SW-DIST-B-02', { ...distB, ip: '10.20.99.22' }),
      noeud('accB1', 'access-switch', 'SW-ACC-B-01', { zone: BAT_B, vlan: 'VLAN 99', ip: '10.20.99.41' }),
      noeud('accB2', 'access-switch', 'SW-ACC-B-02', { zone: BAT_B, vlan: 'VLAN 99', ip: '10.20.99.42' }),
      noeud('apB', 'wifi', 'Bornes bât. B', { zone: BAT_B, vlan: 'VLAN 99' }),
      noeud('pcB', 'workstation', 'Postes bât. B', { zone: BAT_B, vlan: 'VLAN 210' }),
      noeud('telB', 'phone', 'Téléphones bât. B', { zone: BAT_B, vlan: 'VLAN 230' }),
      noeud('impB', 'printer', 'Copieurs bât. B', { zone: BAT_B, vlan: 'VLAN 210' }),
      noeud('inv', 'workstation', 'Invités', { zone: INVITES, vlan: 'VLAN 50' }),

      noeud('dc1', 'switch', 'SW-SALLE-01', { ...dc, ip: '10.20.10.2' }),
      noeud('dc2', 'switch', 'SW-SALLE-02', { ...dc, ip: '10.20.10.3' }),
      noeud('wlc1', 'wlan-controller', 'WLC-01', { ...wlc, role: 'active', ip: '10.20.10.31', notes: 'Mécanisme de bascule à déclarer selon le contrôleur retenu.' }),
      noeud('wlc2', 'wlan-controller', 'WLC-02', { ...wlc, role: 'passive', ip: '10.20.10.32' }),
      noeud('nac', 'nac', 'NAC-01', { ...srv, ip: '10.20.10.40', notes: 'Contrôle d’accès au réseau (802.1X) : filaire et Wi-Fi.' }),
      noeud('ad1', 'server', 'SRV-AD-01', { ...srv, ip: '10.20.10.11', notes: 'Annuaire, DNS et DHCP — premier contrôleur.' }),
      noeud('ad2', 'server', 'SRV-AD-02', { ...srv, ip: '10.20.10.12', notes: 'Second contrôleur : chacun sur un switch différent.' }),
      noeud('fic', 'server', 'SRV-FICHIERS', { ...srv, ip: '10.20.10.13' }),
      noeud('met', 'server', 'SRV-METIER', { ...srv, ip: '10.20.10.14' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { ...srv, ip: '10.20.10.20', notes: 'Prévoir une copie hors site (règle 3-2-1).' }),

      noeud('adm', 'access-switch', 'SW-ADM-01', { ...adm, ip: '10.20.190.2' }),
      noeud('bastion', 'bastion', 'BASTION', { ...adm, ip: '10.20.190.10' }),
      noeud('nms', 'nms', 'SUPERVISION', { ...adm, ip: '10.20.190.20' }),
    ],
    links: [
      lien('net', 'isp1', 'wan', { speed: G1 }),
      lien('net', 'isp2', 'wan', { speed: G1 }),
      lien('isp1', 'fw1', 'wan', { speed: G1, subnet: '198.51.100.0/29', ipA: '198.51.100.1', ipB: '198.51.100.3', routing: 'static' }),
      lien('isp2', 'fw2', 'wan', { speed: G1, subnet: '203.0.113.0/29', ipA: '203.0.113.1', ipB: '203.0.113.4', routing: 'static' }),
      lien('isp1', 'fw2', 'wan', { speed: G1, redundant: true }),
      lien('isp2', 'fw1', 'wan', { speed: G1, redundant: true }),
      lien('fw1', 'fw2', 'heartbeat', { label: 'Synchro HA' }),

      // Cœur : il route le campus ; seuls le transit et les invités montent au pare-feu.
      ...agregat(['core1', 'core2'], 'fw1', 'fiber', 'Po1', versPareFeu),
      ...agregat(['core1', 'core2'], 'fw2', 'fiber', 'Po2', versPareFeu),
      ...paire(lien, 'core1', 'core2', 'Po100', VLANS_COEUR),

      // Distribution : une paire par bâtiment, chaque switch raccordé aux deux cœurs.
      ...agregat(['core1', 'core2'], 'distA1', 'fiber', 'Po11', trunkA),
      ...agregat(['core1', 'core2'], 'distA2', 'fiber', 'Po12', trunkA),
      ...paire(lien, 'distA1', 'distA2', 'Po110', VLANS_A),
      ...agregat(['core1', 'core2'], 'distB1', 'fiber', 'Po21', trunkB),
      ...agregat(['core1', 'core2'], 'distB2', 'fiber', 'Po22', trunkB),
      ...paire(lien, 'distB1', 'distB2', 'Po120', VLANS_B),

      // Accès : chaque switch d'étage monte sur les deux switchs de distribution.
      ...agregat(['distA1', 'distA2'], 'accA1', 'fiber', 'Po111', trunkA),
      ...agregat(['distA1', 'distA2'], 'accA2', 'fiber', 'Po112', trunkA),
      ...agregat(['distB1', 'distB2'], 'accB1', 'fiber', 'Po121', trunkB),
      ...agregat(['distB1', 'distB2'], 'accB2', 'fiber', 'Po122', trunkB),
      lien('accA1', 'apA', 'ethernet', borne),
      lien('accA2', 'apA', 'ethernet', borne),
      lien('accA1', 'pcA', 'ethernet', acces('110')),
      lien('accA2', 'telA', 'ethernet', { ...acces('130'), label: 'PoE' }),
      lien('accA2', 'impA', 'ethernet', acces('110')),
      lien('apA', 'mob', 'wireless', { label: 'Wi-Fi interne', mode: 'access', vlans: '40' }),
      lien('accB1', 'apB', 'ethernet', borne),
      lien('accB2', 'apB', 'ethernet', borne),
      lien('accB1', 'pcB', 'ethernet', acces('210')),
      lien('accB2', 'telB', 'ethernet', { ...acces('230'), label: 'PoE' }),
      lien('accB2', 'impB', 'ethernet', acces('210')),
      lien('apB', 'inv', 'wireless', { label: 'Wi-Fi invités', mode: 'access', vlans: '50' }),

      // Salle serveurs : derrière le pare-feu, sur sa propre paire de switchs.
      ...agregat(['dc1', 'dc2'], 'fw1', 'fiber', 'Po3', versSalle),
      ...agregat(['dc1', 'dc2'], 'fw2', 'fiber', 'Po4', versSalle),
      ...paire(lien, 'dc1', 'dc2', 'Po200', '10'),
      ...agregat(['dc1', 'dc2'], 'wlc1', 'trunk', 'Po32', versSalle),
      ...agregat(['dc1', 'dc2'], 'wlc2', 'trunk', 'Po33', versSalle),
      lien('wlc1', 'wlc2', 'heartbeat', { label: 'Synchro des contrôleurs' }),
      ...agregat(['dc1', 'dc2'], 'nac', 'trunk', 'Po31', versSalle),
      lien('dc1', 'ad1', 'ethernet', acces('10')),
      lien('dc2', 'ad2', 'ethernet', acces('10')),
      ...agregat(['dc1', 'dc2'], 'fic', 'trunk', 'Po21', versSalle),
      ...agregat(['dc1', 'dc2'], 'met', 'trunk', 'Po22', versSalle),
      lien('dc2', 'bkp', 'ethernet', acces('10')),
      lien('fic', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),

      // Administration : un réseau à part, raccordé aux ports de gestion.
      lien('fw1', 'adm', 'ethernet', admin),
      lien('fw2', 'adm', 'ethernet', { ...admin, redundant: true }),
      lien('adm', 'bastion', 'ethernet', admin),
      lien('adm', 'nms', 'ethernet', admin),
      lien('adm', 'core1', 'oob'),
      lien('adm', 'core2', 'oob'),
      lien('adm', 'distA1', 'oob'),
      lien('adm', 'distA2', 'oob'),
      lien('adm', 'distB1', 'oob'),
      lien('adm', 'distB2', 'oob'),
      lien('adm', 'dc1', 'oob'),
      lien('adm', 'dc2', 'oob'),
    ],
    vlans: [
      { id: '10', name: 'Serveurs', subnet: '10.20.10.0/24', gateway: '10.20.10.254' },
      { id: '40', name: 'Wi-Fi interne', subnet: '10.20.40.0/24', gateway: '10.20.40.254' },
      { id: '50', name: 'Wi-Fi invités', subnet: '10.20.50.0/24', gateway: '10.20.50.254' },
      { id: '99', name: 'Administration du réseau', subnet: '10.20.99.0/24', gateway: '10.20.99.254' },
      { id: '100', name: 'Transit cœur – pare-feu', subnet: '10.20.0.0/29', gateway: '10.20.0.4', usage: 'transit' },
      { id: '110', name: 'Postes bâtiment A', subnet: '10.20.110.0/24', gateway: '10.20.110.254' },
      { id: '130', name: 'Téléphonie bâtiment A', subnet: '10.20.130.0/24', gateway: '10.20.130.254' },
      { id: '190', name: 'Administration des serveurs', subnet: '10.20.190.0/24', gateway: '10.20.190.254' },
      { id: '210', name: 'Postes bâtiment B', subnet: '10.20.210.0/24', gateway: '10.20.210.254' },
      { id: '230', name: 'Téléphonie bâtiment B', subnet: '10.20.230.0/24', gateway: '10.20.230.254' },
    ],
    flows: [
      { id: 'flux-bat-a', from: BAT_A, to: SALLE, service: 'Fichiers, annuaire, métier', protocol: 'TCP 445, TCP 389, TCP 443', action: 'autorise', purpose: 'Travail quotidien des postes du bâtiment A' },
      { id: 'flux-bat-b', from: BAT_B, to: SALLE, service: 'Fichiers, annuaire, métier', protocol: 'TCP 445, TCP 389, TCP 443', action: 'autorise', purpose: 'Travail quotidien des postes du bâtiment B' },
      { id: 'flux-navigation-a', from: BAT_A, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes', encryption: 'TLS' },
      { id: 'flux-navigation-b', from: BAT_B, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes', encryption: 'TLS' },
      { id: 'flux-invites', from: INVITES, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Internet seul pour les visiteurs', encryption: 'TLS' },
      { id: 'flux-invites-interne', from: INVITES, to: SALLE, service: 'Toute ressource interne', protocol: 'TCP, UDP', action: 'refuse', purpose: 'Les visiteurs n’atteignent aucune ressource interne' },
      { id: 'flux-admin', from: 'BASTION', to: SALLE, service: 'SSH, bureau à distance', protocol: 'TCP 22, TCP 3389', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
    ],
  }
}

/** Niveau 5 — une entreprise répartie : siège redondé, site de secours, agences en SD-WAN, cloud. */
export function multiSites(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const SIEGE = 'Siège'
  const SECOURS = 'Site de secours'
  const AGENCE_A = 'Agence A'
  const AGENCE_B = 'Agence B'
  const CLOUD = 'Cloud'
  const PERIM_S = 'Périmètre siège'
  const COEUR_S = 'Cœur siège'
  const SRV_S = 'Serveurs siège'
  const UTIL_S = 'Utilisateurs siège'
  const ADMIN_S = 'Administration siège'
  const PERIM_R = 'Périmètre secours'
  const SRV_R = 'Serveurs secours'
  const siege = { site: SIEGE } as const
  const secours = { site: SECOURS } as const
  const agA = { site: AGENCE_A, zone: AGENCE_A } as const
  const agB = { site: AGENCE_B, zone: AGENCE_B } as const
  const sdw = { ...siege, zone: PERIM_S, cluster: 'SDW-SIEGE', haTech: 'sdwan-dual-hub', role: 'active-active' } as const
  const fw = { ...siege, zone: PERIM_S, cluster: 'FW-SIEGE', haTech: 'fw-ap', vip: '10.50.99.254', vlan: 'VLAN 99' } as const
  const core = { ...siege, zone: COEUR_S, cluster: 'CORE-SIEGE', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 99' } as const
  const sws = { ...siege, zone: SRV_S, cluster: 'SRV-SIEGE', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 10' } as const
  const hvS = { ...siege, zone: SRV_S, cluster: 'VM-SIEGE', role: 'active-active', vlan: 'VLAN 10' } as const
  const hvR = { ...secours, zone: SRV_R, cluster: 'VM-SECOURS', role: 'active-active', vlan: 'VLAN 310' } as const
  const VLANS_UTIL = '20,40,99'
  const versCoeur = { speed: G10, mode: 'trunk', vlans: VLANS_UTIL } as const
  const versServeurs = { speed: G10, mode: 'access', vlans: '10' } as const
  const admin = { speed: G1, mode: 'access', vlans: '190' } as const
  const secoursAcces = { speed: G10, mode: 'access', vlans: '310' } as const
  const tunnel = { label: 'Tunnel SD-WAN', speed: '200 Mb/s' } as const
  const acces = (vlan: string) => ({ speed: G1, mode: 'access', vlans: vlan }) as const
  return {
    title: 'Entreprise multi-sites',
    nodes: [
      noeud('net', 'wan', 'Internet — opérateur A', { zone: WAN }),
      noeud('mpls', 'wan', 'Réseau privé — opérateur B', { zone: WAN, notes: 'Second transport, indépendant d’Internet.' }),

      // Le cloud forme sa propre colonne, à côté des sites : le réseau virtuel en tête, ses services dessous.
      noeud('vpc', 'vpc', 'Réseau virtuel', { zone: CLOUD, rank: 1, notes: 'Joint par le lien privé, et par un VPN de secours sur Internet.' }),
      noeud('wit', 'witness', 'Témoin VM-SECOURS', { zone: CLOUD, cluster: 'VM-SECOURS', role: 'witness', rank: 2, notes: 'Hors des deux sites : il départage la grappe de secours.' }),
      noeud('obj', 'object-storage', 'COPIE-HORS-SITE', { zone: CLOUD, rank: 2, notes: 'Troisième copie des sauvegardes, verrouillée en écriture.' }),

      // ── Siège ──
      noeud('sdw1', 'sdwan', 'SDW-SIEGE-01', { ...sdw, ip: '10.50.0.1' }),
      noeud('sdw2', 'sdwan', 'SDW-SIEGE-02', { ...sdw, ip: '10.50.0.2' }),
      noeud('fwS1', 'firewall', 'FW-SIEGE-01', { ...fw, role: 'active', ip: '10.50.99.251' }),
      noeud('fwS2', 'firewall', 'FW-SIEGE-02', { ...fw, role: 'passive', ip: '10.50.99.252' }),
      noeud('coreS1', 'core-switch', 'SW-CORE-SIEGE-01', { ...core, ip: '10.50.99.1' }),
      noeud('coreS2', 'core-switch', 'SW-CORE-SIEGE-02', { ...core, ip: '10.50.99.2' }),
      noeud('accS1', 'access-switch', 'SW-ACC-SIEGE-01', { ...siege, zone: UTIL_S, vlan: 'VLAN 99', ip: '10.50.99.11' }),
      noeud('accS2', 'access-switch', 'SW-ACC-SIEGE-02', { ...siege, zone: UTIL_S, vlan: 'VLAN 99', ip: '10.50.99.12' }),
      noeud('apS', 'wifi', 'Bornes siège', { ...siege, zone: UTIL_S, vlan: 'VLAN 99' }),
      noeud('pcS', 'workstation', 'Postes siège', { ...siege, zone: UTIL_S, vlan: 'VLAN 20' }),
      noeud('mobS', 'workstation', 'Portables siège', { ...siege, zone: UTIL_S, vlan: 'VLAN 40' }),
      noeud('swsS1', 'switch', 'SW-SRV-SIEGE-01', { ...sws, ip: '10.50.10.2' }),
      noeud('swsS2', 'switch', 'SW-SRV-SIEGE-02', { ...sws, ip: '10.50.10.3' }),
      noeud('hvS1', 'hypervisor', 'HV-SIEGE-01', { ...hvS, ip: '10.50.10.11', notes: 'Mécanisme de bascule à déclarer selon l’hyperviseur retenu.' }),
      noeud('hvS2', 'hypervisor', 'HV-SIEGE-02', { ...hvS, ip: '10.50.10.12' }),
      noeud('hvS3', 'hypervisor', 'HV-SIEGE-03', { ...hvS, ip: '10.50.10.13' }),
      noeud('stoS', 'storage', 'BAIE-SIEGE', { ...siege, zone: SRV_S, haTech: 'dual-controller', ip: '10.50.10.20', vlan: 'VLAN 10' }),
      noeud('bkpS', 'backup', 'SAUVEGARDE-SIEGE', { ...siege, zone: SRV_S, ip: '10.50.10.30', vlan: 'VLAN 10' }),
      noeud('adm', 'access-switch', 'SW-ADM-SIEGE', { ...siege, zone: ADMIN_S, ip: '10.50.190.2', vlan: 'VLAN 190' }),
      noeud('bastion', 'bastion', 'BASTION', { ...siege, zone: ADMIN_S, ip: '10.50.190.10', vlan: 'VLAN 190', notes: 'Seul point d’entrée de l’administration, pour tous les sites.' }),
      noeud('nms', 'nms', 'SUPERVISION', { ...siege, zone: ADMIN_S, ip: '10.50.190.20', vlan: 'VLAN 190', notes: 'Supervise le siège, le site de secours et les agences.' }),

      // ── Site de secours : de quoi redémarrer l'essentiel, sans doublon ──
      noeud('sdwR', 'sdwan', 'SDW-SECOURS-01', { ...secours, zone: PERIM_R, ip: '10.60.0.1', notes: 'Site de secours volontairement sans doublon : il ne sert qu’après un sinistre au siège.' }),
      noeud('fwR', 'firewall', 'FW-SECOURS-01', { ...secours, zone: PERIM_R, ip: '10.60.10.254', vlan: 'VLAN 310' }),
      noeud('swR', 'switch', 'SW-SRV-SECOURS-01', { ...secours, zone: SRV_R, ip: '10.60.10.2', vlan: 'VLAN 310' }),
      noeud('hvR1', 'hypervisor', 'HV-SECOURS-01', { ...hvR, ip: '10.60.10.11' }),
      noeud('hvR2', 'hypervisor', 'HV-SECOURS-02', { ...hvR, ip: '10.60.10.12' }),
      noeud('stoR', 'storage', 'BAIE-SECOURS', { ...secours, zone: SRV_R, haTech: 'dual-controller', ip: '10.60.10.20', vlan: 'VLAN 310' }),
      noeud('bkpR', 'backup', 'SAUVEGARDE-SECOURS', { ...secours, zone: SRV_R, ip: '10.60.10.30', vlan: 'VLAN 310' }),

      // ── Agences : un boîtier, deux transports ──
      noeud('sdwA', 'sdwan', 'SDW-AGENCE-A', { ...agA, ip: '10.71.20.254', vlan: 'VLAN 120', notes: 'Un seul boîtier par agence, sur deux transports : le compromis habituel. Un boîtier de rechange en stock couvre la panne.' }),
      noeud('swA', 'access-switch', 'SW-AGENCE-A', { ...agA, ip: '10.71.20.2', vlan: 'VLAN 120' }),
      noeud('apA', 'wifi', 'Borne agence A', { ...agA, ip: '10.71.20.3', vlan: 'VLAN 120' }),
      noeud('pcA', 'workstation', 'Postes agence A', { ...agA, vlan: 'VLAN 120' }),
      noeud('impA', 'printer', 'Copieur agence A', { ...agA, vlan: 'VLAN 120' }),
      noeud('mobA', 'workstation', 'Portables agence A', { ...agA, vlan: 'VLAN 140' }),

      noeud('sdwB', 'sdwan', 'SDW-AGENCE-B', { ...agB, ip: '10.72.20.254', vlan: 'VLAN 220' }),
      noeud('r5g', 'router-5g', '5G-AGENCE-B', { ...agB, haTech: 'lte-backup', notes: 'Cette agence n’a qu’un accès filaire : le secours passe par le réseau mobile.' }),
      noeud('swB', 'access-switch', 'SW-AGENCE-B', { ...agB, ip: '10.72.20.2', vlan: 'VLAN 220' }),
      noeud('apB', 'wifi', 'Borne agence B', { ...agB, ip: '10.72.20.3', vlan: 'VLAN 220' }),
      noeud('pcB', 'workstation', 'Postes agence B', { ...agB, vlan: 'VLAN 220' }),
      noeud('mobB', 'workstation', 'Portables agence B', { ...agB, vlan: 'VLAN 240' }),
    ],
    links: [
      // Siège : deux boîtiers SD-WAN, chacun sur les deux transports.
      lien('net', 'sdw1', 'wan', { speed: G1, subnet: '198.51.100.0/30', ipA: '198.51.100.1', ipB: '198.51.100.2' }),
      lien('mpls', 'sdw1', 'wan', { speed: '500 Mb/s' }),
      lien('net', 'sdw2', 'wan', { speed: G1, subnet: '203.0.113.0/30', ipA: '203.0.113.1', ipB: '203.0.113.2' }),
      lien('mpls', 'sdw2', 'wan', { speed: '500 Mb/s' }),
      lien('sdw1', 'sdw2', 'heartbeat', { label: 'Synchro' }),
      lien('sdw1', 'fwS1', 'fiber', { speed: G10 }),
      lien('sdw2', 'fwS2', 'fiber', { speed: G10 }),
      lien('sdw1', 'fwS2', 'fiber', { speed: G10, redundant: true }),
      lien('sdw2', 'fwS1', 'fiber', { speed: G10, redundant: true }),
      lien('fwS1', 'fwS2', 'heartbeat', { label: 'Synchro HA' }),

      ...agregat(['coreS1', 'coreS2'], 'fwS1', 'fiber', 'Po1', versCoeur),
      ...agregat(['coreS1', 'coreS2'], 'fwS2', 'fiber', 'Po2', versCoeur),
      ...paire(lien, 'coreS1', 'coreS2', 'Po100', VLANS_UTIL),
      ...agregat(['coreS1', 'coreS2'], 'accS1', 'fiber', 'Po11', versCoeur),
      ...agregat(['coreS1', 'coreS2'], 'accS2', 'fiber', 'Po12', versCoeur),
      lien('accS1', 'apS', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,99' }),
      lien('accS2', 'apS', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,99' }),
      lien('accS2', 'pcS', 'ethernet', acces('20')),
      lien('apS', 'mobS', 'wireless', { label: 'Wi-Fi interne', mode: 'access', vlans: '40' }),

      ...agregat(['swsS1', 'swsS2'], 'fwS1', 'fiber', 'Po3', versServeurs),
      ...agregat(['swsS1', 'swsS2'], 'fwS2', 'fiber', 'Po4', versServeurs),
      ...paire(lien, 'swsS1', 'swsS2', 'Po200', '10'),
      ...agregat(['swsS1', 'swsS2'], 'hvS1', 'trunk', 'Po21', versServeurs),
      ...agregat(['swsS1', 'swsS2'], 'hvS2', 'trunk', 'Po22', versServeurs),
      ...agregat(['swsS1', 'swsS2'], 'hvS3', 'trunk', 'Po23', versServeurs),
      lien('hvS1', 'hvS2', 'heartbeat', { label: 'Battement de cœur' }),
      lien('hvS2', 'hvS3', 'heartbeat', { label: 'Battement de cœur' }),
      ...agregat(['swsS1', 'swsS2'], 'stoS', 'trunk', 'Po31', versServeurs),
      ...agregat(['swsS1', 'swsS2'], 'bkpS', 'trunk', 'Po32', versServeurs),
      lien('stoS', 'bkpS', 'replication', { label: 'Sauvegarde nocturne' }),

      lien('fwS1', 'adm', 'ethernet', admin),
      lien('fwS2', 'adm', 'ethernet', { ...admin, redundant: true }),
      lien('adm', 'bastion', 'ethernet', admin),
      lien('adm', 'nms', 'ethernet', admin),
      lien('adm', 'coreS1', 'oob'),
      lien('adm', 'coreS2', 'oob'),
      lien('adm', 'swsS1', 'oob'),
      lien('adm', 'swsS2', 'oob'),
      lien('adm', 'stoS', 'oob'),

      // Site de secours : les mêmes données, répliquées, et de quoi les faire tourner.
      lien('net', 'sdwR', 'wan', { speed: G1 }),
      lien('mpls', 'sdwR', 'wan', { speed: '500 Mb/s' }),
      lien('sdw1', 'sdwR', 'overlay', { ...tunnel, label: 'Tunnel inter-sites', speed: '500 Mb/s' }),
      lien('sdw2', 'sdwR', 'overlay', { ...tunnel, label: 'Tunnel inter-sites', speed: '500 Mb/s', redundant: true }),
      lien('sdwR', 'fwR', 'fiber', { speed: G10 }),
      lien('fwR', 'swR', 'fiber', secoursAcces),
      lien('swR', 'hvR1', 'fiber', secoursAcces),
      lien('swR', 'hvR2', 'fiber', secoursAcces),
      lien('hvR1', 'hvR2', 'heartbeat', { label: 'Battement de cœur' }),
      lien('swR', 'stoR', 'fiber', secoursAcces),
      lien('swR', 'bkpR', 'fiber', secoursAcces),
      lien('stoS', 'stoR', 'replication', { label: 'Réplication asynchrone' }),
      lien('bkpS', 'bkpR', 'replication', { label: 'Copie des sauvegardes' }),

      // Agence A : fibre et réseau privé ; un tunnel vers le siège, un autre vers le secours.
      lien('net', 'sdwA', 'wan', { speed: G1 }),
      lien('mpls', 'sdwA', 'wan', { speed: '100 Mb/s' }),
      lien('sdwA', 'sdw1', 'overlay', tunnel),
      lien('sdwA', 'sdwR', 'overlay', { ...tunnel, redundant: true }),
      lien('sdwA', 'swA', 'ethernet', { speed: G1, mode: 'trunk', vlans: '120,140' }),
      lien('swA', 'apA', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '120,140' }),
      lien('swA', 'pcA', 'ethernet', acces('120')),
      lien('swA', 'impA', 'ethernet', acces('120')),
      lien('apA', 'mobA', 'wireless', { label: 'Wi-Fi interne', mode: 'access', vlans: '140' }),

      // Agence B : un seul accès filaire, secouru par le réseau mobile.
      lien('net', 'sdwB', 'wan', { speed: '300 Mb/s' }),
      lien('net', 'r5g', 'wan', { label: 'Secours 5G', speed: '100 Mb/s', redundant: true }),
      lien('r5g', 'sdwB', 'ethernet', { speed: G1 }),
      lien('sdwB', 'sdw2', 'overlay', tunnel),
      lien('sdwB', 'sdwR', 'overlay', { ...tunnel, redundant: true }),
      lien('sdwB', 'swB', 'ethernet', { speed: G1, mode: 'trunk', vlans: '220,240' }),
      lien('swB', 'apB', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '220,240' }),
      lien('swB', 'pcB', 'ethernet', acces('220')),
      lien('apB', 'mobB', 'wireless', { label: 'Wi-Fi interne', mode: 'access', vlans: '240' }),

      // Cloud : les ressources privées par le lien dédié, un VPN sur Internet en secours.
      lien('mpls', 'vpc', 'wan', { label: 'Lien privé', speed: G1 }),
      lien('net', 'vpc', 'vpn', { label: 'VPN de secours', speed: '500 Mb/s', redundant: true }),
      lien('vpc', 'wit', 'overlay', { speed: G1 }),
      lien('vpc', 'obj', 'overlay', { speed: G1 }),
      lien('bkpS', 'obj', 'replication', { label: 'Copie hors site' }),
    ],
    vlans: [
      { id: '10', name: 'Serveurs siège', subnet: '10.50.10.0/24', gateway: '10.50.10.254' },
      { id: '20', name: 'Postes siège', subnet: '10.50.20.0/24', gateway: '10.50.20.254' },
      { id: '40', name: 'Wi-Fi siège', subnet: '10.50.40.0/24', gateway: '10.50.40.254' },
      { id: '99', name: 'Administration siège', subnet: '10.50.99.0/24', gateway: '10.50.99.254' },
      { id: '190', name: 'Administration hors bande', subnet: '10.50.190.0/24', gateway: '10.50.190.254' },
      { id: '120', name: 'Postes agence A', subnet: '10.71.20.0/24', gateway: '10.71.20.254' },
      { id: '140', name: 'Wi-Fi agence A', subnet: '10.71.40.0/24', gateway: '10.71.40.254' },
      { id: '220', name: 'Postes agence B', subnet: '10.72.20.0/24', gateway: '10.72.20.254' },
      { id: '240', name: 'Wi-Fi agence B', subnet: '10.72.40.0/24', gateway: '10.72.40.254' },
      { id: '310', name: 'Serveurs secours', subnet: '10.60.10.0/24', gateway: '10.60.10.254' },
    ],
    flows: [
      { id: 'flux-siege', from: UTIL_S, to: SRV_S, service: 'Fichiers, annuaire, métier', protocol: 'TCP 445, TCP 389, TCP 443', action: 'autorise', purpose: 'Travail quotidien des postes du siège' },
      { id: 'flux-navigation', from: UTIL_S, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes du siège', encryption: 'TLS' },
      { id: 'flux-agence-a', from: AGENCE_A, to: SRV_S, service: 'Applications métier', protocol: 'TCP 443', action: 'autorise', purpose: 'Les agences travaillent sur les serveurs du siège', encryption: 'Tunnel SD-WAN (IPsec)' },
      { id: 'flux-agence-b', from: AGENCE_B, to: SRV_S, service: 'Applications métier', protocol: 'TCP 443', action: 'autorise', purpose: 'Les agences travaillent sur les serveurs du siège', encryption: 'Tunnel SD-WAN (IPsec)' },
      { id: 'flux-admin', from: 'BASTION', to: SRV_S, service: 'SSH, bureau à distance', protocol: 'TCP 22, TCP 3389', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
      { id: 'flux-replication', from: SRV_S, to: SRV_R, service: 'Réplication des baies et des sauvegardes', protocol: 'TCP 3260, TCP 443', action: 'autorise', purpose: 'Le site de secours reçoit les données en continu', encryption: 'Tunnel SD-WAN (IPsec)' },
    ],
  }
}

/** Niveau 5 — un centre de données : fabrique spine-leaf, bordure, calcul, conteneurs, stockage. */
export function centreDeDonnees(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const BORDURE = 'Bordure'
  const FABRIQUE = 'Fabrique'
  const CALCUL = 'Calcul'
  const STOCKAGE = 'Stockage'
  const ADMIN = 'Administration'
  const rtr = { zone: BORDURE, cluster: 'BORD-BGP', haTech: 'bgp-multihoming', role: 'active-active', dualPower: true } as const
  const fw = { zone: BORDURE, cluster: 'FW-HA', haTech: 'fw-ap', vip: '10.90.1.4', vlan: 'VLAN 400', dualPower: true } as const
  const bord = { zone: BORDURE, cluster: 'LEAF-BORD', haTech: 'mlag', role: 'active-active', vip: '10.90.1.1', vlan: 'VLAN 400', dualPower: true } as const
  // Répartiteurs « en bras » : raccordés aux leafs de bordure, donc rangés sous eux.
  const adc = { zone: BORDURE, cluster: 'LB-HA', haTech: 'adc-ha', vip: '10.90.180.10', vlan: 'VLAN 180', rank: 5, dualPower: true } as const
  const spine = { zone: FABRIQUE, dualPower: true } as const
  const leafA = { zone: FABRIQUE, cluster: 'LEAF-A', haTech: 'mlag', role: 'active-active', vip: '10.90.100.254', vlan: 'VLAN 100', dualPower: true } as const
  const leafB = { zone: FABRIQUE, cluster: 'LEAF-B', haTech: 'mlag', role: 'active-active', vip: '10.90.110.254', vlan: 'VLAN 110', dualPower: true } as const
  const leafC = { zone: FABRIQUE, cluster: 'LEAF-C', haTech: 'mlag', role: 'active-active', vip: '10.90.120.254', vlan: 'VLAN 120', dualPower: true } as const
  const hv = { zone: CALCUL, cluster: 'CLUSTER-VM', role: 'active-active', vlan: 'VLAN 100', dualPower: true } as const
  const k8s = { zone: CALCUL, vlan: 'VLAN 110', dualPower: true } as const
  /*
    Une rangée par usage : le calcul sous les leafs, puis le stockage et les outils
    d'administration sur la rangée suivante. Tout laisser sur la couche « serveurs » donnerait
    une rangée de dix-sept équipements, deux fois plus large que la fabrique qui la porte.
  */
  const RANGEE_STOCKAGE = 7
  const sto = { zone: STOCKAGE, vlan: 'VLAN 120', dualPower: true, rank: RANGEE_STOCKAGE } as const
  const adm = { zone: ADMIN, vlan: 'VLAN 190' } as const
  const outil = { ...adm, rank: RANGEE_STOCKAGE } as const
  const versBordure = { speed: G25, mode: 'trunk', vlans: '180,400' } as const
  const versHv = { speed: G25, mode: 'trunk', vlans: '100' } as const
  const versK8s = { speed: G25, mode: 'access', vlans: '110' } as const
  const versStockage = { speed: G25, mode: 'access', vlans: '120' } as const
  const admin = { speed: G1, mode: 'access', vlans: '190' } as const

  // Sous-couche routée : chaque leaf monte sur chaque spine, par une liaison point à point.
  const LEAFS = ['bl1', 'bl2', 'lfA1', 'lfA2', 'lfB1', 'lfB2', 'lfC1', 'lfC2']
  const SPINES = ['sp1', 'sp2']
  const sousCouche = LEAFS.flatMap((leaf, rangLeaf) =>
    SPINES.map((sp, rangSpine) => {
      const base = (rangLeaf * SPINES.length + rangSpine) * 2
      return lien(sp, leaf, 'fiber', {
        speed: G100,
        subnet: `10.90.0.${base}/31`,
        ipA: `10.90.0.${base}`,
        ipB: `10.90.0.${base + 1}`,
        routing: 'bgp',
      })
    }),
  )

  return {
    title: 'Centre de données spine-leaf',
    layerNames: { '5': 'Répartition & administration', '6': 'Calcul', '7': 'Stockage & outils' },
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('isp1', 'wan', 'Opérateur A', { zone: WAN }),
      noeud('isp2', 'wan', 'Opérateur B', { zone: WAN }),

      noeud('rtr1', 'router', 'RTR-BORD-01', { ...rtr, ip: '10.90.255.11', notes: 'Chaque routeur annonce les préfixes publics à son opérateur.' }),
      noeud('rtr2', 'router', 'RTR-BORD-02', { ...rtr, ip: '10.90.255.12' }),
      noeud('fw1', 'firewall', 'FW-01', { ...fw, role: 'active', ip: '10.90.1.5' }),
      noeud('fw2', 'firewall', 'FW-02', { ...fw, role: 'passive', ip: '10.90.1.6' }),
      noeud('bl1', 'leaf', 'LEAF-BORD-01', { ...bord, ip: '10.90.1.2', notes: 'Leafs de bordure : la seule sortie de la fabrique.' }),
      noeud('bl2', 'leaf', 'LEAF-BORD-02', { ...bord, ip: '10.90.1.3' }),
      noeud('adc1', 'loadbalancer', 'LB-01', { ...adc, role: 'active', ip: '10.90.180.11', notes: 'Répartition de charge et terminaison TLS des services publiés.' }),
      noeud('adc2', 'loadbalancer', 'LB-02', { ...adc, role: 'passive', ip: '10.90.180.12' }),

      noeud('sp1', 'spine', 'SPINE-01', { ...spine, ip: '10.90.255.1', notes: 'Les spines ne portent aucun équipement : ils relient les leafs entre eux.' }),
      noeud('sp2', 'spine', 'SPINE-02', { ...spine, ip: '10.90.255.2' }),
      noeud('lfA1', 'leaf', 'LEAF-A-01', { ...leafA, ip: '10.90.100.2' }),
      noeud('lfA2', 'leaf', 'LEAF-A-02', { ...leafA, ip: '10.90.100.3' }),
      noeud('lfB1', 'leaf', 'LEAF-B-01', { ...leafB, ip: '10.90.110.2' }),
      noeud('lfB2', 'leaf', 'LEAF-B-02', { ...leafB, ip: '10.90.110.3' }),
      noeud('lfC1', 'leaf', 'LEAF-C-01', { ...leafC, ip: '10.90.120.2' }),
      noeud('lfC2', 'leaf', 'LEAF-C-02', { ...leafC, ip: '10.90.120.3' }),

      noeud('hv1', 'hypervisor', 'HV-01', { ...hv, ip: '10.90.100.11', notes: 'Mécanisme de bascule à déclarer selon l’hyperviseur retenu.' }),
      noeud('hv2', 'hypervisor', 'HV-02', { ...hv, ip: '10.90.100.12' }),
      noeud('hv3', 'hypervisor', 'HV-03', { ...hv, ip: '10.90.100.13', notes: 'Dans l’autre travée : le VLAN de production y est étendu par la fabrique.' }),
      noeud('hv4', 'hypervisor', 'HV-04', { ...hv, ip: '10.90.100.14' }),
      noeud('k8c1', 'k8s-control-plane', 'K8S-CONTROLE-01', { ...k8s, ip: '10.90.110.11', notes: 'Trois nœuds de contrôle : la grappe garde sa majorité si l’un tombe.' }),
      noeud('k8c2', 'k8s-control-plane', 'K8S-CONTROLE-02', { ...k8s, ip: '10.90.110.12' }),
      noeud('k8c3', 'k8s-control-plane', 'K8S-CONTROLE-03', { ...k8s, ip: '10.90.110.13' }),
      noeud('k8n1', 'k8s-node', 'K8S-NOEUDS-A', { ...k8s, ip: '10.90.110.21' }),
      noeud('k8n2', 'k8s-node', 'K8S-NOEUDS-B', { ...k8s, ip: '10.90.110.22' }),

      noeud('nvme1', 'nvme-storage', 'BAIE-NVME-01', { ...sto, haTech: 'dual-controller', ip: '10.90.120.11' }),
      noeud('nvme2', 'nvme-storage', 'BAIE-NVME-02', { ...sto, haTech: 'dual-controller', ip: '10.90.120.12', notes: 'Seconde baie : les volumes critiques y sont en miroir.' }),
      noeud('obj', 'object-storage', 'STOCKAGE-OBJET', { ...sto, ip: '10.90.120.15' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { ...sto, ip: '10.90.120.20' }),
      noeud('coffre', 'tape-backup', 'COPIE-IMMUABLE', { zone: STOCKAGE, rank: RANGEE_STOCKAGE, notes: 'Copie hors ligne ou immuable : la seule qui résiste à un rançongiciel.' }),

      noeud('adm1', 'access-switch', 'SW-ADM-01', { ...adm, ip: '10.90.190.2', notes: 'Ports de gestion des équipements « 01 ».' }),
      noeud('adm2', 'access-switch', 'SW-ADM-02', { ...adm, ip: '10.90.190.3', notes: 'Ports de gestion des équipements « 02 » : perdre un switch d’administration ne rend pas la fabrique aveugle.' }),
      noeud('bastion', 'bastion', 'BASTION', { ...outil, ip: '10.90.190.10', notes: 'Seul point d’entrée de l’administration.' }),
      noeud('nms', 'nms', 'SUPERVISION', { ...outil, ip: '10.90.190.20' }),
      noeud('console', 'console-server', 'CONSOLE-01', { ...outil, ip: '10.90.190.30', notes: 'Ports console de la bordure : l’accès de dernier recours.' }),

      noeud('upsA', 'ups', 'Onduleur A', { notes: 'Chaîne A.' }),
      noeud('upsB', 'ups', 'Onduleur B', { notes: 'Chaîne B.' }),
      noeud('pduA', 'pdu', 'PDU A'),
      noeud('pduB', 'pdu', 'PDU B'),
    ],
    links: [
      lien('net', 'isp1', 'wan', { speed: G10 }),
      lien('net', 'isp2', 'wan', { speed: G10 }),
      lien('isp1', 'rtr1', 'wan', { speed: G10, subnet: '198.51.100.0/30', ipA: '198.51.100.1', ipB: '198.51.100.2', routing: 'bgp' }),
      lien('isp2', 'rtr2', 'wan', { speed: G10, subnet: '203.0.113.0/30', ipA: '203.0.113.1', ipB: '203.0.113.2', routing: 'bgp' }),
      lien('rtr1', 'rtr2', 'heartbeat', { label: 'iBGP' }),
      lien('rtr1', 'fw1', 'fiber', { speed: G10 }),
      lien('rtr2', 'fw2', 'fiber', { speed: G10 }),
      lien('rtr1', 'fw2', 'fiber', { speed: G10, redundant: true }),
      lien('rtr2', 'fw1', 'fiber', { speed: G10, redundant: true }),
      lien('fw1', 'fw2', 'heartbeat', { label: 'Synchro HA' }),

      // Bordure : tout ce qui entre dans la fabrique ou en sort passe par les pare-feu.
      ...agregat(['bl1', 'bl2'], 'fw1', 'fiber', 'Po1', versBordure),
      ...agregat(['bl1', 'bl2'], 'fw2', 'fiber', 'Po2', versBordure),
      ...paire(lien, 'bl1', 'bl2', 'Po100', '180,400', G100),
      ...agregat(['bl1', 'bl2'], 'adc1', 'fiber', 'Po11', { speed: G25, mode: 'access', vlans: '180' }),
      ...agregat(['bl1', 'bl2'], 'adc2', 'fiber', 'Po12', { speed: G25, mode: 'access', vlans: '180' }),
      lien('adc1', 'adc2', 'heartbeat', { label: 'Synchro des sessions' }),

      ...sousCouche,
      ...paire(lien, 'lfA1', 'lfA2', 'Po110', '100', G100),
      ...paire(lien, 'lfB1', 'lfB2', 'Po120', '100,110', G100),
      ...paire(lien, 'lfC1', 'lfC2', 'Po130', '120', G100),
      // Sur-couche : le VLAN de production existe dans deux travées, la fabrique l'étend.
      lien('lfA1', 'lfB1', 'overlay', { label: 'VXLAN — production étendue', speed: G100, vlans: '100' }),

      // Calcul : chaque hôte sur les deux leafs de sa travée.
      ...agregat(['lfA1', 'lfA2'], 'hv1', 'trunk', 'Po21', versHv),
      ...agregat(['lfA1', 'lfA2'], 'hv2', 'trunk', 'Po22', versHv),
      ...agregat(['lfB1', 'lfB2'], 'hv3', 'trunk', 'Po23', versHv),
      ...agregat(['lfB1', 'lfB2'], 'hv4', 'trunk', 'Po24', versHv),
      lien('hv1', 'hv2', 'heartbeat', { label: 'Battement de cœur' }),
      lien('hv2', 'hv3', 'heartbeat', { label: 'Battement de cœur' }),
      lien('hv3', 'hv4', 'heartbeat', { label: 'Battement de cœur' }),
      ...agregat(['lfB1', 'lfB2'], 'k8c1', 'trunk', 'Po31', versK8s),
      ...agregat(['lfB1', 'lfB2'], 'k8c2', 'trunk', 'Po32', versK8s),
      ...agregat(['lfB1', 'lfB2'], 'k8c3', 'trunk', 'Po33', versK8s),
      ...agregat(['lfB1', 'lfB2'], 'k8n1', 'trunk', 'Po34', versK8s),
      ...agregat(['lfB1', 'lfB2'], 'k8n2', 'trunk', 'Po35', versK8s),

      // Stockage : sa propre travée, atteinte en routé depuis le calcul.
      ...agregat(['lfC1', 'lfC2'], 'nvme1', 'trunk', 'Po41', versStockage),
      ...agregat(['lfC1', 'lfC2'], 'nvme2', 'trunk', 'Po42', versStockage),
      ...agregat(['lfC1', 'lfC2'], 'obj', 'trunk', 'Po43', versStockage),
      ...agregat(['lfC1', 'lfC2'], 'bkp', 'trunk', 'Po44', versStockage),
      lien('nvme1', 'nvme2', 'replication', { label: 'Miroir synchrone' }),
      lien('nvme1', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),
      lien('bkp', 'coffre', 'replication', { label: 'Copie immuable' }),

      // Administration : un réseau à part, raccordé aux ports de gestion de toute la fabrique.
      lien('fw1', 'adm1', 'ethernet', admin),
      lien('fw2', 'adm1', 'ethernet', { ...admin, redundant: true }),
      lien('fw2', 'adm2', 'ethernet', admin),
      lien('fw1', 'adm2', 'ethernet', { ...admin, redundant: true }),
      lien('adm1', 'adm2', 'trunk', { speed: G1, mode: 'trunk', vlans: '190' }),
      lien('adm1', 'bastion', 'ethernet', admin),
      lien('adm2', 'nms', 'ethernet', admin),
      lien('adm1', 'console', 'ethernet', admin),
      lien('adm2', 'console', 'ethernet', { ...admin, redundant: true }),
      ...[...SPINES, ...LEAFS].map((id) => lien(id.endsWith('1') ? 'adm1' : 'adm2', id, 'oob')),
      lien('console', 'rtr1', 'oob', { label: 'Port console' }),
      lien('console', 'rtr2', 'oob', { label: 'Port console' }),
      lien('console', 'fw1', 'oob', { label: 'Port console' }),
      lien('console', 'fw2', 'oob', { label: 'Port console' }),

      lien('upsA', 'pduA', 'power', { label: 'Chaîne A' }),
      lien('upsB', 'pduB', 'power', { label: 'Chaîne B' }),
    ],
    vlans: [
      { id: '100', name: 'Production', subnet: '10.90.100.0/24', gateway: '10.90.100.254' },
      { id: '110', name: 'Conteneurs', subnet: '10.90.110.0/24', gateway: '10.90.110.254' },
      { id: '120', name: 'Stockage', subnet: '10.90.120.0/24', gateway: '10.90.120.254' },
      { id: '180', name: 'Services publiés', subnet: '10.90.180.0/24', gateway: '10.90.180.254' },
      { id: '190', name: 'Administration', subnet: '10.90.190.0/24', gateway: '10.90.190.254' },
      { id: '400', name: 'Transit bordure – pare-feu', subnet: '10.90.1.0/29', gateway: '10.90.1.4', usage: 'transit' },
    ],
    flows: [
      { id: 'flux-publication', from: WAN, to: 'LB-01', service: 'HTTPS', protocol: 'TCP 443', action: 'autorise', purpose: 'Publication des services', encryption: 'TLS 1.3' },
      { id: 'flux-admin-calcul', from: 'BASTION', to: CALCUL, service: 'SSH, API des hôtes', protocol: 'TCP 22, TCP 443', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
      { id: 'flux-admin-stockage', from: 'BASTION', to: STOCKAGE, service: 'Consoles des baies', protocol: 'TCP 443', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
      { id: 'flux-supervision', from: 'SUPERVISION', to: FABRIQUE, service: 'SNMP, télémétrie', protocol: 'UDP 161, TCP 57400', action: 'autorise', purpose: 'Supervision de la fabrique' },
    ],
  }
}
