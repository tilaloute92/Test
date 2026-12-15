import type { Diagram } from '../types'
import { atelier } from './modelesOutils'

/*
  Modèles des niveaux 1 et 2 : un seul chemin, aucune redondance. Ce sont ceux qu'on dessine
  en premier — et ceux dont la relecture dira, à juste titre, que tout y est un point de
  passage obligé.

  Les adresses publiques viennent des plages réservées à la documentation (RFC 5737) : elles
  ne désignent le réseau de personne.
*/

const WAN = 'WAN'
const G1 = '1 Gb/s'
const G10 = '10 Gb/s'

/** Niveau 1 — une box, un switch, un seul réseau. */
export function petitBureau(): Diagram {
  const { noeud, lien } = atelier()
  const BUREAU = 'Bureau'
  const V1 = 'VLAN 1'
  const acces = { speed: G1, mode: 'access', vlans: '1' } as const
  return {
    title: 'Petit bureau',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('box', 'router', 'Box opérateur', { zone: BUREAU, ip: '192.168.1.1', vlan: V1, notes: 'Routeur, pare-feu et DHCP du bureau.' }),
      noeud('sw', 'access-switch', 'SW-01', { zone: BUREAU, ip: '192.168.1.2', vlan: V1 }),
      noeud('ap', 'wifi', 'AP-01', { zone: BUREAU, ip: '192.168.1.3', vlan: V1 }),
      noeud('nas', 'storage', 'NAS', { zone: BUREAU, ip: '192.168.1.10', vlan: V1, notes: 'Dossiers partagés.' }),
      noeud('sauv', 'backup', 'Sauvegarde hors site', { zone: 'Hors site', notes: 'Copie chiffrée du NAS, chaque nuit : disque emporté ou service en ligne.' }),
      noeud('pc', 'workstation', 'Postes fixes', { zone: BUREAU, vlan: V1 }),
      noeud('mob', 'workstation', 'Portables et mobiles', { zone: BUREAU, vlan: V1 }),
      noeud('imp', 'printer', 'Imprimante', { zone: BUREAU, ip: '192.168.1.20', vlan: V1 }),
    ],
    links: [
      lien('net', 'box', 'wan', { label: 'Fibre', speed: G1 }),
      lien('box', 'sw', 'ethernet', acces),
      lien('sw', 'ap', 'ethernet', { ...acces, label: 'PoE' }),
      lien('sw', 'nas', 'ethernet', acces),
      lien('sw', 'pc', 'ethernet', acces),
      lien('sw', 'imp', 'ethernet', acces),
      lien('ap', 'mob', 'wireless', { label: 'Wi-Fi', mode: 'access', vlans: '1' }),
      lien('nas', 'sauv', 'replication', { label: 'Sauvegarde nocturne' }),
    ],
    vlans: [{ id: '1', name: 'Réseau du bureau', subnet: '192.168.1.0/24', gateway: '192.168.1.1' }],
  }
}

