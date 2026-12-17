import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { ErreurSnmp, SessionSnmp, cleLocalisee, texte } from '../../dist/snmp/client.js'
import { enPlages, lireEquipement, nomCourt } from '../../dist/snmp/equipement.js'
import { dansPerimetre, mener, portCourt, reseauValide } from '../../dist/snmp/releve.js'
import { ReglagesSnmp } from '../../dist/store/snmp.js'

/**
 * Relevé SNMP : le client, la lecture d'un équipement, le parcours et les réglages.
 *
 * Le client est confronté à un vrai agent (snmpd) quand il est installé sur le poste : un
 * protocole binaire ne se vérifie bien que contre une autre mise en œuvre que la sienne.
 * Le reste se rejoue sur des tables écrites ici, sans réseau.
 */

const SECRET = 'Motdepasse-2026!'
const PORT = 16162
const dossier = mkdtempSync(resolve(tmpdir(), 'netschema-snmp-'))
const agentPresent = spawnSync('snmpd', ['-v']).status !== null

describe('client SNMP, sans réseau', () => {
  it('localise les clés comme la RFC 3414 (vecteurs de l\'annexe A.3)', () => {
    const moteur = Buffer.from('000000000000000000000002', 'hex')
    assert.equal(cleLocalisee('md5', 'maplesyrup', moteur).toString('hex'), '526f5eed9fcce26f8964c2930787d82b')
    assert.equal(cleLocalisee('sha1', 'maplesyrup', moteur).toString('hex'), '6695febc9288e36282235fc7151f128497b38f3f')
  })

  it('refuse un chiffrement sans authentification', () => {
    assert.throws(() => new SessionSnmp({ hote: '127.0.0.1', acces: { version: '3', utilisateur: 'u', chiffrement: { secret: SECRET } } }), ErreurSnmp)
  })

  it('conclut au silence quand personne ne répond, sans attendre indéfiniment', async () => {
    const session = new SessionSnmp({ hote: '127.0.0.1', port: 9, acces: { version: '2c', communaute: 'x' }, delaiMs: 80, essais: 2 })
    await assert.rejects(session.lire(['1.3.6.1.2.1.1.5.0']), (e) => e instanceof ErreurSnmp && e.motif === 'muet')
    session.fermer()
  })
})

