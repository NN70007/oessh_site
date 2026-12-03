/* Tests de la page publique de dépôt des présentations (Code.gs). Lancer : node espace/dev/test-depot.js */
'use strict';
const assert = require('assert');
const { charger } = require('./gas-fake');

const srv = charger({ maintenant: Date.parse('2026-12-03T15:00:00Z') });
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; console.log('  ✓ ' + msg); }
const b64 = (s) => Buffer.from(s).toString('base64');

srv.run('installer');
srv.post({ action: 'auth.demanderCode', email: 'jb.niedercorn@oessh.lu' });
const tJB = srv.post({ action: 'auth.verifierCode', email: 'jb.niedercorn@oessh.lu', code: srv.lastCode('jb.niedercorn@oessh.lu') }).token;

console.log('Liens');
const liste = srv.post({ action: 'depot.liste', token: tJB });
ok(liste.ok && liste.personnes.length === 13 && liste.creneaux.length === 18, '13 intervenants, 18 interventions');
const lien = (p) => liste.personnes.find((x) => x.p === p).lien.split('?t=')[1];
ok(liste.personnes.every((x) => x.lien.indexOf('https://luxembourg.oessh.lu/espace/depot/?t=d.') === 0), 'liens personnels vers la page de dépôt');
ok(!srv.post({ action: 'depot.liste' }).ok, 'liste refusée sans session');

console.log('Lecture');
ok(!srv.post({ action: 'depot.lire', t: 'd.klein.0000' }).ok, 'lien falsifié refusé');
ok(!srv.post({ action: 'depot.lire', t: lien('klein').replace('klein', 'buyse') }).ok, 'jeton d’un autre intervenant refusé');
let r = srv.post({ action: 'depot.lire', t: lien('klein') });
ok(r.ok && r.nom === 'Jacques Klein' && r.creneaux.map((c) => c.n).join() === '01,03,04,09,14', 'Jacques voit ses 5 interventions');
r = srv.post({ action: 'depot.lire', t: lien('decillia') });
ok(r.creneaux[0].fichier === "06 - Samedi 14h45 - de Cillia - Statuts de l'Asbl et Fondation Sainte-Irmine", 'nom de fichier de Serge de Cillia');

console.log('Dépôt');
const tTom = lien('cranfield');
ok(!srv.post({ action: 'depot.deposer', t: tTom, n: '01', nom: 'a.pptx', contenu: b64('x') }).ok, 'dépôt sur l’intervention d’un autre refusé');
ok(!srv.post({ action: 'depot.deposer', t: tTom, n: '05', nom: 'a.exe', contenu: b64('x') }).ok, 'type de fichier refusé');
r = srv.post({ action: 'depot.deposer', t: tTom, n: '05', nom: 'Mon témoignage final.PPTX', contenu: b64('diapos') });
ok(r.ok && r.nom === '05 - Samedi 14h30 - Cranfield - Témoignage.pptx', 'fichier renommé automatiquement');
r = srv.post({ action: 'depot.deposer', t: tTom, n: '05', nom: 'video.mp4', contenu: b64('film') });
ok(r.ok && r.creneau.fichiers.length === 2, 'second fichier pour la même intervention');
r = srv.post({ action: 'depot.deposer', t: tTom, n: '05', nom: 'v2.pptx', contenu: b64('diapos2') });
ok(r.nom === '05 - Samedi 14h30 - Cranfield - Témoignage (2).pptx', 'même nom : numéroté, rien n’est écrasé');
const id = r.creneau.fichiers.find((f) => f.nom.indexOf('(2)') > 0).id;
ok(!srv.post({ action: 'depot.retirer', t: lien('jabre'), n: '05', id }).ok, 'un autre intervenant ne peut pas retirer le fichier');
r = srv.post({ action: 'depot.retirer', t: tTom, n: '05', id });
ok(r.ok && r.creneau.fichiers.length === 2, 'l’intervenant retire son fichier');
ok(srv.mails.some((m) => /Dépôt reçu : 05 - Samedi 14h30 - Cranfield/.test(m.subject)), 'avis de dépôt envoyé');
const l2 = srv.post({ action: 'depot.liste', token: tJB });
ok(l2.creneaux.find((c) => c.n === '05').fichiers.length === 2 && l2.creneaux.find((c) => c.n === '06').fichiers.length === 0, 'état des dépôts pour les organisateurs');

console.log('\n' + n + ' tests réussis.');