/** Niveau 1 — le premier cloisonnement : bureautique, téléphonie, invités. */
export function bureauCloisonne(): Diagram {
  const { noeud, lien } = atelier()
  const PERIMETRE = 'Périmètre'
  const BUREAUX = 'Bureaux'
  const SERVEURS = 'Serveurs'
  const INVITES = 'Invités'
  const V10 = 'VLAN 10'
  const acces10 = { speed: G1, mode: 'access', vlans: '10' } as const
  return {
    title: 'Bureau cloisonné',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('box', 'modem', 'Box opérateur', { zone: WAN, notes: 'En mode pont : l’adresse publique est portée par le pare-feu.' }),
      noeud('fw', 'firewall', 'FW-01', { zone: PERIMETRE, ip: '192.168.10.254', vlan: V10, notes: 'Passerelle des trois réseaux ; les invités ne voient qu’Internet.' }),
      noeud('sw', 'access-switch', 'SW-POE-01', { zone: BUREAUX, ip: '192.168.10.2', vlan: V10 }),
      noeud('ap1', 'wifi', 'AP-ACCUEIL', { zone: BUREAUX, ip: '192.168.10.3', vlan: V10 }),
      noeud('ap2', 'wifi', 'AP-BUREAUX', { zone: BUREAUX, ip: '192.168.10.4', vlan: V10 }),
      noeud('srv', 'server', 'SRV-01', { zone: SERVEURS, ip: '192.168.10.10', vlan: V10, notes: 'Fichiers, annuaire et logiciel métier.' }),
      noeud('nas', 'backup', 'NAS-SAUVEGARDE', { zone: SERVEURS, ip: '192.168.10.11', vlan: V10, notes: 'Prévoir une copie hors site (règle 3-2-1).' }),
      noeud('pc', 'workstation', 'Postes', { zone: BUREAUX, vlan: V10 }),
      noeud('imp', 'printer', 'Copieur', { zone: BUREAUX, ip: '192.168.10.20', vlan: V10 }),
      noeud('tel', 'phone', 'Téléphones IP', { zone: BUREAUX, vlan: 'VLAN 20' }),
      noeud('inv', 'workstation', 'Invités', { zone: INVITES, vlan: 'VLAN 30' }),
    ],
    links: [
      lien('net', 'box', 'wan', { label: 'Fibre', speed: G1 }),
      lien('box', 'fw', 'wan', { speed: G1 }),
      lien('fw', 'sw', 'ethernet', { speed: G1, mode: 'trunk', vlans: '10,20,30' }),
      lien('sw', 'ap1', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '10,30' }),
      lien('sw', 'ap2', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '10,30' }),
      lien('sw', 'srv', 'ethernet', acces10),
      lien('sw', 'nas', 'ethernet', acces10),
      lien('srv', 'nas', 'replication', { label: 'Sauvegarde nocturne' }),
      lien('sw', 'pc', 'ethernet', acces10),
      lien('sw', 'imp', 'ethernet', acces10),
      lien('sw', 'tel', 'ethernet', { label: 'PoE', speed: G1, mode: 'access', vlans: '20' }),
      lien('ap1', 'inv', 'wireless', { label: 'Wi-Fi invités', mode: 'access', vlans: '30' }),
    ],
    vlans: [
      { id: '10', name: 'Bureautique', subnet: '192.168.10.0/24', gateway: '192.168.10.254' },
      { id: '20', name: 'Téléphonie', subnet: '192.168.20.0/24', gateway: '192.168.20.254' },
      { id: '30', name: 'Invités', subnet: '192.168.30.0/24', gateway: '192.168.30.254' },
    ],
    flows: [
      { id: 'flux-navigation', from: BUREAUX, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes', encryption: 'TLS' },
      { id: 'flux-invites', from: INVITES, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Internet seul pour les visiteurs', encryption: 'TLS' },
    ],
  }
}

/**
 * Niveau 2 — un site, un cœur, deux switchs d'accès, six VLAN.
 *
 * Les serveurs sont derrière une patte du pare-feu, sur leur propre switch : un poste ne les
 * atteint qu'en le traversant. C'est ce qui permet à la matrice de flux de dire quelque chose.
 */