describe('client SNMP, face à un vrai agent', { skip: !agentPresent && 'snmpd absent de ce poste' }, () => {
  let agent
  before(async () => {
    const conf = resolve(dossier, 'snmpd.conf')
    writeFileSync(conf, [
      `agentaddress udp:127.0.0.1:${PORT}`, 'rocommunity SecretDuParc 127.0.0.1',
      `createUser releve SHA "${SECRET}" AES "${SECRET}"`, `createUser releve256 SHA-256 "${SECRET}" AES "${SECRET}"`,
      `createUser signe SHA "${SECRET}"`, 'createUser ouvert',
      'rouser releve priv', 'rouser releve256 priv', 'rouser signe auth', 'rouser ouvert noauth', 'sysName banc-snmp', '',
    ].join('\n'))
    agent = spawn('snmpd', ['-f', '-Lo', '-C', '-c', conf, `--persistentDir=${resolve(dossier, 'var')}`], { stdio: 'ignore' })
    const sonde = new SessionSnmp({ hote: '127.0.0.1', port: PORT, acces: { version: '2c', communaute: 'SecretDuParc' }, delaiMs: 150, essais: 40 })
    await sonde.lire(['1.3.6.1.2.1.1.5.0'])
    sonde.fermer()
  })
  after(() => agent?.kill())

  const cas = {
    'v2c': { version: '2c', communaute: 'SecretDuParc' },
    'v3 sans authentification': { version: '3', utilisateur: 'ouvert' },
    'v3 authentifié': { version: '3', utilisateur: 'signe', auth: { algo: 'sha1', secret: SECRET } },
    'v3 chiffré, SHA-1': { version: '3', utilisateur: 'releve', auth: { algo: 'sha1', secret: SECRET }, chiffrement: { secret: SECRET } },
    'v3 chiffré, SHA-256': { version: '3', utilisateur: 'releve256', auth: { algo: 'sha256', secret: SECRET }, chiffrement: { secret: SECRET } },
  }
  for (const [nom, acces] of Object.entries(cas)) {
    it(`lit une valeur et parcourt une table en ${nom}`, async () => {
      const session = new SessionSnmp({ hote: '127.0.0.1', port: PORT, acces, delaiMs: 800 })
      try {
        const [sysName, absent] = await session.lire(['1.3.6.1.2.1.1.5.0', '1.3.6.1.2.1.1.99.0'])
        assert.equal(texte(sysName), 'banc-snmp')
        assert.equal(absent.type, 'absent')
        const noms = await session.parcourir('1.3.6.1.2.1.2.2.1.2')
        assert.ok(noms.length >= 1 && noms.every((v) => v.oid.startsWith('1.3.6.1.2.1.2.2.1.2.')), 'le parcours ne sort pas de la colonne')
        assert.ok(noms.map(texte).includes('lo'))
      } finally {
        session.fermer()
      }
    })
  }

  it('dit « accès refusé » quand l\'agent refuse le secret ou l\'utilisateur', async () => {
    for (const acces of [
      { version: '3', utilisateur: 'releve', auth: { algo: 'sha1', secret: 'pas-le-bon-secret' }, chiffrement: { secret: SECRET } },
      { version: '3', utilisateur: 'personne', auth: { algo: 'sha1', secret: SECRET } },
    ]) {
      const session = new SessionSnmp({ hote: '127.0.0.1', port: PORT, acces, delaiMs: 500 })
      await assert.rejects(session.lire(['1.3.6.1.2.1.1.5.0']), (e) => e instanceof ErreurSnmp && e.motif === 'acces')
      session.fermer()
    }
  })

  it('lit l\'équipement entier : nom, interfaces et adresses', async () => {
    const session = new SessionSnmp({ hote: '127.0.0.1', port: PORT, acces: cas['v3 chiffré, SHA-256'], delaiMs: 800 })
    try {
      const e = await lireEquipement(session, '127.0.0.1')
      assert.equal(e.nom, 'banc-snmp')
      assert.ok(e.interfaces.some((i) => i.nom === 'lo' && i.type === 24))
      assert.ok(e.interfaces.every((i) => Number.isInteger(i.index) && typeof i.active === 'boolean'))
    } finally {
      session.fermer()
    }
  })
})

// ─── Un équipement écrit à la main ───────────────────────────────────────────

const octets = (...o) => ({ type: 'octets', valeur: Buffer.from(o) })
const mot = (t) => ({ type: 'octets', valeur: Buffer.from(t) })
const n = (v) => ({ type: 'entier', valeur: v })

/** Source factice : une table d'OID triée, parcourue comme le ferait un agent. */
function source(table) {
  const lignes = Object.entries(table).map(([oid, v]) => ({ oid, ...v }))
  return {
    lire: async (oids) => oids.map((oid) => lignes.find((l) => l.oid === oid) ?? { oid, type: 'absent', valeur: null }),
    parcourir: async (racine) => lignes.filter((l) => l.oid.startsWith(`${racine}.`)),
  }
}

