/* Tests de la page publique de dépôt des présentations (Code.gs). Lancer : node espace/dev/test-depot.js */
'use strict';
const assert = require('assert');
const { charger } = require('./gas-fake');

const ENTETE = ['18/10/2026JBN', '', 'Conseil Lt', 'Conseil ASBL', 'NOM', 'PRENOM usuel', 'CIVILITE', 'FONCTION', 'TITRE', 'NOBLESSE DR', 'ADRESSE', 'CP', 'LIEU', 'PAYS', 'COURRIEL', 'COURRIEL \nOFFICIEL', 'TELEPHONE', 'GSM'];
const L = (nom, prenom, civ, mail) => ['Lt', '', '', '', nom, prenom, civ, '', 'Chevalier', '', '', '', '', '', mail, '', '', ''];
const MEMBRES = [ENTETE, L('KLEIN', 'Jacques', 'Monsieur', 'jk@pt.lu'), L('CRANFIELD', 'Tom', 'Monsieur', 'tom@c.lu'), L('JABRE', 'Fatine', 'Madame', 'fj@x.lu')];
const srv = charger({ membres: MEMBRES, maintenant: Date.parse('2026-12-03T15:00:00Z') });
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; console.log('  ✓ ' + msg); }
const b64 = (s) => Buffer.from(s).toString('base64');

srv.run('installer');
srv.post({ action: 'auth.demanderCode', email: 'jb.niedercorn@oessh.lu' });
const acc = srv.sheets.Acces.data;
acc[0].push('Roles', 'Emails');
acc[1][acc[0].indexOf('Roles')] = 'secretaire';
acc[1][acc[0].indexOf('Emails')] = 'secretariat@oessh.lu';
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
const fid = l2.creneaux.find((c) => c.n === '05').fichiers[0].id;
let dl = srv.post({ action: 'depot.telecharger', token: tJB, id: fid });
ok(dl.ok && Buffer.from(dl.contenu, 'base64').toString().length > 0 && /^05 - /.test(dl.nom), 'téléchargement d’un fichier déposé');
ok(!srv.post({ action: 'depot.telecharger', id: fid }).ok, 'téléchargement refusé sans session');
ok(l2.creneaux.find((c) => c.n === '05').fichiers.length === 2 && l2.creneaux.find((c) => c.n === '06').fichiers.length === 0, 'état des dépôts pour les organisateurs');


console.log('Relances');
const ch = srv.post({ action: 'mail.charger', token: tJB });
const tous = ch.groupes.find((g) => g.id === 'lt').ids;
ok(srv.post({ action: 'depot.marquer', token: tJB, n: '01', sansSupport: true }).sansSupport.join() === '01', 'intervention 01 marquée « pas de support »');
const base = { token: tJB, casquette: 'secretaire', objet: '(Suite) Vos documents pour le week-end de formation : votre lien personnel de dépôt', corps: '{appel}\n\nVotre lien.\n\n{politesse}', ids: tous };
srv.post(Object.assign({}, base, { action: 'mail.essai', apercu: tous[0] }));
ok(srv.post(Object.assign({}, base, { action: 'mail.envoyer' })).ok, 'courriel (Suite) envoyé');
const jour = (d) => srv.run('(function(){ aujourdhui_ = function(){ return "' + d + '"; }; })');
srv.gmails.length = 0; jour('2026-12-10'); srv.run('rappelsInscriptions');
ok(!srv.gmails.some((g) => /^Re: \(Suite\)/.test(g.subject)), 'aucune relance avant le 15 décembre');
jour('2026-12-15'); srv.run('rappelsInscriptions');
const rel = srv.gmails.filter((g) => /^Re: \(Suite\) Vos documents/.test(g.subject));
const pour = (a) => rel.find((g) => g.to === a);
ok(!pour('tom@c.lu'), 'Tom a déposé : pas de relance');
if (process.env.VOIR) console.log(pour('jk@pt.lu').subject + '\n' + pour('jk@pt.lu').body);
ok(pour('jk@pt.lu') && /03 |11h15/.test(pour('jk@pt.lu').body) && !/10h00/.test(pour('jk@pt.lu').body) && pour('jk@pt.lu').body.indexOf('/espace/depot/?t=d.klein.') > -1, 'Jacques relancé pour ses interventions manquantes, sans celle marquée « pas de support », avec son lien');
ok(pour('fj@x.lu') && /^Chère Consœur,/.test(pour('fj@x.lu').body), 'Fatine relancée avec sa formule d’appel');
ok(pour('dominique.neckebroeck@wanadoo.fr') && pour('directrice.cfd@cathol.lu'), 'personnes hors fichier relancées à leur adresse');
ok(srv.gmails.some((g) => /^Dépôt des présentations : \d+ relances envoyées/.test(g.subject) && g.to === 'jb.niedercorn@oessh.lu'), 'récapitulatif envoyé à l’auteur');
srv.gmails.length = 0; srv.run('rappelsInscriptions');
ok(!srv.gmails.length, 'pas de seconde relance le même jour');
jour('2027-01-02'); srv.run('rappelsInscriptions');
ok(srv.gmails.some((g) => /C’est aujourd’hui la date limite/.test(g.body)), 'dernière relance le 2 janvier');
srv.gmails.length = 0; jour('2027-01-05'); srv.run('rappelsInscriptions');
ok(!srv.gmails.length, 'plus rien après la date limite');

console.log('\n' + n + ' tests réussis.');
