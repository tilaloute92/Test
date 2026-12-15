import type { Diagram } from '../types'
import { atelier } from './modelesOutils'

/*
  Modèles du niveau 3 : tout ce qui porte le réseau est doublé. Pare-feu en grappe
  actif/passif, switchs en paire MLAG, équipements raccordés aux deux châssis par un agrégat.

  Les mécanismes déclarés sont ceux qui ne dépendent d'aucun constructeur (grappe de pare-feu
  actif/passif, MLAG, grappe de répartiteurs) : le modèle ne présume pas du matériel.
*/

const WAN = 'WAN'
const G1 = '1 Gb/s'
const G10 = '10 Gb/s'

/** Niveau 3 — une application publiée : DMZ, zone applicative et zone d'administration. */
export function publicationWeb(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const PERIMETRE = 'Périmètre'
  const DMZ = 'DMZ'
  const APPLI = 'Applications'
  const ADMIN = 'Administration'
  const fw = { zone: PERIMETRE, cluster: 'FW-HA', haTech: 'fw-ap', vip: '10.30.190.254', vlan: 'VLAN 190' } as const
  // Répartiteurs « en bras » : raccordés aux switchs de la DMZ, donc rangés sous eux.
  const lb = { zone: DMZ, cluster: 'LB-HA', haTech: 'adc-ha', vip: '10.30.110.10', vlan: 'VLAN 110', rank: 5 } as const
  const swDmz = { zone: DMZ, cluster: 'DMZ-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 110' } as const
  const core = { zone: APPLI, cluster: 'CORE-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 120' } as const
  const bdd = { zone: APPLI, cluster: 'BDD-HA', haTech: 'pacemaker', vip: '10.30.130.10', vlan: 'VLAN 130' } as const
  const dmz = { speed: G10, mode: 'access', vlans: '110' } as const
  const interne = { speed: G10, mode: 'trunk', vlans: '120,130' } as const
  const admin = { speed: G1, mode: 'access', vlans: '190' } as const
  return {
    title: 'Publication web en DMZ',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('isp1', 'wan', 'Opérateur A', { zone: WAN }),
      noeud('isp2', 'wan', 'Opérateur B', { zone: WAN }),

      noeud('fw1', 'firewall', 'FW-01', { ...fw, role: 'active', ip: '10.30.190.251' }),
      noeud('fw2', 'firewall', 'FW-02', { ...fw, role: 'passive', ip: '10.30.190.252' }),

      noeud('lb1', 'loadbalancer', 'LB-01', { ...lb, role: 'active', ip: '10.30.110.11', notes: 'Répartition de charge et terminaison TLS.' }),
      noeud('lb2', 'loadbalancer', 'LB-02', { ...lb, role: 'passive', ip: '10.30.110.12' }),
      noeud('dmz1', 'switch', 'SW-DMZ-01', { ...swDmz, ip: '10.30.110.2' }),
      noeud('dmz2', 'switch', 'SW-DMZ-02', { ...swDmz, ip: '10.30.110.3' }),
      noeud('web1', 'server', 'SRV-WEB-01', { zone: DMZ, ip: '10.30.110.21', vlan: 'VLAN 110' }),
      noeud('web2', 'server', 'SRV-WEB-02', { zone: DMZ, ip: '10.30.110.22', vlan: 'VLAN 110' }),
      noeud('web3', 'server', 'SRV-WEB-03', { zone: DMZ, ip: '10.30.110.23', vlan: 'VLAN 110' }),

      noeud('core1', 'core-switch', 'SW-CORE-01', { ...core, ip: '10.30.120.2' }),
      noeud('core2', 'core-switch', 'SW-CORE-02', { ...core, ip: '10.30.120.3' }),
      noeud('app1', 'server', 'SRV-APP-01', { zone: APPLI, ip: '10.30.120.21', vlan: 'VLAN 120' }),
      noeud('app2', 'server', 'SRV-APP-02', { zone: APPLI, ip: '10.30.120.22', vlan: 'VLAN 120' }),
      noeud('db1', 'server', 'SRV-BDD-01', { ...bdd, role: 'active', ip: '10.30.130.21' }),
      noeud('db2', 'server', 'SRV-BDD-02', { ...bdd, role: 'passive', ip: '10.30.130.22' }),

      noeud('adm', 'access-switch', 'SW-ADM-01', { zone: ADMIN, ip: '10.30.190.2', vlan: 'VLAN 190' }),
      noeud('bastion', 'bastion', 'BASTION', { zone: ADMIN, ip: '10.30.190.10', vlan: 'VLAN 190', notes: 'Seul point d’entrée de l’administration.' }),
      noeud('siem', 'siem', 'JOURNAUX', { zone: ADMIN, ip: '10.30.190.20', vlan: 'VLAN 190' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { zone: ADMIN, ip: '10.30.190.30', vlan: 'VLAN 190' }),
      noeud('wit', 'witness', 'Témoin BDD', { zone: ADMIN, cluster: 'BDD-HA', role: 'witness', ip: '10.30.190.40', vlan: 'VLAN 190', notes: 'Départage les deux bases si elles ne se voient plus.' }),
    ],
    links: [
      lien('net', 'isp1', 'wan', { speed: G1 }),
      lien('net', 'isp2', 'wan', { speed: G1 }),
      lien('isp1', 'fw1', 'wan', { speed: G1, subnet: '198.51.100.0/29', ipA: '198.51.100.1', ipB: '198.51.100.3', routing: 'static' }),
      lien('isp2', 'fw2', 'wan', { speed: G1, subnet: '203.0.113.0/29', ipA: '203.0.113.1', ipB: '203.0.113.4', routing: 'static' }),
      lien('isp1', 'fw2', 'wan', { speed: G1, redundant: true }),
      lien('isp2', 'fw1', 'wan', { speed: G1, redundant: true }),
      lien('fw1', 'fw2', 'heartbeat', { label: 'Synchro HA' }),

      // Patte DMZ : chaque pare-feu est raccordé aux deux switchs de la DMZ.
      ...agregat(['dmz1', 'dmz2'], 'fw1', 'fiber', 'Po1', dmz),
      ...agregat(['dmz1', 'dmz2'], 'fw2', 'fiber', 'Po2', dmz),
      lien('dmz1', 'dmz2', 'stack', { label: 'MLAG', speed: G10, mode: 'trunk', vlans: '110', lag: 'Po100', lacp: 'active' }),
      lien('dmz1', 'dmz2', 'stack', { speed: G10, mode: 'trunk', vlans: '110', lag: 'Po100', lacp: 'active' }),
      ...agregat(['dmz1', 'dmz2'], 'lb1', 'fiber', 'Po11', dmz),
      ...agregat(['dmz1', 'dmz2'], 'lb2', 'fiber', 'Po12', dmz),
      lien('lb1', 'lb2', 'heartbeat', { label: 'Synchro des sessions' }),
      lien('dmz1', 'web1', 'ethernet', { speed: G1, mode: 'access', vlans: '110' }),
      lien('dmz2', 'web2', 'ethernet', { speed: G1, mode: 'access', vlans: '110' }),
      lien('dmz1', 'web3', 'ethernet', { speed: G1, mode: 'access', vlans: '110' }),

      // Patte interne : applications et données, sur deux VLAN.
      ...agregat(['core1', 'core2'], 'fw1', 'fiber', 'Po3', interne),
      ...agregat(['core1', 'core2'], 'fw2', 'fiber', 'Po4', interne),
      lien('core1', 'core2', 'stack', { label: 'MLAG', speed: G10, mode: 'trunk', vlans: '120,130', lag: 'Po200', lacp: 'active' }),
      lien('core1', 'core2', 'stack', { speed: G10, mode: 'trunk', vlans: '120,130', lag: 'Po200', lacp: 'active' }),
      ...agregat(['core1', 'core2'], 'app1', 'trunk', 'Po21', { speed: G10, mode: 'access', vlans: '120' }),
      ...agregat(['core1', 'core2'], 'app2', 'trunk', 'Po22', { speed: G10, mode: 'access', vlans: '120' }),
      ...agregat(['core1', 'core2'], 'db1', 'trunk', 'Po31', { speed: G10, mode: 'access', vlans: '130' }),
      ...agregat(['core1', 'core2'], 'db2', 'trunk', 'Po32', { speed: G10, mode: 'access', vlans: '130' }),
      lien('db1', 'db2', 'heartbeat', { label: 'Réplication synchrone' }),

      // Patte d'administration : un seul switch, mais relié aux deux pare-feu.
      lien('fw1', 'adm', 'ethernet', admin),
      lien('fw2', 'adm', 'ethernet', { ...admin, redundant: true }),
      lien('adm', 'bastion', 'ethernet', admin),
      lien('adm', 'siem', 'ethernet', admin),
      lien('adm', 'bkp', 'ethernet', admin),
      lien('adm', 'wit', 'ethernet', admin),
      // Ports de gestion des switchs : l'administration ne dépend pas du réseau qu'elle dépanne.
      lien('adm', 'dmz1', 'oob'),
      lien('adm', 'dmz2', 'oob'),
      lien('adm', 'core1', 'oob'),
      lien('adm', 'core2', 'oob'),
      lien('db1', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),
    ],
    vlans: [
      { id: '110', name: 'DMZ web', subnet: '10.30.110.0/24', gateway: '10.30.110.254' },
      { id: '120', name: 'Applications', subnet: '10.30.120.0/24', gateway: '10.30.120.254' },
      { id: '130', name: 'Données', subnet: '10.30.130.0/24', gateway: '10.30.130.254' },
      { id: '190', name: 'Administration', subnet: '10.30.190.0/24', gateway: '10.30.190.254' },
    ],
    flows: [
      { id: 'flux-publication', from: WAN, to: DMZ, service: 'HTTPS', protocol: 'TCP 443', action: 'autorise', purpose: 'Publication du site', encryption: 'TLS 1.3' },
      { id: 'flux-web-appli', from: DMZ, to: APPLI, service: 'API applicative', protocol: 'TCP 8443', action: 'autorise', purpose: 'Appels des serveurs web vers les applications', encryption: 'TLS 1.2+' },
      { id: 'flux-web-bdd', from: DMZ, to: 'SRV-BDD-01', service: 'Base de données', protocol: 'TCP 5432', action: 'refuse', purpose: 'Aucun accès direct de la DMZ aux données' },
      { id: 'flux-admin-dmz', from: 'BASTION', to: DMZ, service: 'SSH', protocol: 'TCP 22', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
      { id: 'flux-admin-appli', from: 'BASTION', to: APPLI, service: 'SSH', protocol: 'TCP 22', action: 'autorise', purpose: 'Administration par le bastion uniquement' },
    ],
  }
}

/** Niveau 3 — le siège d'une entreprise : deux opérateurs, pare-feu et cœur en paire, accès doublement attaché. */
export function siegeRedonde(): Diagram {
  const { noeud, lien, agregat } = atelier()
  const PERIMETRE = 'Périmètre'
  const COEUR = 'Cœur de réseau'
  const SERVEURS = 'Serveurs'
  const UTIL = 'Utilisateurs'
  const INVITES = 'Invités'
  const fw = { zone: PERIMETRE, cluster: 'FW-HA', haTech: 'fw-ap', vip: '10.10.99.254', vlan: 'VLAN 99' } as const
  const core = { zone: COEUR, cluster: 'CORE-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 99' } as const
  const sws = { zone: SERVEURS, cluster: 'SRV-MLAG', haTech: 'mlag', role: 'active-active', vlan: 'VLAN 10' } as const
  const acc = { zone: UTIL, vlan: 'VLAN 99' } as const
  const srv = { zone: SERVEURS, vlan: 'VLAN 10' } as const
  const VLANS_UTIL = '20,30,40,50,99'
  const versCoeur = { speed: G10, mode: 'trunk', vlans: VLANS_UTIL } as const
  const versServeurs = { speed: G10, mode: 'access', vlans: '10' } as const
  const acces = (vlan: string) => ({ speed: G1, mode: 'access', vlans: vlan }) as const
  return {
    title: 'Siège redondé',
    nodes: [
      noeud('net', 'internet', 'Internet', { zone: WAN }),
      noeud('isp1', 'wan', 'Opérateur A', { zone: WAN, notes: 'Fibre, chemin nord.' }),
      noeud('isp2', 'wan', 'Opérateur B', { zone: WAN, notes: 'Fibre, chemin sud : une autre chambre, un autre fourreau.' }),

      noeud('fw1', 'firewall', 'FW-01', { ...fw, role: 'active', ip: '10.10.99.251' }),
      noeud('fw2', 'firewall', 'FW-02', { ...fw, role: 'passive', ip: '10.10.99.252' }),

      noeud('core1', 'core-switch', 'SW-CORE-01', { ...core, ip: '10.10.99.1' }),
      noeud('core2', 'core-switch', 'SW-CORE-02', { ...core, ip: '10.10.99.2' }),
      noeud('acc1', 'access-switch', 'SW-ACC-01', { ...acc, ip: '10.10.99.11' }),
      noeud('acc2', 'access-switch', 'SW-ACC-02', { ...acc, ip: '10.10.99.12' }),
      noeud('acc3', 'access-switch', 'SW-ACC-03', { ...acc, ip: '10.10.99.13' }),
      noeud('acc4', 'access-switch', 'SW-ACC-04', { ...acc, ip: '10.10.99.14' }),
      noeud('ap1', 'wifi', 'AP-ETAGE-1', { ...acc, ip: '10.10.99.21' }),
      noeud('ap2', 'wifi', 'AP-ETAGE-2', { ...acc, ip: '10.10.99.22' }),

      noeud('sws1', 'switch', 'SW-SRV-01', { ...sws, ip: '10.10.10.2' }),
      noeud('sws2', 'switch', 'SW-SRV-02', { ...sws, ip: '10.10.10.3' }),
      noeud('ad1', 'server', 'SRV-AD-01', { ...srv, ip: '10.10.10.11', notes: 'Annuaire, DNS et DHCP — premier contrôleur.' }),
      noeud('ad2', 'server', 'SRV-AD-02', { ...srv, ip: '10.10.10.12', notes: 'Second contrôleur : chacun sur un switch différent.' }),
      noeud('fic', 'server', 'SRV-FICHIERS', { ...srv, ip: '10.10.10.13' }),
      noeud('met', 'server', 'SRV-METIER', { ...srv, ip: '10.10.10.14' }),
      noeud('bkp', 'backup', 'SRV-SAUVEGARDE', { ...srv, ip: '10.10.10.20', notes: 'Prévoir une copie hors site (règle 3-2-1).' }),

      noeud('pc1', 'workstation', 'Postes étage 1', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('pc2', 'workstation', 'Postes étage 2', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('tel', 'phone', 'Téléphones IP', { zone: UTIL, vlan: 'VLAN 30' }),
      noeud('imp', 'printer', 'Copieurs', { zone: UTIL, vlan: 'VLAN 20' }),
      noeud('mob', 'workstation', 'Portables', { zone: UTIL, vlan: 'VLAN 40' }),
      noeud('inv', 'workstation', 'Invités', { zone: INVITES, vlan: 'VLAN 50' }),
    ],
    links: [
      lien('net', 'isp1', 'wan', { speed: G1 }),
      lien('net', 'isp2', 'wan', { speed: G1 }),
      lien('isp1', 'fw1', 'wan', { speed: G1, subnet: '198.51.100.0/29', ipA: '198.51.100.1', ipB: '198.51.100.3', routing: 'static' }),
      lien('isp2', 'fw2', 'wan', { speed: G1, subnet: '203.0.113.0/29', ipA: '203.0.113.1', ipB: '203.0.113.4', routing: 'static' }),
      lien('isp1', 'fw2', 'wan', { speed: G1, redundant: true }),
      lien('isp2', 'fw1', 'wan', { speed: G1, redundant: true }),
      lien('fw1', 'fw2', 'heartbeat', { label: 'Synchro HA' }),

      // Patte utilisateurs : chaque pare-feu est raccordé aux deux cœurs.
      ...agregat(['core1', 'core2'], 'fw1', 'fiber', 'Po1', versCoeur),
      ...agregat(['core1', 'core2'], 'fw2', 'fiber', 'Po2', versCoeur),
      lien('core1', 'core2', 'stack', { label: 'MLAG', speed: G10, mode: 'trunk', vlans: VLANS_UTIL, lag: 'Po100', lacp: 'active' }),
      lien('core1', 'core2', 'stack', { speed: G10, mode: 'trunk', vlans: VLANS_UTIL, lag: 'Po100', lacp: 'active' }),
      ...agregat(['core1', 'core2'], 'acc1', 'fiber', 'Po11', versCoeur),
      ...agregat(['core1', 'core2'], 'acc2', 'fiber', 'Po12', versCoeur),
      ...agregat(['core1', 'core2'], 'acc3', 'fiber', 'Po13', versCoeur),
      ...agregat(['core1', 'core2'], 'acc4', 'fiber', 'Po14', versCoeur),
      lien('acc1', 'ap1', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,50,99' }),
      lien('acc3', 'ap2', 'ethernet', { label: 'PoE', speed: G1, mode: 'trunk', vlans: '40,50,99' }),

      // Patte serveurs : même principe, sur une paire de switchs dédiée.
      ...agregat(['sws1', 'sws2'], 'fw1', 'fiber', 'Po3', versServeurs),
      ...agregat(['sws1', 'sws2'], 'fw2', 'fiber', 'Po4', versServeurs),
      lien('sws1', 'sws2', 'stack', { label: 'MLAG', speed: G10, mode: 'trunk', vlans: '10', lag: 'Po200', lacp: 'active' }),
      lien('sws1', 'sws2', 'stack', { speed: G10, mode: 'trunk', vlans: '10', lag: 'Po200', lacp: 'active' }),
      lien('sws1', 'ad1', 'ethernet', acces('10')),
      lien('sws2', 'ad2', 'ethernet', acces('10')),
      ...agregat(['sws1', 'sws2'], 'fic', 'trunk', 'Po21', versServeurs),
      ...agregat(['sws1', 'sws2'], 'met', 'trunk', 'Po22', versServeurs),
      lien('sws2', 'bkp', 'ethernet', acces('10')),
      lien('fic', 'bkp', 'replication', { label: 'Sauvegarde nocturne' }),

      lien('acc1', 'pc1', 'ethernet', acces('20')),
      lien('acc2', 'tel', 'ethernet', { ...acces('30'), label: 'PoE' }),
      lien('acc3', 'pc2', 'ethernet', acces('20')),
      lien('acc4', 'imp', 'ethernet', acces('20')),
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
      { id: 'flux-navigation', from: UTIL, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Accès Internet des postes', encryption: 'TLS' },
      { id: 'flux-invites', from: INVITES, to: WAN, service: 'Navigation', protocol: 'TCP 443, UDP 53', action: 'autorise', purpose: 'Internet seul pour les visiteurs', encryption: 'TLS' },
      { id: 'flux-invites-interne', from: INVITES, to: SERVEURS, service: 'Toute ressource interne', protocol: 'TCP, UDP', action: 'refuse', purpose: 'Les visiteurs n’atteignent aucune ressource interne' },
    ],
  }
}