const COMMUTATEUR = {
  '1.3.6.1.2.1.1.1.0': mot('Aruba 6300M JL658A'), '1.3.6.1.2.1.1.2.0': { type: 'oid', valeur: '1.3.6.1.4.1.47196.4.1.1.1.100' },
  '1.3.6.1.2.1.1.5.0': mot('SW-ACCES-1.parc.example'), '1.3.6.1.2.1.1.6.0': mot('Baie B2'),
  // quatre interfaces : deux ports, un agrégat, une interface VLAN
  ...Object.fromEntries([[1, '1/1/1', 6], [2, '1/1/2', 6], [100, 'lag1', 161], [200, 'vlan120', 136]].flatMap(([i, nom, type]) => [
    [`1.3.6.1.2.1.2.2.1.2.${i}`, mot(nom)], [`1.3.6.1.2.1.2.2.1.3.${i}`, n(type)], [`1.3.6.1.2.1.2.2.1.4.${i}`, n(9198)],
    [`1.3.6.1.2.1.2.2.1.7.${i}`, n(1)], [`1.3.6.1.2.1.2.2.1.8.${i}`, n(i === 2 ? 2 : 1)],
    [`1.3.6.1.2.1.31.1.1.1.1.${i}`, mot(nom)], [`1.3.6.1.2.1.31.1.1.1.15.${i}`, { type: 'jauge', valeur: 10000 }],
  ])),
  '1.3.6.1.2.1.31.1.1.1.18.1': mot('vers le cœur'),
  '1.3.6.1.2.1.31.1.2.1.3.100.1': n(1), '1.3.6.1.2.1.31.1.2.1.3.100.2': n(1), '1.3.6.1.2.1.31.1.2.1.3.0.100': n(1),
  '1.3.6.1.2.1.4.20.1.2.10.20.120.2': n(200), '1.3.6.1.2.1.4.20.1.3.10.20.120.2': { type: 'ip', valeur: '255.255.255.0' },
  '1.3.6.1.2.1.4.20.1.2.127.0.0.1': n(999), '1.3.6.1.2.1.4.20.1.3.127.0.0.1': { type: 'ip', valeur: '255.0.0.0' },
  // ports de pont 1 et 2 ; VLAN 110, 111, 112 marqués sur le port 1, VLAN 120 nu sur le port 2
  '1.3.6.1.2.1.17.1.4.1.2.1': n(1), '1.3.6.1.2.1.17.1.4.1.2.2': n(2),
  '1.3.6.1.2.1.17.7.1.4.5.1.1.1': { type: 'jauge', valeur: 1 }, '1.3.6.1.2.1.17.7.1.4.5.1.1.2': { type: 'jauge', valeur: 120 },
  '1.3.6.1.2.1.17.7.1.4.2.1.4.0.1': octets(0x80), '1.3.6.1.2.1.17.7.1.4.2.1.5.0.1': octets(0x80),
  ...Object.fromEntries([110, 111, 112].flatMap((v) => [[`1.3.6.1.2.1.17.7.1.4.2.1.4.0.${v}`, octets(0x80)], [`1.3.6.1.2.1.17.7.1.4.2.1.5.0.${v}`, octets(0x00)]])),
  '1.3.6.1.2.1.17.7.1.4.2.1.4.0.120': octets(0x40), '1.3.6.1.2.1.17.7.1.4.2.1.5.0.120': octets(0x40),
  '1.3.6.1.2.1.14.7.1.1.10.20.120.2.0': { type: 'ip', valeur: '10.20.120.2' },
  '1.3.6.1.2.1.68.1.4.1.2.200.1.10.20.120.1': n(1),
  // un voisin LLDP sur le port local 1
  '1.0.8802.1.1.2.1.3.7.1.3.1': mot('1/1/1'), '1.0.8802.1.1.2.1.3.7.1.4.1': mot('vers le cœur'),
  '1.0.8802.1.1.2.1.4.1.1.7.0.1.1': mot('Hu1/0/24'), '1.0.8802.1.1.2.1.4.1.1.8.0.1.1': mot('descente accès'),
  '1.0.8802.1.1.2.1.4.1.1.9.0.1.1': mot('Coeur-SG.parc.example'), '1.0.8802.1.1.2.1.4.1.1.10.0.1.1': mot('Cisco IOS-XE Catalyst 9500'),
  '1.0.8802.1.1.2.1.4.1.1.12.0.1.1': octets(0x28),
  '1.0.8802.1.1.2.1.4.2.1.3.0.1.1.1.4.10.20.0.2': n(2),
  '1.3.6.1.2.1.47.1.1.1.1.5.1': n(3), '1.3.6.1.2.1.47.1.1.1.1.11.1': mot('SG01AB23CD'), '1.3.6.1.2.1.47.1.1.1.1.12.1': mot('Aruba'),
  '1.3.6.1.2.1.47.1.1.1.1.13.1': mot('JL658A'),
}