export function pmeUnSite(): Diagram {
  const { noeud, lien } = atelier()
  const PERIMETRE = 'Périmètre'
  const COEUR = 'Cœur de réseau'
  const SERVEURS = 'Serveurs'
  const UTIL = 'Utilisateurs'
  const INVITES = 'Invités'
  const ADMIN = 'VLAN 99'
  const acces = (vlan: string) => ({ speed: G1, mode: 'access', vlans: vlan }) as const
  const versAcces = { speed: G10, mode: 'trunk', vlans: '20,30,40,50,99' } as const
  const versBorne = { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,50,99' } as const
  return {
    title: 'PME sur un site',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('isp', 'wan', 'Opérateur', { zone: WAN, notes: 'Fibre professionnelle 500 Mb/s.' }),
      noeud('fw', 'firewall', 'FW-01', { zone: PERIMETRE, ip: '10.10.99.254', vlan: ADMIN, notes: 'Passerelle de tous les VLAN : le filtrage entre réseaux se fait ici.' }),
      noeud('core', 'core-switch', 'SW-CORE-01', { zone: COEUR, ip: '10.10.99.1', vlan: ADMIN }),
      noeud('acc1', 'access-switch', 'SW-ACC-RDC', { zone: UTIL, ip: '10.10.99.11', vlan: ADMIN }),
      noeud('acc2', 'access-switch', 'SW-ACC-ETAGE', { zone: UTIL, ip: '10.10.99.12', vlan: ADMIN }),
      noeud('ap1', 'wifi', 'AP-RDC', { zone: UTIL, ip: '10.10.99.21', vlan: ADMIN }),
      noeud('ap2', 'wifi', 'AP-ETAGE', { zone: UTIL, ip: '10.10.99.22', vlan: ADMIN }),
      noeud('sws', 'access-switch', 'SW-SRV-01', { zone: SERVEURS, ip: '10.10.10.2', vlan: 'VLAN 10' }),
      noeud('srv1', 'server', 'SRV-AD', { zone: SERVEURS, ip: '10.10.10.11', vlan: 'VLAN 10', notes: 'Annuaire, DNS et DHCP.' }),
      noeud('srv2', 'server', 'SRV-FICHIERS', { zone: SERVEURS, ip: '10.10.10.12', vlan: 'VLAN 10' }),
      noeud('srv3', 'server', 'SRV-METIER', { zone: SERVEURS, ip: '10.10.10.13', vlan: 'VLAN 10' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { zone: SERVEURS, ip: '10.10.10.20', vlan: 'VLAN 10', notes: 'Prévoir une copie hors site (règle 3-2-1).' }),
      noeud('ipbx', 'ipbx', 'IPBX', { zone: SERVEURS, ip: '10.10.10.30', vlan: 'VLAN 10' }),
      noeud('pc1', 'workstation', 'Postes RDC', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('pc2', 'workstation', 'Postes étage', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('tel', 'phone', 'Téléphones IP', { zone: UTIL, vlan: 'VLAN 30' }),
      noeud('imp', 'printer', 'Copieurs', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('mob', 'workstation', 'Portables', { zone: UTIL, vlan: 'VLAN 40' }),
      noeud('inv', 'workstation', 'Invités', { zone: INVITES, vlan: 'VLAN 50' }),
    ],
    links: [
      lien('net', 'isp', 'wan', { speed: '500 Mb/s' }),
      lien('isp', 'fw', 'wan', { speed: '500 Mb/s', subnet: '198.51.100.0/30', ipA: '198.51.100.1', ipB: '198.51.100.2', routing: 'static' }),
      lien('fw', 'core', 'fiber', { speed: G10, mode: 'trunk', vlans: '20,30,40,50,99' }),
      lien('fw', 'sws', 'fiber', { label: 'Patte serveurs', speed: G10, mode: 'access', vlans: '10' }),
      lien('core', 'acc1', 'fiber', versAcces),
      lien('core', 'acc2', 'fiber', versAcces),
      lien('acc1', 'ap1', 'ethernet', versBorne),
      lien('acc2', 'ap2', 'ethernet', versBorne),
      lien('sws', 'srv1', 'ethernet', acces('10')),
      lien('sws', 'srv2', 'ethernet', acces('10')),
      lien('sws', 'srv3', 'ethernet', acces('10')),
      lien('sws', 'bkp', 'ethernet', acces('10')),
      lien('sws', 'ipbx', 'ethernet', acces('10')),
      lien('srv2', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),
      lien('acc1', 'pc1', 'ethernet', acces('20')),
      lien('acc1', 'tel', 'ethernet', { ...acces('30'), label: 'PoE' }),
      lien('acc2', 'pc2', 'ethernet', acces('20')),
      lien('acc2', 'imp', 'ethernet', acces('20')),
      lien('ap1', 'inv', 'wireless', { label: 'Wi-Fi invités', mode: 'access', vlans: '50' }),
      lien('ap2', 'mob', 'wireless', { label: 'Wi-Fi interne', mode: 'access', vlans: '40' }),
    ],
    vlans: [
      { id: '10', name: 'Serveurs', subnet: '10.10.10.0/24', gateway: '10.10.10.254' },
      { id: '20', name: 'Bureautique', subnet: '10.10.20.0/24', gateway: '10.10.20.254' },
      { id: '30', name: 'Téléphonie', subnet: '10.10.30.0/24', gateway: '10.10.30.254' },
      { id: '40', name: 'Wi-Fi interne', subnet: '10.10.40.0/24', gateway: '10.10.40.254' },
      { id: '50', name: 'Wi-Fi invités', subnet: '10.10.50.0/24', gateway: '10.10.50.254' },
      { id: '99', name: 'Administration', subnet: '10.10.99.0/24', gateway: '10.10.99.254' },
    ],
    flows: [
      { id: 'flux-bureautique', from: UTIL, to: SERVEURS, service: 'Fichiers, annuaire, métier', protocol: 'TCP 445, TCP 389, TCP 443', action: 'autorise', purpose: 'Travail quotidien des postes' },
      { id: 'flux-telephonie', from: UTIL, to: 'IPBX', service: 'Téléphonie', protocol: 'UDP 5060, UDP 10000-20000', action: 'autorise', purpose: 'Signalisation et voix des téléphones' },
      { id: 'flux-navigation', from: UTIL, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes', encryption: 'TLS' },
      { id: 'flux-invites', from: INVITES, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Internet seul pour les visiteurs', encryption: 'TLS' },
      { id: 'flux-invites-interne', from: INVITES, to: SERVEURS, service: 'Toute ressource interne', protocol: 'TCP, UDP', action: 'refuse', purpose: 'Les visiteurs n’atteignent aucune ressource interne' },
    ],
  }
}

/** Niveau 2 — deux sites, chacun son accès Internet, un tunnel entre les pare-feu. */
export function siegeEtAgence(): Diagram {
  const { noeud, lien } = atelier()
  const SIEGE = 'Siège'
  const AGENCE = 'Agence'
  const PERIMETRE_S = 'Périmètre siège'
  const SERVEURS = 'Serveurs siège'
  const LAN_S = 'LAN siège'
  const PERIMETRE_A = 'Périmètre agence'
  const LAN_A = 'LAN agence'
  const acces = (vlan: string) => ({ speed: G1, mode: 'access', vlans: vlan }) as const
  return {
    title: 'Siège et agence reliés par VPN',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('ispS', 'wan', 'Opérateur siège', { zone: WAN, site: SIEGE }),
      noeud('ispA', 'wan', 'Opérateur agence', { zone: WAN, site: AGENCE }),

      noeud('fwS', 'firewall', 'FW-SIEGE', { site: SIEGE, zone: PERIMETRE_S, ip: '10.10.99.254', vlan: 'VLAN 99' }),
      noeud('coreS', 'core-switch', 'SW-CORE-SIEGE', { site: SIEGE, zone: LAN_S, ip: '10.10.99.1', vlan: 'VLAN 99' }),
      noeud('accS', 'access-switch', 'SW-ACC-SIEGE', { site: SIEGE, zone: LAN_S, ip: '10.10.99.11', vlan: 'VLAN 99' }),
      noeud('apS', 'wifi', 'AP-SIEGE', { site: SIEGE, zone: LAN_S, ip: '10.10.99.21', vlan: 'VLAN 99' }),
      noeud('swsS', 'access-switch', 'SW-SRV-SIEGE', { site: SIEGE, zone: SERVEURS, ip: '10.10.10.2', vlan: 'VLAN 10' }),
      noeud('srvAd', 'server', 'SRV-AD', { site: SIEGE, zone: SERVEURS, ip: '10.10.10.11', vlan: 'VLAN 10', notes: 'Annuaire, DNS et DHCP des deux sites.' }),
      noeud('srvF', 'server', 'SRV-FICHIERS', { site: SIEGE, zone: SERVEURS, ip: '10.10.10.12', vlan: 'VLAN 10' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { site: SIEGE, zone: SERVEURS, ip: '10.10.10.20', vlan: 'VLAN 10' }),
      noeud('pcS', 'workstation', 'Postes siège', { site: SIEGE, zone: LAN_S, vlan: 'VLAN 20' }),
      noeud('impS', 'printer', 'Copieur siège', { site: SIEGE, zone: LAN_S, vlan: 'VLAN 20' }),

      noeud('fwA', 'firewall', 'FW-AGENCE', { site: AGENCE, zone: PERIMETRE_A, ip: '10.20.99.254', vlan: 'VLAN 199' }),
      noeud('swA', 'access-switch', 'SW-AGENCE', { site: AGENCE, zone: LAN_A, ip: '10.20.99.11', vlan: 'VLAN 199' }),
      noeud('apA', 'wifi', 'AP-AGENCE', { site: AGENCE, zone: LAN_A, ip: '10.20.99.21', vlan: 'VLAN 199' }),
      noeud('pcA', 'workstation', 'Postes agence', { site: AGENCE, zone: LAN_A, vlan: 'VLAN 120' }),
      noeud('impA', 'printer', 'Imprimante agence', { site: AGENCE, zone: LAN_A, vlan: 'VLAN 120' }),
    ],
    links: [
      lien('net', 'ispS', 'wan', { speed: G1 }),
      lien('net', 'ispA', 'wan', { speed: '300 Mb/s' }),
      lien('ispS', 'fwS', 'wan', { speed: G1, subnet: '198.51.100.0/30', ipA: '198.51.100.1', ipB: '198.51.100.2', routing: 'static' }),
      lien('ispA', 'fwA', 'wan', { speed: '300 Mb/s', subnet: '203.0.113.0/30', ipA: '203.0.113.1', ipB: '203.0.113.2', routing: 'static' }),
      lien('fwS', 'fwA', 'vpn', { label: 'VPN IPsec', speed: '300 Mb/s', subnet: '10.255.0.0/30', ipA: '10.255.0.1', ipB: '10.255.0.2', routing: 'static' }),

      lien('fwS', 'coreS', 'fiber', { speed: G10, mode: 'trunk', vlans: '20,40,99' }),
      lien('fwS', 'swsS', 'fiber', { label: 'Patte serveurs', speed: G10, mode: 'access', vlans: '10' }),
      lien('coreS', 'accS', 'fiber', { speed: G10, mode: 'trunk', vlans: '20,40,99' }),
      lien('accS', 'apS', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,99' }),
      lien('swsS', 'srvAd', 'ethernet', acces('10')),
      lien('swsS', 'srvF', 'ethernet', acces('10')),
      lien('swsS', 'bkp', 'ethernet', acces('10')),
      lien('srvF', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),
      lien('accS', 'pcS', 'ethernet', acces('20')),
      lien('accS', 'impS', 'ethernet', acces('20')),

      lien('fwA', 'swA', 'ethernet', { speed: G1, mode: 'trunk', vlans: '120,140,199' }),
      lien('swA', 'apA', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '140,199' }),
      lien('swA', 'pcA', 'ethernet', acces('120')),
      lien('swA', 'impA', 'ethernet', acces('120')),
    ],
    vlans: [
      { id: '10', name: 'Serveurs', subnet: '10.10.10.0/24', gateway: '10.10.10.254' },
      { id: '20', name: 'Bureautique siège', subnet: '10.10.20.0/24', gateway: '10.10.20.254' },
      { id: '40', name: 'Wi-Fi siège', subnet: '10.10.40.0/24', gateway: '10.10.40.254' },
      { id: '99', name: 'Administration siège', subnet: '10.10.99.0/24', gateway: '10.10.99.254' },
      { id: '120', name: 'Bureautique agence', subnet: '10.20.20.0/24', gateway: '10.20.20.254' },
      { id: '140', name: 'Wi-Fi agence', subnet: '10.20.40.0/24', gateway: '10.20.40.254' },
      { id: '199', name: 'Administration agence', subnet: '10.20.99.0/24', gateway: '10.20.99.254' },
    ],
    flows: [
      { id: 'flux-agence', from: LAN_A, to: SERVEURS, service: 'Fichiers, annuaire', protocol: 'TCP 445, TCP 389, UDP 53', action: 'autorise', purpose: 'L’agence travaille sur les serveurs du siège', encryption: 'IPsec' },
      { id: 'flux-siege', from: LAN_S, to: SERVEURS, service: 'Fichiers, annuaire', protocol: 'TCP 445, TCP 389, UDP 53', action: 'autorise', purpose: 'Travail quotidien des postes du siège' },
      { id: 'flux-navigation', from: LAN_A, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Sortie Internet locale de l’agence', encryption: 'TLS' },
    ],
  }
}