describe('lecture d\'un équipement', () => {
  it('remplit la fiche : identité, interfaces, adresses, VLAN, agrégat, voisin', async () => {
    const e = await lireEquipement(source(COMMUTATEUR), '10.20.0.21')
    assert.deepEqual([e.nom, e.emplacement, e.modele, e.serie, e.constructeur], ['SW-ACCES-1.parc.example', 'Baie B2', 'JL658A', 'SG01AB23CD', 'Aruba'])
    const [p1, p2, lag, vlan] = e.interfaces
    assert.deepEqual([p1.nom, p1.description, p1.debitMbps, p1.mtu, p1.active], ['1/1/1', 'vers le cœur', 10000, 9198, true])
    assert.deepEqual([p1.mode, p1.vlans, p1.vlanNatif, p1.agregat], ['trunk', '110-112', '1', 'lag1'])
    assert.deepEqual([p2.mode, p2.vlans, p2.active, p2.agregat], ['access', '120', false, 'lag1'])
    assert.equal(lag.agregat, undefined)
    assert.deepEqual([vlan.adresses, vlan.routage], [['10.20.120.2/24'], 'ospf'])
    assert.deepEqual(e.adressesVirtuelles, ['10.20.120.1'])
    assert.deepEqual(e.voisins, [{
      portLocal: '1/1/1', nom: 'Coeur-SG.parc.example', portDistant: 'Hu1/0/24', description: 'Cisco IOS-XE Catalyst 9500',
      adresse: '10.20.0.2', capacites: 'bridge router', protocole: 'lldp',
    }])
  })

  it('travaille avec ce qu\'il a : un équipement qui ne connaît que la table des interfaces', async () => {
    const e = await lireEquipement(source({ '1.3.6.1.2.1.1.5.0': mot('OND-SG'), '1.3.6.1.2.1.2.2.1.2.1': mot('lan') }), '10.20.0.70')
    assert.deepEqual([e.nom, e.interfaces.length, e.voisins.length, e.modele], ['OND-SG', 1, 0, undefined])
  })

  it('range les numéros en plages et raccourcit les noms', () => {
    assert.equal(enPlages([120, 110, 111, 112, 130, 131]), '110-112, 120, 130-131')
    assert.equal(nomCourt('SG-NX-1.parc.example(FDO1234)'), 'SG-NX-1')
    assert.equal(nomCourt('10.20.0.2'), '10.20.0.2')
    assert.equal(portCourt('Ethernet1/49'), portCourt('Eth1/49'))
    assert.equal(portCourt('port-channel11'), portCourt('Po11'))
    assert.notEqual(portCourt('Eth1/4'), portCourt('Eth1/49'))
  })
})

// ─── Le parcours ─────────────────────────────────────────────────────────────

/** Un petit parc : un cœur, deux commutateurs en paire, trois serveurs à deux attaches, un pare-feu. */
function parc() {
  const e = (nom, adresse, voisins) => ({ adresse, nom, description: '', objet: '', interfaces: [{ index: 1, nom: 'mgmt0', active: true, ouverte: true, adresses: [`${adresse}/24`] }], voisins, adressesVirtuelles: [], pairsBgp: [], lacunes: [] })
  const v = (portLocal, nom, portDistant, adresse) => ({ portLocal, nom, portDistant, adresse, protocole: 'lldp' })
  const serveurs = [1, 2, 3].map((i) => [`NTX-0${i}`, `10.20.1.3${i}`])
  return {
    '10.20.0.2': e('Coeur', '10.20.0.2', [v('Hu1/0/49', 'NX-1.parc.example', 'Ethernet1/49', '10.20.0.11'), v('Hu1/0/50', 'NX-2', 'Ethernet1/49', '10.20.0.12'), v('Te1/0/1', 'FW', 'port1', '10.20.0.1'), v('Te1/0/9', 'Borne', 'eth0'), v('Te1/0/10', 'Ailleurs', 'eth0', '192.168.9.9')]),
    '10.20.0.11': e('NX-1', '10.20.0.11', [v('Eth1/49', 'Coeur', 'Hu1/0/49', '10.20.0.2'), v('Eth1/53', 'NX-2', 'Eth1/53', '10.20.0.12'), ...serveurs.map(([nom, ip], i) => v(`Eth1/${i + 1}`, nom, 'eth0', ip))]),
    '10.20.0.12': e('NX-2', '10.20.0.12', [v('Eth1/49', 'Coeur', 'Hu1/0/50', '10.20.0.2'), v('Eth1/53', 'NX-1', 'Eth1/53', '10.20.0.11'), ...serveurs.map(([nom, ip], i) => v(`Eth1/${i + 1}`, nom, 'eth1', ip))]),
    ...Object.fromEntries(serveurs.map(([nom, ip]) => [ip, e(nom, ip, [])])),
    '10.20.0.1': e('FW', '10.20.0.1', [v('port1', 'Coeur', 'Te1/0/1', '10.20.0.2')]),
  }
}

async function releve(seuil, options = {}) {
  const machines = parc()
  const ordre = []
  const comptes = []
  const sonde = {
    lire: async (adresse) => {
      ordre.push(adresse)
      if (!machines[adresse]) throw new ErreurSnmp('muet', 'silence')
      return { equipement: machines[adresse], acces: 'essai' }
    },
    compter: async (adresse) => {
      comptes.push(adresse)
      if (!machines[adresse]) throw new ErreurSnmp('muet', 'silence')
      return machines[adresse].voisins.length
    },
  }
  const r = await mener({ departs: ['10.20.0.2'], seuil, perimetre: ['10.20.0.0/16'], ...options }, sonde)
  return { ...r, ordre, comptes, ligne: (nom) => r.lignes.find((l) => l.nom === nom) }
}

describe('parcours de proche en proche', () => {
  it('au seuil 2 : interroge les équipements à deux liaisons ou plus, les plus reliés d\'abord', async () => {
    const r = await releve(2)
    assert.equal(r.ordre[0], '10.20.0.2', 'le départ passe en premier')
    assert.deepEqual(r.ordre.slice(1, 3).sort(), ['10.20.0.11', '10.20.0.12'], 'puis la paire de commutateurs')
    assert.deepEqual(r.ordre.slice(3).sort(), ['10.20.1.31', '10.20.1.32', '10.20.1.33'], 'les serveurs une fois vus des deux côtés')
    assert.deepEqual([r.ligne('FW').etat, r.ligne('FW').motif], ['non-interroge', 'seuil'], 'le pare-feu n\'a qu\'une liaison')
    assert.ok(r.comptes.includes('10.20.0.11') && r.comptes.includes('10.20.0.1'), 'sous le seuil, une question courte : combien de voisins ?')
    assert.ok(!r.comptes.some((a) => a.startsWith('10.20.1.')), 'un serveur vu des deux commutateurs atteint le seuil sans question')
    assert.equal(r.ligne('NX-1').trouvePar, 'Coeur')
    assert.deepEqual([r.ligne('NX-1').liaisons, r.ligne('NTX-01').liaisons, r.ligne('Coeur').liaisons], [5, 2, 5])
  })

  it('ne compte une liaison qu\'une fois, même décrite par ses deux bouts', async () => {
    const r = await releve(1)
    assert.equal(r.liaisons.length, 12)
    const coeurNx1 = r.liaisons.filter((l) => [l.de, l.vers].sort().join() === 'Coeur,NX-1')
    assert.equal(coeurNx1.length, 1, 'Ethernet1/49 et Eth1/49 désignent le même port')
    assert.equal(r.ligne('FW').etat, 'lu', 'au seuil 1, tout voisin est interrogé')
    assert.deepEqual(r.comptes, [], 'et personne n\'a besoin d\'être compté d\'abord')
  })

  it('n\'envoie rien hors du périmètre ni vers un voisin sans adresse', async () => {
    const r = await releve(1)
    assert.ok(!r.ordre.includes('192.168.9.9'), 'une adresse annoncée hors périmètre ne reçoit pas les identifiants')
    assert.deepEqual([r.ligne('Ailleurs').etat, r.ligne('Ailleurs').motif], ['non-interroge', 'perimetre'])
    assert.deepEqual([r.ligne('Borne').etat, r.ligne('Borne').motif], ['non-interroge', 'sans-adresse'])
  })

  it('s\'arrête au plafond d\'équipements et le dit', async () => {
    const r = await releve(1, { maxEquipements: 2 })
    assert.equal(r.ordre.length, 2)
    assert.ok(r.lignes.some((l) => l.motif === 'limite'))
  })

  it('rapporte un départ muet sans rien inventer', async () => {
    const muette = async () => { throw new ErreurSnmp('muet', 'silence') }
    const r = await mener({ departs: ['10.20.9.9'], seuil: 1, perimetre: ['10.20.0.0/16'] }, { lire: muette, compter: muette })
    assert.deepEqual(r.lignes.map((l) => [l.adresse, l.etat]), [['10.20.9.9', 'muet']])
    assert.equal(r.liaisons.length, 0)
  })

  it('reconnaît le périmètre', () => {
    assert.equal(reseauValide('10.20.3.7/16'), '10.20.0.0/16')
    assert.equal(reseauValide('10.20.3.7'), '10.20.3.7/32')
    for (const faux of ['10.20.0.0/33', '300.1.1.1/8', 'exemple.fr', '::1']) assert.equal(reseauValide(faux), null)
    assert.ok(dansPerimetre('10.20.255.1', ['10.20.0.0/16']))
    for (const dehors of ['10.21.0.1', '224.0.0.5', '255.255.255.255', '0.0.0.0', 'fe80::1']) assert.ok(!dansPerimetre(dehors, ['0.0.0.0/0', '10.20.0.0/16'].slice(1)))
    assert.ok(!dansPerimetre('239.1.1.1', ['224.0.0.0/4']), 'jamais de multidiffusion')
  })
})

// ─── Les réglages ────────────────────────────────────────────────────────────

describe('réglages du relevé', () => {
  it('ne rend jamais un secret, et garde celui qu\'on ne renvoie pas', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'netschema-reglages-'))
    const reglages = new ReglagesSnmp(dir)
    assert.deepEqual(reglages.remplacer({
      perimetre: ['10.20.3.4/16'],
      acces: [{ nom: 'Parc v3', version: '3', utilisateur: 'releve', authAlgo: 'sha256', authSecret: SECRET, chiffrementSecret: SECRET }, { nom: 'Ancien', version: '2c', communaute: 'SecretDuParc' }],
    }), { ok: true })
    const visibles = reglages.visibles()
    assert.ok(!JSON.stringify(visibles).includes(SECRET) && !JSON.stringify(visibles).includes('SecretDuParc'))
    assert.deepEqual(visibles.map((a) => a.niveau), ['authentifié et chiffré', 'communauté'])
    assert.deepEqual(reglages.perimetre(), ['10.20.0.0/16'])

    // Renommer et inverser l'ordre sans renvoyer les secrets.
    assert.deepEqual(reglages.remplacer({ perimetre: ['10.20.0.0/16'], acces: [{ id: visibles[1].id, nom: 'v2c', version: '2c' }, { id: visibles[0].id, nom: 'v3', version: '3', utilisateur: 'releve' }] }), { ok: true })
    const relus = new ReglagesSnmp(dir).pourReleve()
    assert.deepEqual(relus.map((a) => a.nom), ['v2c', 'v3'])
    assert.equal(relus[0].acces.communaute, 'SecretDuParc')
    assert.deepEqual(relus[1].acces.chiffrement, { secret: SECRET })
    assert.ok(readFileSync(resolve(dir, 'snmp.json'), 'utf8').includes(SECRET), 'le secret vit dans le dossier de données, et là seulement')
    rmSync(dir, { recursive: true, force: true })
  })

  it('refuse ce qui est incomplet ou démesuré', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'netschema-reglages-'))
    const reglages = new ReglagesSnmp(dir)
    const refuse = (saisie) => assert.equal(reglages.remplacer(saisie).ok, false)
    refuse({ perimetre: ['0.0.0.0/0'], acces: [] })
    refuse({ perimetre: ['pas un réseau'], acces: [] })
    refuse({ perimetre: [], acces: [{ nom: 'x', version: '2c' }] })
    refuse({ perimetre: [], acces: [{ nom: 'x', version: '3', utilisateur: 'u', authSecret: 'court' }] })
    refuse({ perimetre: [], acces: [{ nom: '', version: '2c', communaute: 'c' }] })
    refuse({ perimetre: [], acces: [{ nom: 'x', version: '1', communaute: 'c' }] })
    assert.deepEqual(reglages.visibles(), [])
    rmSync(dir, { recursive: true, force: true })
  })
})

after(() => rmSync(dossier, { recursive: true, force: true }))
