/**
 * Espace membres OESSH Luxembourg — serveur (Google Apps Script)
 * ---------------------------------------------------------------
 * Ce script est rattaché à une feuille Google Sheets PRIVÉE (compte jb.niedercorn@oessh.lu, Google Workspace de la Lieutenance).
 * Il est le seul point d'accès aux données : chaque demande doit porter une session valide,
 * obtenue soit par connexion Google (jeton vérifié auprès de Google), soit par code envoyé par e-mail.
 *
 * Ce fichier ne contient AUCUNE donnée : il peut être publié sans risque.
 * Les données vivent uniquement dans la feuille (onglets Acces, Taches, Intervenants, Activite, Jalons, Journal,
 * et pour le week-end de retraite : RetTaches, RetIntervenants, RetActivite, RetJalons, RetProgramme, RetOrganisation, RetCarnet, RetDocuments).
 *
 * Installation : voir espace/INSTALLATION.md
 */

/* ======================= Réglages ======================= */
var CONFIG = {
  GOOGLE_CLIENT_ID: '52829295071-cer9p7voptd0lgdrmgk5a35furmtn256.apps.googleusercontent.com',
  ADMINS_INITIAUX: [{ emails: ['jb.niedercorn@oessh.lu', 'jb.niedercorn@gmail.com'], nom: 'Jean-Baptiste Niedercorn' }],
  SESSION_JOURS: 30,
  CODE_MINUTES: 10,
  CODE_ESSAIS_MAX: 5,
  CODES_PAR_HEURE_PAR_ADRESSE: 5,
  CODES_PAR_HEURE_TOTAL: 60,
  NOM_EXPEDITEUR: 'OESSH Luxembourg',
  ACTIVITE_MAX: 40,
  // Courrier e-mail : fichier des membres (Google Sheets « 0_Fichier_Membres_actif ») et adresse d'envoi commune.
  MEMBRES_SHEET_ID: '1WPR56P1h8u7lSIVJRMc8S2lR8aMGQgbCJ_-UDwdidnQ',
  ENVOI_ALIAS: 'envois@oessh.lu',
  // Version du code, comparée par la page Courrier e-mail pour signaler un déploiement oublié
  VERSION: '2026-11-13b',
  // Suivi des réponses : actif seulement quand la propriété du script REPONSES_ALIAS est renseignée
  // (alias de collecte du compte du script, par ex. reponses@oessh.lu). Copies effacées après ce délai.
  REPONSES_JOURS: 180,   // six mois
  REPONSES_LABEL: 'Réponses courrier',
  // Pièces jointes du Courrier e-mail : 10 Mo au total, 5 fichiers au plus
  PJ_MAX: 10 * 1024 * 1024,
  PJ_NB_MAX: 5,
  PJ_JOURS: 7,   // pièces jointes jamais envoyées : mises à la corbeille après ce délai
  // Images des courriels (en-tête, croix de signature), servies par le site public
  IMAGES_MAIL: 'https://luxembourg.oessh.lu/assets/email/',
  ENVOI_MAX: 200
};

var ONGLETS = {
  Acces: ['Email', 'Nom', 'Investiture', 'Actualites', 'Lectures', 'Newsletter', 'Gestion', 'Actif', 'Note'],
  Taches: ['Id', 'Titre', 'Pole', 'Responsables', 'Echeance', 'Statut', 'Note', 'Source', 'MajLe', 'MajPar'],
  Intervenants: ['TacheId', 'Nom', 'Role', 'Telephone', 'Email'],
  Activite: ['Date', 'Qui', 'Texte'],
  Jalons: ['Date', 'Titre', 'Detail', 'Cle'],
  Journal: ['Date', 'Qui', 'Action', 'Detail'],
  RetTaches: ['Id', 'Titre', 'Pole', 'Responsables', 'Echeance', 'Statut', 'Note', 'Source', 'MajLe', 'MajPar'],
  RetIntervenants: ['TacheId', 'Nom', 'Role', 'Telephone', 'Email'],
  RetActivite: ['Date', 'Qui', 'Texte'],
  RetJalons: ['Date', 'Titre', 'Detail', 'Cle'],
  // TitrePublic / IntervenantPublic : textes facultatifs du programme imprimé (sinon Titre / Intervenant)
  RetProgramme: ['Id', 'Jour', 'Debut', 'Fin', 'Titre', 'Intervenant', 'Statut', 'Note', 'TitrePublic', 'IntervenantPublic'],
  RetOrganisation: ['Fonction', 'Nom'],
  // Carnet des candidats : liste des documents convenus (titre, responsable), puis les fichiers déposés pour chacun
  RetCarnet: ['Id', 'Ordre', 'Titre', 'Responsable', 'Note'],
  RetDocuments: ['Id', 'Creneau', 'Fichier', 'Nom', 'Taille', 'Par', 'Email', 'Le'],
  JournalEnvois: ['Date', 'Qui', 'Casquette', 'Objet', 'Groupes', 'Nb', 'Erreurs', 'Type', 'PJ', 'Id', 'RepondreA', 'Destinataires', 'Evenement', 'Copie'],
  // Placement et procession : réglages d'une cérémonie (rôles du jour, corrections), partagés par tous les utilisateurs du Courrier e-mail
  Ceremonial: ['Evenement', 'Donnees', 'MajLe', 'MajPar']
};
// Colonne de droits du Courrier e-mail, ajoutée en fin d'onglet « Acces » par « installer ».
var COL_ENVOIS = 'Envois';
// Colonne de droits du week-end de retraite, ajoutée en fin d'onglet « Acces » par « installer » (les colonnes existantes ne bougent pas).
var COL_RETRAITE = 'Retraite';

var ROLES_INV = ['organisateur', 'contributeur', 'lecture', 'intervenant'];
var POLES = ['liturgie', 'lieux', 'invites', 'accueil', 'com', 'finances', 'candidats'];
var POLES_RET = ['programme', 'temoignages', 'liturgie', 'lieu', 'inscriptions', 'com'];
var STATUTS = ['afaire', 'encours', 'fait'];

/* ======================= Points d'entrée ======================= */
function doGet() {
  return json_({ ok: true, service: 'Espace membres OESSH Luxembourg' });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ ok: false, error: 'Requête illisible.' }); }
  try {
    return json_(route_(req));
  } catch (err) {
    if (err && err.public) return json_({ ok: false, error: err.message, code: err.code || 'refus' });
    console.error(err && err.stack || err);
    return json_({ ok: false, error: 'Erreur du serveur. Réessayez dans un instant.', code: 'serveur' });
  }
}

function route_(req) {
  var a = String(req.action || '');
  // Actions sans session
  if (a === 'auth.google') return authGoogle_(req.idToken);
  if (a === 'auth.demanderCode') return demanderCode_(req.email);
  if (a === 'auth.verifierCode') return verifierCode_(req.email, req.code);
  // Page publique d'inscription : lien personnel signé, sans session
  if (a === 'insc.lire') return inscLire_(req);
  if (a === 'insc.repondre') return inscRepondre_(req);
  // Page publique de dépôt des présentations : lien personnel signé, sans session
  if (a === 'depot.lire') return depotLire_(req);
  if (a === 'depot.deposer') return depotDeposer_(req);
  if (a === 'depot.retirer') return depotRetirer_(req);

  // Actions avec session
  var user = userFromToken_(req.token);
  switch (a) {
    case 'auth.deconnexion': return deconnexion_(req.token);
    case 'moi': return { ok: true, user: publicUser_(user) };
    case 'inv.charger': return chargerProjet_(PROJETS.inv, user);
    case 'inv.statut': return statutTache_(PROJETS.inv, user, req.id, req.statut);
    case 'inv.prendre': return prendreTache_(PROJETS.inv, user, req.id, req.nom);
    case 'inv.enregistrer': return enregistrerTache_(PROJETS.inv, user, req.tache);
    case 'inv.supprimer': return supprimerTache_(PROJETS.inv, user, req.id);
    case 'ret.charger': return chargerProjet_(PROJETS.ret, user);
    case 'ret.statut': return statutTache_(PROJETS.ret, user, req.id, req.statut);
    case 'ret.prendre': return prendreTache_(PROJETS.ret, user, req.id, req.nom);
    case 'ret.enregistrer': return enregistrerTache_(PROJETS.ret, user, req.tache);
    case 'ret.supprimer': return supprimerTache_(PROJETS.ret, user, req.id);
    case 'ret.creneau': return enregistrerCreneau_(PROJETS.ret, user, req.creneau);
    case 'ret.creneauSupprimer': return supprimerCreneau_(PROJETS.ret, user, req.id);
    case 'ret.docDeposer': return docDeposer_(PROJETS.ret, user, req);
    case 'ret.docTelecharger': return docTelecharger_(PROJETS.ret, user, req.id);
    case 'ret.docSupprimer': return docSupprimer_(PROJETS.ret, user, req.id);
    case 'ret.docTout': return docTout_(PROJETS.ret, user);
    case 'depot.liste': return depotListe_(user);
    case 'depot.marquer': return depotMarquer_(user, req);
    case 'depot.telecharger': return depotTelecharger_(user, req.id);
    case 'ret.carnetEnregistrer': return carnetEnregistrer_(PROJETS.ret, user, req.entree);
    case 'ret.carnetSupprimer': return carnetSupprimer_(PROJETS.ret, user, req.id);
    case 'acces.lister': return accesLister_(user);
    case 'acces.enregistrer': return accesEnregistrer_(user, req.personne, req.emailOriginal);
    case 'acces.supprimer': return accesSupprimer_(user, req.email);
    case 'acces.deconnecter': return accesDeconnecter_(user, req.email);
    case 'pub.github': return pubGithub_(user, req.methode, req.chemin, req.corps);
    case 'pub.claude': return pubClaude_(user, req.corps);
    case 'courrier.sauvegarder': return courrierSauvegarder_(user, req);
    case 'courrier.liste': return courrierListe_(user);
    case 'mail.charger': return mailCharger_(user);
    case 'mail.essai': return mailEssai_(user, req);
    case 'mail.envoyer': return mailEnvoyer_(user, req);
    case 'mail.joindre': return mailJoindre_(user, req);
    case 'mail.reponses': return mailReponses_(user, req);
    case 'mail.evenements': return mailEvenements_(user);
    case 'mail.creerEvenement': return mailCreerEvenement_(user, req);
    case 'mail.inscriptions': return mailInscriptions_(user, req);
    case 'ceremonial.lire': return ceremonialLire_(user, req);
    case 'ceremonial.ecrire': return ceremonialEcrire_(user, req);
    default: throw refus_('Action inconnue.', 'inconnu');
  }
}

/* ======================= Installation ======================= */
function installer() {
  var ss = classeur_(true);
  Object.keys(ONGLETS).forEach(function (nom) {
    var sh = ss.getSheetByName(nom) || ss.insertSheet(nom);
    var head = ONGLETS[nom];
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, Math.max(sh.getMaxRows(), 2), head.length).setNumberFormat('@');
  });
  var acc = lire_('Acces');
  CONFIG.ADMINS_INITIAUX.forEach(function (a) {
    var em = a.emails.map(norm_);
    if (!acc.some(function (r) { return emails_(r.Email).some(function (x) { return em.indexOf(x) > -1; }); })) {
      ajouter_('Acces', { Email: em.join('; '), Nom: a.nom, Investiture: 'organisateur', Actualites: 'oui', Lectures: 'oui', Newsletter: 'oui', Gestion: 'oui', Actif: 'oui', Note: 'Administrateur initial' });
    }
  });
  // Week-end de retraite : colonne de droits (créée une fois), l'administrateur initial y est organisateur.
  if (ajouterColonne_('Acces', COL_RETRAITE)) {
    CONFIG.ADMINS_INITIAUX.forEach(function (a) {
      var em = a.emails.map(norm_);
      ecrireColonne_('Acces', function (r) { return emails_(r.Email).some(function (x) { return em.indexOf(x) > -1; }); }, COL_RETRAITE, 'organisateur');
    });
  }
  if (ajouterColonne_('Acces', COL_ENVOIS)) {
    CONFIG.ADMINS_INITIAUX.forEach(function (a) {
      var em = a.emails.map(norm_);
      ecrireColonne_('Acces', function (r) { return emails_(r.Email).some(function (x) { return em.indexOf(x) > -1; }); }, COL_ENVOIS, 'oui');
    });
  }
  if (!lire_('RetJalons').length) {
    [
      ['2026-11-14', 'Conseil de la Lieutenance', 'Programme du week-end de formation', ''],
      ['2027-01-09', 'Ouverture du week-end · messe', 'Maison d\u2019Accueil des Franciscaines · samedi 9h00', 'oui'],
      ['2027-01-10', 'Messe de clôture avec les membres', 'Maison d\u2019Accueil des Franciscaines · dimanche 16h00', 'oui'],
      ['2027-01-31', 'Dossiers des candidats finalisés', 'Échéance fixée par le Conseil', '']
    ].forEach(function (j) { ajouter_('RetJalons', { Date: j[0], Titre: j[1], Detail: j[2], Cle: j[3] }); });
  }
  if (!lire_('Jalons').length) {
    [
      ['2026-09-26', 'Conseil de la Lieutenance', "Lancement de l'organisation des cérémonies", ''],
      ['2026-11-14', 'Conseil de la Lieutenance', 'Programme et newsletter 2027', ''],
      ['2027-01-09', 'Week-end de formation des candidats', 'Maison mère des Sœurs franciscaines · 9 et 10 janvier', ''],
      ['2027-01-31', 'Dossiers des candidats finalisés', 'Échéance fixée par le Conseil', ''],
      ['2027-03-12', "Assemblée générale de l'OESSH Asbl", 'Messe à 18h00, AG à 19h30 chez les Sœurs franciscaines', ''],
      ['2027-04-09', 'Grands clercs à prévenir', 'Trois mois avant les cérémonies', ''],
      ['2027-07-09', 'Veillée de prière', 'Église Saint-Michel · vendredi soir', 'oui'],
      ['2027-07-10', "Investiture et lunch de gala", 'Église Saint-Michel · Parc Hôtel Alvisse · agape au Cercle Munster', 'oui']
    ].forEach(function (j) { ajouter_('Jalons', { Date: j[0], Titre: j[1], Detail: j[2], Cle: j[3] }); });
  }
  journal_('installation', 'installer', 'Onglets créés');
  MailApp.getRemainingDailyQuota();
  var msg = 'Installation terminée. Feuille : ' + ss.getUrl();
  console.log(msg);
  return msg;
}

function nettoyerSessions() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties(), now = Date.now(), n = 0;
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('s:') !== 0) return;
    try { if (JSON.parse(all[k]).exp < now) { props.deleteProperty(k); n++; } } catch (e) { props.deleteProperty(k); n++; }
  });
  return n + ' session(s) supprimée(s)';
}

function effacerContactsIntervenants() {
  var sh = feuille_('Intervenants'), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 4, last - 1, 2).setValues(new Array(last - 1).fill(['', '']));
  journal_('installation', 'rgpd', 'Contacts des intervenants effacés');
  return 'Contacts effacés';
}

function effacerContactsRetraite() {
  var sh = feuille_('RetIntervenants'), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 4, last - 1, 2).setValues(new Array(last - 1).fill(['', '']));
  journal_('installation', 'rgpd', 'Contacts des intervenants du week-end de retraite effacés');
  return 'Contacts effacés';
}

/* ======================= Authentification ======================= */
function authGoogle_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 5000) throw refus_('Connexion Google invalide.', 'auth');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw refus_('Connexion Google refusée. Réessayez.', 'auth');
  var info = JSON.parse(res.getContentText());
  var okIss = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  var okVerified = info.email_verified === true || info.email_verified === 'true';
  if (info.aud !== CONFIG.GOOGLE_CLIENT_ID || !okIss || !okVerified || Number(info.exp) * 1000 < Date.now()) {
    throw refus_('Connexion Google refusée. Réessayez.', 'auth');
  }
  var row = accesPour_(info.email);
  if (!row) {
    journal_(norm_(info.email), 'refus', 'Connexion Google sans autorisation');
    throw refus_("Votre compte n'est pas autorisé. Demandez l'accès au secrétariat de la Lieutenance.", 'non_autorise');
  }
  return ouvrirSession_(row, 'google', info.email);
}

function demanderCode_(email) {
  email = norm_(email);
  var neutre = { ok: true, message: "Si cette adresse est autorisée, un code vient d'y être envoyé." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw refus_('Adresse e-mail invalide.', 'email');
  var cache = CacheService.getScriptCache();
  var nAdr = Number(cache.get('otpn:' + email) || 0), nTot = Number(cache.get('otpn:*') || 0);
  if (nAdr >= CONFIG.CODES_PAR_HEURE_PAR_ADRESSE || nTot >= CONFIG.CODES_PAR_HEURE_TOTAL) throw refus_('Trop de demandes. Réessayez dans une heure.', 'limite');
  cache.put('otpn:' + email, String(nAdr + 1), 3600);
  cache.put('otpn:*', String(nTot + 1), 3600);
  var row = accesPour_(email);
  if (!row) { journal_(email, 'refus', 'Code demandé sans autorisation'); return neutre; }
  // Code tiré d'un UUID (générateur aléatoire sûr de Google) plutôt que de Math.random
  var code = String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 900000);
  cache.put('otp:' + email, JSON.stringify({ h: hash_(code + '|' + email), essais: 0 }), CONFIG.CODE_MINUTES * 60);
  var prenom = String(row.Nom || '').split(' ')[0];
  var corps = 'Bonjour ' + prenom + ',\n\nVoici votre code de connexion à l’espace membres de la Lieutenance : ' + code +
    '\n\nCe code est valable ' + CONFIG.CODE_MINUTES + ' minutes. Si vous n’avez rien demandé, ignorez ce message.\n\nOrdre Équestre du Saint-Sépulcre de Jérusalem\nLieutenance pour le Luxembourg';
  MailApp.sendEmail({ to: email, subject: 'Votre code de connexion : ' + code, body: corps, name: CONFIG.NOM_EXPEDITEUR });
  return neutre;
}

function verifierCode_(email, code) {
  email = norm_(email);
  code = String(code || '').replace(/\D/g, '');
  var cache = CacheService.getScriptCache();
  // Lecture, comptage des essais et consommation du code sous verrou : des essais simultanés ne peuvent pas dépasser la limite
  verrou_(function () {
    var raw = cache.get('otp:' + email);
    if (!raw) throw refus_('Code expiré ou inconnu. Demandez un nouveau code.', 'code');
    var o = JSON.parse(raw);
    if (o.essais >= CONFIG.CODE_ESSAIS_MAX) { cache.remove('otp:' + email); throw refus_('Trop d’essais. Demandez un nouveau code.', 'code'); }
    if (hash_(code + '|' + email) !== o.h) {
      o.essais++;
      cache.put('otp:' + email, JSON.stringify(o), CONFIG.CODE_MINUTES * 60);
      throw refus_('Code incorrect.', 'code');
    }
    cache.remove('otp:' + email);
  });
  var row = accesPour_(email);
  if (!row) throw refus_("Votre compte n'est pas autorisé.", 'non_autorise');
  return ouvrirSession_(row, 'code', email);
}

function ouvrirSession_(row, via, loginEmail) {
  try { nettoyerSessions(); } catch (e) {}
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + CONFIG.SESSION_JOURS * 86400000;
  loginEmail = norm_(loginEmail);
  PropertiesService.getScriptProperties().setProperty('s:' + hash_(token), JSON.stringify({ email: loginEmail, exp: exp }));
  journal_(loginEmail, 'connexion', via);
  return { ok: true, token: token, expire: exp, user: publicUser_(userFromRow_(row, loginEmail)) };
}

function deconnexion_(token) {
  PropertiesService.getScriptProperties().deleteProperty('s:' + hash_(String(token || '')));
  return { ok: true };
}

function userFromToken_(token) {
  if (!token || typeof token !== 'string') throw refus_('Session expirée. Reconnectez-vous.', 'session');
  var props = PropertiesService.getScriptProperties();
  var key = 's:' + hash_(token), raw = props.getProperty(key);
  if (!raw) throw refus_('Session expirée. Reconnectez-vous.', 'session');
  var s = JSON.parse(raw);
  if (s.exp < Date.now()) { props.deleteProperty(key); throw refus_('Session expirée. Reconnectez-vous.', 'session'); }
  var row = accesPour_(s.email);
  if (!row) { props.deleteProperty(key); throw refus_("Votre accès a été retiré.", 'session'); }
  return userFromRow_(row, s.email);
}

/* ======================= Droits ======================= */
function accesPour_(email) {
  email = norm_(email);
  if (!email) return null;
  var rows = lire_('Acces');
  for (var i = 0; i < rows.length; i++) {
    // Adresses de connexion : colonne Email (séparées par ; ou ,) et colonne Emails (séparées par |)
    if ((emails_(rows[i].Email).indexOf(email) > -1 || emails_(String(rows[i].Emails || '').replace(/\|/g, ';')).indexOf(email) > -1) && oui_(rows[i].Actif)) return rows[i];
  }
  return null;
}
function emails_(v) {
  var out = [];
  String(v || '').split(/[;,\s]+/).forEach(function (e) { e = norm_(e); if (e && out.indexOf(e) < 0) out.push(e); });
  return out;
}
function cle_(r) { return emails_(r.Email)[0] || ''; }

/** Colonne facultative « Signature » de l'onglet Acces (titre lu sans tenir compte des majuscules ni des espaces). */
function colSignature_(r) {
  for (var k in r) if (String(k).trim().toLowerCase() === 'signature') return String(r[k] || '').trim();
  return '';
}
function userFromRow_(r, loginEmail) {
  var inv = String(r.Investiture || '').toLowerCase().trim();
  var ret = String(r[COL_RETRAITE] || '').toLowerCase().trim();
  var ems = emails_(r.Email);
  // Emails supplémentaires (colonne Emails, séparés par |)
  var extraEmails = String(r.Emails || '').split('|').map(function(e){ return norm_(e); }).filter(Boolean);
  // Fusionner sans doublon
  extraEmails.forEach(function(e){ if (ems.indexOf(e) < 0) ems.push(e); });
  return {
    email: norm_(loginEmail) || ems[0] || '',
    emails: ems,
    cle: emails_(r.Email)[0] || '',
    nom: String(r.Nom || ems[0] || ''),
    inv: ROLES_INV.indexOf(inv) > -1 ? inv : '',
    ret: ROLES_INV.indexOf(ret) > -1 ? ret : '',
    site: { actualites: oui_(r.Actualites), lectures: oui_(r.Lectures), newsletter: oui_(r.Newsletter) },
    gestion: oui_(r.Gestion),
    admin: oui_(r.Admin),
    media: oui_(r.Media),
    courrier: oui_(r.Courrier),
    envois: oui_(r[COL_ENVOIS]),
    roles: String(r.Roles || ''),
    // Nom tel qu'il est signé dans le Courrier e-mail (colonne facultative Signature, ex. « Dr Jean-Baptiste Niedercorn »)
    signature: colSignature_(r) || String(r.Nom || ems[0] || ''),
    userEmails: String(r.Emails || '')
  };
}

function publicUser_(u) {
  return {
    email: u.email,
    emails: u.emails,
    nom: u.nom,
    signature: u.signature || u.nom,
    inv: u.inv,
    ret: u.ret,
    site: u.site,
    gestion: u.gestion,
    admin: u.admin,
    media: u.media,
    courrier: u.courrier,
    envois: u.envois,
    roles: u.roles,
    userEmails: u.userEmails
  };
}

function exigerProjet_(u, P, roles) {
  if (roles.indexOf(u[P.droit]) < 0) throw refus_("Vous n'avez pas les droits pour cette action.", 'droits');
}
function exigerGestion_(u) { if (!u.gestion) throw refus_("Vous n'avez pas les droits pour gérer les accès.", 'droits'); }

function peutModifier_(u, t, P) {
  var role = u[P.droit];
  if (role === 'organisateur') return true;
  if (role !== 'contributeur') return false;
  return !t.resp.length || t.resp.indexOf(u.nom) > -1;
}

/* ======================= Projets (investiture, retraite) ======================= */
/* Les deux tableaux de bord partagent le même fonctionnement : chaque projet a ses propres onglets,
   sa colonne de droits dans « Acces » et ses pôles. */
var PROJETS = {
  inv: { droit: 'inv', col: 'Investiture', T: 'Taches', I: 'Intervenants', A: 'Activite', J: 'Jalons', poles: POLES },
  ret: { droit: 'ret', col: 'Retraite', T: 'RetTaches', I: 'RetIntervenants', A: 'RetActivite', J: 'RetJalons', poles: POLES_RET, programme: 'RetProgramme', organisation: 'RetOrganisation', evenement: '2027-01-09-retraite', autresEvenements: ['2027-01-10-messe'], documents: 'RetDocuments', carnet: 'RetCarnet' }
};

function chargerProjet_(P, u) {
  exigerProjet_(u, P, ROLES_INV);
  var role = u[P.droit];
  var taches = toutesTaches_(P);
  if (role === 'intervenant') {
    taches = taches.filter(function (t) {
      return t.equipe.some(function (m) { return (m.email && u.emails.indexOf(norm_(m.email)) > -1) || (m.nom && m.nom === u.nom); });
    });
  }
  var activite = role === 'intervenant' ? [] : lire_(P.A).slice(-CONFIG.ACTIVITE_MAX).reverse().map(function (r) { return { ts: Number(r.Date) || 0, qui: r.Qui, texte: r.Texte }; });
  var jalons = lire_(P.J).map(function (r) { return { d: dateTxt_(r.Date), t: r.Titre, w: r.Detail, key: oui_(r.Cle) }; });
  var noms = {};
  lire_('Acces').forEach(function (r) { var x = String(r[P.col] || '').toLowerCase().trim(); if (oui_(r.Actif) && x && x !== 'intervenant') noms[r.Nom] = 1; });
  taches.forEach(function (t) { t.resp.forEach(function (n) { noms[n] = 1; }); });
  var out = { ok: true, user: publicUser_(u), taches: taches, activite: activite, jalons: jalons, personnes: Object.keys(noms).filter(Boolean), peutModifierTout: role === 'organisateur' };
  if (P.programme) out.programme = toutProgramme_(P);
  // Carnet des candidats : documents déposés (tout le monde les voit) et créneaux où cette personne peut déposer
  if (P.documents) {
    try {
      out.carnet = carnetListe_(P);
      out.documents = docsListe_(P);
      out.mesCreneaux = role === 'organisateur' ? ['*'] : out.carnet.filter(function (c) { return intervientSur_(u, { qui: c.resp }); }).map(function (c) { return c.id; });
    } catch (e) { out.carnet = []; out.documents = []; out.mesCreneaux = []; }
  }
  // Qui organise (affiché sous le titre) : renseigné dans l'onglet, une ligne par personne.
  if (P.organisation) out.organisation = lire_(P.organisation).filter(function (r) { return r.Nom; }).map(function (r) { return { fonction: r.Fonction, nom: r.Nom }; });
  // État des inscriptions de l'événement du projet (réponses aux invitations du Courrier e-mail)
  if (P.evenement && role !== 'intervenant') {
    try { out.inscriptions = inscriptionsEvenement_(P.evenement, ''); } catch (e) { out.inscriptions = null; }
    // Autres listes de réponses : même événement (ex. orateurs, parrains et marraines) et événements liés (ex. messe du dimanche)
    try {
      var listes = [], cle = {};
      lire_('JournalEnvois').forEach(function (r) {
        var e = r.Type === 'envoi' && r.Id ? evtDeLigne_(r) : null;
        if (!e) return;
        var lie = (P.autresEvenements || []).indexOf(e.id) > -1;
        if (!(e.id === P.evenement && e.categorie) && !lie) return;
        var k = e.id + '|' + (e.categorie || '');
        if (!cle[k]) { cle[k] = 1; listes.push({ evt: e.id, cat: e.categorie || '', titre: e.categorie || e.titre }); }
      });
      out.inscriptionsAutres = listes.map(function (l) { var o = inscriptionsEvenement_(l.evt, l.cat); o.categorie = l.titre; o.evenement = l.evt; return o; });
    } catch (e) { out.inscriptionsAutres = []; }
  }
  return out;
}
/** Inscriptions de tous les envois rattachés à un événement. Les envois à une seule personne faits avant le premier
    envoi groupé (tests) ne comptent que s'il n'y a pas encore d'envoi réel ; après l'envoi groupé, un envoi individuel
    (adresse corrigée, personne ajoutée) compte, sauf s'il part à l'auteur lui-même. Chaque personne n'est comptée
    qu'une fois : sa réponse la plus récente fait foi, sinon sa dernière invitation. */
function inscriptionsEvenement_(evtId, categorie) {
  categorie = categorie || '';
  var envois = lire_('JournalEnvois').filter(function (r) { var e = r.Type === 'envoi' && r.Id ? evtDeLigne_(r) : null; return e && e.id === evtId && (e.categorie || '') === categorie; });
  if (!envois.length) return { envoye: false };
  var groupe = function (r) { return (Number(r.Nb) || 0) >= 2; };
  var premier = Math.min.apply(null, envois.filter(groupe).map(function (r) { return Number(r.Date) || 0; }));
  var reels = envois.filter(function (r) { return groupe(r) || ((Number(r.Date) || 0) > premier && !envoiAAuteur_(r)); }), test = !reels.length, choisis = test ? envois : reels;
  var ids = choisis.map(function (r) { return r.Id; }), evt = evtDeLigne_(choisis[choisis.length - 1]);
  var parMembre = {};
  lignesInsc_().forEach(function (x) {
    if (ids.indexOf(x.EnvoiId) < 0) return;
    var k = norm_(x.Nom) || x.Membre, a = parMembre[k], rx = Number(x.RepLe) || 0, ra = a ? Number(a.RepLe) || 0 : -1;
    if (!a || rx > ra || (rx === ra && !x.Reponse === !a.Reponse)) parMembre[k] = x;
  });
  var lignes = Object.keys(parMembre).map(function (k) { return parMembre[k]; });
  var oui = lignes.filter(function (x) { return x.Reponse === 'oui'; }), tc = totalChambres_(oui);
  return {
    envoye: true, test: test, envoyeLe: Math.max.apply(null, choisis.map(function (r) { return Number(r.Date) || 0; })),
    limite: evt && evt.limite ? evt.limite : '', limitePassee: evt ? limitePassee_(evt) : false, hebergement: !!(evt && evt.hebergement),
    total: lignes.length, oui: oui.length, nbPersonnes: oui.reduce(function (t, x) { return t + 1 + (Number(x.Accompagnants) || 0); }, 0), non: lignes.filter(function (x) { return x.Reponse === 'non'; }).length, sans: lignes.filter(function (x) { return !x.Reponse; }).length,
    simples: tc.simples, doubles: tc.doubles, sansNuitee: tc.aucune, aVerifier: tc.seuls,
    repas: evt && evt.repasListe ? comptesRepas_(oui, evt).map(function (y) { return { lib: y.lib, n: y.n }; }) : null,
    personnes: lignes.map(function (x) {
      var ch = chambresDe_(x), rc = evt && evt.repasListe ? repasChoixDe_(x) : {};
      return { nom: x.Nom, reponse: x.Reponse || '', chambre: ch[x.Nom] || '', partage: x.Partage || '', remarque: x.Remarque || '', le: Number(x.RepLe) || 0,
        accompagnants: x.NomsAccompagnants ? x.NomsAccompagnants.split(' | ') : [], chambres: ch,
        repas: Object.keys(rc).map(function (n) { return (n === x.Nom ? '' : n + ' : ') + libRepas_(evt, rc[n]).join(', ').toLowerCase(); }) };
    }).sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); })
  };
}

/** Envoi individuel parti à son auteur (copie pour soi) : jamais compté comme invitation. */
function envoiAAuteur_(r) {
  try { var d = JSON.parse(r.Destinataires || '[]'); return d.length === 1 && norm_(d[0][1]) === norm_(r.Qui); } catch (e) { return false; }
}
/** Pour chaque personne et chaque événement, l'invitation la plus récente : une invitation renvoyée (adresse corrigée)
    remplace la précédente, qui ne reçoit plus de relance. */
function invitationsRemplacees_(envois, lignes) {
  var ordre = {}, dernier = {};
  envois.forEach(function (r, i) { var e = evtDeLigne_(r); if (e) ordre[r.Id] = { i: i, k: e.id + '|' + (e.categorie || '') }; });
  lignes.forEach(function (x) {
    var o = ordre[x.EnvoiId]; if (!o) return;
    var k = o.k + '|' + norm_(x.Nom);
    if (!dernier[k] || ordre[dernier[k]].i < o.i) dernier[k] = x.EnvoiId;
  });
  return function (x) { var o = ordre[x.EnvoiId]; return !!o && dernier[o.k + '|' + norm_(x.Nom)] !== x.EnvoiId; };
}

function statutTache_(P, u, id, statut) {
  exigerProjet_(u, P, ['organisateur', 'contributeur']);
  if (STATUTS.indexOf(statut) < 0) throw refus_('Statut inconnu.', 'donnees');
  return verrou_(function () {
    var t = tache_(P, id);
    if (!peutModifier_(u, t, P)) throw refus_("Seul le responsable de cette tâche ou un organisateur peut la modifier.", 'droits');
    if (t.statut === statut) return { ok: true };
    majTache_(P, id, { Statut: statut, MajLe: String(Date.now()), MajPar: u.nom });
    var verbe = { afaire: 'remis « à faire »', encours: 'passé « en cours »', fait: 'terminé' }[statut];
    activite_(P, u.nom, '« ' + t.titre + ' » : ' + verbe);
    return { ok: true };
  });
}

function prendreTache_(P, u, id, nom) {
  exigerProjet_(u, P, ['organisateur', 'contributeur']);
  var org = u[P.droit] === 'organisateur';
  nom = texte_(nom || u.nom, 80);
  if (!org && nom !== u.nom) throw refus_('Vous ne pouvez inscrire que vous-même.', 'droits');
  return verrou_(function () {
    var t = tache_(P, id);
    if (!org && t.resp.length) throw refus_('Cette tâche a déjà un responsable.', 'droits');
    if (t.resp.indexOf(nom) < 0) t.resp.push(nom);
    majTache_(P, id, { Responsables: t.resp.join('; '), MajLe: String(Date.now()), MajPar: u.nom });
    activite_(P, u.nom, (nom === u.nom ? 'prend en charge' : 'attribue à ' + nom) + ' « ' + t.titre + ' »');
    return { ok: true };
  });
}

function enregistrerTache_(P, u, x) {
  exigerProjet_(u, P, ['organisateur', 'contributeur']);
  var org = u[P.droit] === 'organisateur';
  if (!x || typeof x !== 'object') throw refus_('Tâche invalide.', 'donnees');
  var titre = texte_(x.titre, 160);
  if (!titre) throw refus_('Le titre est obligatoire.', 'donnees');
  var pole = P.poles.indexOf(x.pole) > -1 ? x.pole : P.poles[0];
  var statut = STATUTS.indexOf(x.statut) > -1 ? x.statut : 'afaire';
  var ech = /^\d{4}-\d{2}-\d{2}$/.test(String(x.echeance || '')) ? x.echeance : '';
  var resp = (Array.isArray(x.resp) ? x.resp : []).map(function (n) { return texte_(n, 80); }).filter(Boolean).slice(0, 8);
  var equipe = (Array.isArray(x.equipe) ? x.equipe : []).slice(0, 40).map(function (m) {
    return { nom: texte_(m && m.nom, 80), role: texte_(m && m.role, 60), tel: texte_(m && m.tel, 30), email: norm_(m && m.email).slice(0, 120) };
  }).filter(function (m) { return m.nom || m.tel; });
  var note = texte_(x.note, 600);

  return verrou_(function () {
    if (x.id) {
      var t = tache_(P, x.id);
      if (!peutModifier_(u, t, P)) throw refus_("Seul le responsable de cette tâche ou un organisateur peut la modifier.", 'droits');
      if (!org) resp = t.resp.length ? t.resp : resp.filter(function (n) { return n === u.nom; });
      majTache_(P, x.id, { Titre: titre, Pole: pole, Responsables: resp.join('; '), Echeance: ech, Statut: statut, Note: note, MajLe: String(Date.now()), MajPar: u.nom });
      ecrireEquipe_(P, x.id, equipe);
      activite_(P, u.nom, 'met à jour « ' + titre + ' »');
      return { ok: true, id: x.id };
    }
    if (!org) resp = [u.nom];
    var id = 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    ajouter_(P.T, { Id: id, Titre: titre, Pole: pole, Responsables: resp.join('; '), Echeance: ech, Statut: statut, Note: note, Source: 'Ajout', MajLe: String(Date.now()), MajPar: u.nom });
    ecrireEquipe_(P, id, equipe);
    activite_(P, u.nom, 'ajoute « ' + titre + ' »');
    return { ok: true, id: id };
  });
}

function supprimerTache_(P, u, id) {
  exigerProjet_(u, P, ['organisateur']);
  return verrou_(function () {
    var t = tache_(P, id);
    supprimerLignes_(P.T, function (r) { return r.Id === id; });
    supprimerLignes_(P.I, function (r) { return r.TacheId === id; });
    activite_(P, u.nom, 'supprime « ' + t.titre + ' »');
    return { ok: true };
  });
}

function toutesTaches_(P) {
  var eq = {};
  lire_(P.I).forEach(function (r) {
    (eq[r.TacheId] = eq[r.TacheId] || []).push({ nom: r.Nom, role: r.Role, tel: r.Telephone, email: r.Email });
  });
  return lire_(P.T).filter(function (r) { return r.Id; }).map(function (r) {
    return {
      id: String(r.Id), titre: r.Titre, pole: r.Pole,
      resp: String(r.Responsables || '').split(';').map(function (s) { return s.trim(); }).filter(Boolean),
      echeance: dateTxt_(r.Echeance), statut: STATUTS.indexOf(r.Statut) > -1 ? r.Statut : 'afaire',
      note: r.Note, source: r.Source, maj: Number(r.MajLe) || 0, majPar: r.MajPar,
      equipe: eq[r.Id] || []
    };
  });
}
function tache_(P, id) {
  var ts = toutesTaches_(P);
  for (var i = 0; i < ts.length; i++) if (ts[i].id === String(id)) return ts[i];
  throw refus_('Tâche introuvable (elle a peut-être été supprimée).', 'introuvable');
}
function majTache_(P, id, champs) { majLigne_(P.T, function (r) { return r.Id === String(id); }, champs); }
function ecrireEquipe_(P, id, equipe) {
  supprimerLignes_(P.I, function (r) { return r.TacheId === id; });
  equipe.forEach(function (m) { ajouter_(P.I, { TacheId: id, Nom: m.nom, Role: m.role, Telephone: m.tel, Email: m.email }); });
}
function activite_(P, qui, texte) {
  ajouter_(P.A, { Date: String(Date.now()), Qui: qui, Texte: texte });
  var sh = feuille_(P.A), extra = sh.getLastRow() - 1 - 500;
  if (extra > 0) sh.deleteRows(2, extra);
}

/* ---------- Programme du week-end de retraite (créneaux horaires) ---------- */
var STATUTS_CRENEAU = ['confirme', 'principe', 'aconfirmer', 'atrouver', ''];

/** Colonnes ajoutées après coup à l'onglet du programme (créées une fois, en fin d'onglet). */
function colonnesProgramme_(P) {
  if (CACHE_COLS_PROG_) return true;
  ajouterColonne_(P.programme, 'TitrePublic');
  ajouterColonne_(P.programme, 'IntervenantPublic');
  // Les écritures se font dans l'ordre de ONGLETS : l'en-tête de l'onglet doit lui correspondre exactement.
  var head = feuille_(P.programme).getDataRange().getValues()[0].map(String), att = ONGLETS[P.programme];
  if (att.some(function (h, i) { return head[i] !== h; })) throw refus_("L'onglet " + P.programme + " a des colonnes inattendues : attendu « " + att.join(', ') + ' ».', 'installation');
  CACHE_COLS_PROG_ = true;
  return true;
}
var CACHE_COLS_PROG_ = false;
function toutProgramme_(P) {
  try { colonnesProgramme_(P); } catch (e) { /* lecture quand même : les textes du programme imprimé restent vides */ }
  return lire_(P.programme).filter(function (r) { return r.Id; }).map(function (r) {
    var st = String(r.Statut || '').toLowerCase().trim();
    return {
      id: String(r.Id), jour: String(r.Jour || '').slice(0, 10), debut: String(r.Debut || ''), fin: String(r.Fin || ''),
      titre: r.Titre, qui: r.Intervenant, statut: STATUTS_CRENEAU.indexOf(st) > -1 ? st : '', note: r.Note,
      titrePub: r.TitrePublic || '', quiPub: r.IntervenantPublic || ''
    };
  });
}

function enregistrerCreneau_(P, u, x) {
  exigerProjet_(u, P, ['organisateur']);
  if (!x || typeof x !== 'object') throw refus_('Créneau invalide.', 'donnees');
  var titre = texte_(x.titre, 300);
  if (!titre) throw refus_('Le titre est obligatoire.', 'donnees');
  var heure = function (h) { h = String(h || '').trim(); return /^\d{2}:\d{2}$/.test(h) ? h : ''; };
  var jour = /^\d{4}-\d{2}-\d{2}$/.test(String(x.jour || '')) ? x.jour : 'notes';
  var ligne = {
    Jour: jour, Debut: heure(x.debut), Fin: heure(x.fin), Titre: titre, Intervenant: texte_(x.qui, 200),
    Statut: STATUTS_CRENEAU.indexOf(x.statut) > -1 ? x.statut : '', Note: texte_(x.note, 400),
    TitrePublic: texte_(x.titrePub, 300), IntervenantPublic: texte_(x.quiPub, 200)
  };
  colonnesProgramme_(P);
  return verrou_(function () {
    if (x.id) {
      majLigne_(P.programme, function (r) { return r.Id === String(x.id); }, ligne);
      activite_(P, u.nom, 'modifie le programme : « ' + titre + ' »');
      return { ok: true, id: x.id };
    }
    var id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    ligne.Id = id;
    ajouter_(P.programme, ligne);
    activite_(P, u.nom, 'ajoute au programme « ' + titre + ' »');
    return { ok: true, id: id };
  });
}

function supprimerCreneau_(P, u, id) {
  exigerProjet_(u, P, ['organisateur']);
  return verrou_(function () {
    var c = toutProgramme_(P).filter(function (x) { return x.id === String(id); })[0];
    if (!c) throw refus_('Créneau introuvable.', 'introuvable');
    supprimerLignes_(P.programme, function (r) { return r.Id === String(id); });
    activite_(P, u.nom, 'retire du programme « ' + c.titre + ' »');
    return { ok: true };
  });
}

/* ---------- Carnet des candidats : documents des intervenants ---------- */
/* Les organisateurs tiennent la liste des documents convenus (onglet RetCarnet : titre, responsable, note).
   Le responsable d'un document y dépose son fichier ; les organisateurs peuvent déposer partout. Tous ceux qui ont
   accès à la page téléchargent chaque document, ou l'ensemble dans un ZIP rangé dans l'ordre du carnet.
   (La colonne Creneau de RetDocuments contient l'identifiant de l'entrée du carnet.) */
var DOC_TYPES = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png'
};
var DOC_ZIP_MAX = 35 * 1024 * 1024;

/** Vrai si la personne connectée est l'intervenant du créneau (son prénom et son nom figurent dans « Intervenant »). */
function intervientSur_(u, c) {
  if (!c || !c.qui || c.jour === 'notes' || !u.nom) return false;
  var mots = normNom_(u.nom).split(' ').filter(function (m) { return m.length > 1; });
  if (mots.length < 2) return false;
  var qui = ' ' + normNom_(c.qui) + ' ';
  return mots.every(function (m) { return qui.indexOf(' ' + m + ' ') > -1; }) || memeNom_(u.nom, c.qui);
}
function ongletAuto_(nom) {
  var ss = classeur_(false), sh = ss.getSheetByName(nom);
  if (!sh) {
    sh = ss.insertSheet(nom);
    var head = ONGLETS[nom];
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function ongletDocs_(P) { return ongletAuto_(P.documents); }
function carnetListe_(P) {
  ongletAuto_(P.carnet);
  return lire_(P.carnet).filter(function (r) { return r.Id; }).map(function (r) {
    return { id: String(r.Id), ordre: Number(r.Ordre) || 0, titre: r.Titre, resp: r.Responsable, note: r.Note };
  }).sort(function (a, b) { return a.ordre - b.ordre; });
}
/** Ajoute ou modifie une entrée du carnet (organisateurs). */
function carnetEnregistrer_(P, u, x) {
  exigerProjet_(u, P, ['organisateur']);
  if (!x || typeof x !== 'object') throw refus_('Entrée invalide.', 'donnees');
  var titre = texte_(x.titre, 200);
  if (!titre) throw refus_('Le titre est obligatoire.', 'donnees');
  var ligne = { Titre: titre, Responsable: texte_(x.resp, 120), Note: texte_(x.note, 200) };
  if (x.ordre !== undefined && x.ordre !== '' && isFinite(Number(x.ordre))) ligne.Ordre = String(Math.round(Number(x.ordre)));
  ongletAuto_(P.carnet);
  return verrou_(function () {
    if (x.id) {
      majLigne_(P.carnet, function (r) { return r.Id === String(x.id); }, ligne);
      activite_(P, u.nom, 'modifie le carnet : « ' + titre + ' »');
      return { ok: true, id: x.id };
    }
    var max = carnetListe_(P).reduce(function (m, c) { return Math.max(m, c.ordre); }, 0);
    if (!ligne.Ordre) ligne.Ordre = String(max + 10);
    ligne.Id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    ajouter_(P.carnet, ligne);
    activite_(P, u.nom, 'ajoute au carnet « ' + titre + ' »');
    return { ok: true, id: ligne.Id };
  });
}
/** Retire une entrée du carnet ; refusé tant qu'un document y est déposé. */
function carnetSupprimer_(P, u, id) {
  exigerProjet_(u, P, ['organisateur']);
  var c = carnetListe_(P).filter(function (x) { return x.id === String(id); })[0];
  if (!c) throw refus_('Entrée introuvable.', 'introuvable');
  if (docsListe_(P).some(function (d) { return d.creneau === c.id; })) throw refus_('Retirez d\'abord le document déposé pour « ' + c.titre + ' ».', 'donnees');
  return verrou_(function () {
    supprimerLignes_(P.carnet, function (r) { return r.Id === c.id; });
    activite_(P, u.nom, 'retire du carnet « ' + c.titre + ' »');
    return { ok: true };
  });
}
function docsListe_(P) {
  ongletDocs_(P);
  return lire_(P.documents).filter(function (r) { return r.Id; }).map(function (r) {
    return { id: String(r.Id), creneau: String(r.Creneau), nom: r.Nom, taille: Number(r.Taille) || 0, par: r.Par, le: Number(r.Le) || 0 };
  });
}
function dossierDocs_() {
  var id = prop_('RET_DOCS_DOSSIER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé : on le recrée */ } }
  var d = DriveApp.createFolder('Week-end de retraite - carnet des candidats');
  PropertiesService.getScriptProperties().setProperty('RET_DOCS_DOSSIER_ID', d.getId());
  return d;
}
function peutDeposer_(P, u, creneau) {
  if (u[P.droit] === 'organisateur') return true;
  var c = carnetListe_(P).filter(function (x) { return x.id === creneau; })[0];
  return !!c && intervientSur_(u, { qui: c.resp });
}
/** Dépose (ou remplace, avec req.remplace) le document d'un créneau. Le fichier remplacé part à la corbeille de Drive (30 jours). */
function docDeposer_(P, u, req) {
  exigerProjet_(u, P, ROLES_INV);
  var creneau = String(req.creneau || '');
  if (!carnetListe_(P).some(function (x) { return x.id === creneau; })) throw refus_('Document du carnet introuvable.', 'introuvable');
  if (!peutDeposer_(P, u, creneau)) throw refus_("Vous ne pouvez déposer que les documents dont vous êtes responsable.", 'droits');
  var nom = texte_(req.nom, 150).replace(/[\\\/:*?"<>|]/g, '_');
  var ext = (nom.match(/\.([A-Za-z0-9]+)$/) || [])[1];
  var type = ext && DOC_TYPES[ext.toLowerCase()];
  if (!nom || !type) throw refus_('Type de fichier non accepté : PDF, Word, PowerPoint, texte ou image uniquement.', 'donnees');
  var b64 = String(req.contenu || '');
  if (!b64 || b64.length > Math.ceil(CONFIG.PJ_MAX / 3) * 4 + 8) throw refus_('Fichier trop lourd : 10 Mo au maximum.', 'donnees');
  var octets = Utilities.base64Decode(b64);
  if (!octets.length || octets.length > CONFIG.PJ_MAX) throw refus_('Fichier vide ou trop lourd : 10 Mo au maximum.', 'donnees');
  ongletDocs_(P);
  return verrou_(function () {
    var ancien = null;
    if (req.remplace) {
      ancien = lire_(P.documents).filter(function (r) { return r.Id === String(req.remplace); })[0];
      if (!ancien || ancien.Creneau !== creneau) throw refus_('Document à remplacer introuvable.', 'introuvable');
    }
    var f = dossierDocs_().createFile(Utilities.newBlob(octets, type, nom));
    f.setDescription('carnet:' + creneau + ' auteur:' + norm_(u.email));
    var ligne = { Creneau: creneau, Fichier: f.getId(), Nom: nom, Taille: String(octets.length), Par: u.nom, Email: norm_(u.email), Le: String(Date.now()) };
    var titre = (carnetListe_(P).filter(function (x) { return x.id === creneau; })[0] || {}).titre;
    if (ancien) {
      try { DriveApp.getFileById(ancien.Fichier).setTrashed(true); } catch (e) { /* déjà supprimé */ }
      majLigne_(P.documents, function (r) { return r.Id === ancien.Id; }, ligne);
      activite_(P, u.nom, 'remplace le document du carnet « ' + titre + ' »');
      return { ok: true, id: ancien.Id };
    }
    ligne.Id = 'doc' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    ajouter_(P.documents, ligne);
    activite_(P, u.nom, 'dépose un document pour le carnet « ' + titre + ' »');
    return { ok: true, id: ligne.Id };
  });
}
function docLigne_(P, id) {
  ongletDocs_(P);
  var r = lire_(P.documents).filter(function (x) { return x.Id === String(id || ''); })[0];
  if (!r) throw refus_('Document introuvable.', 'introuvable');
  return r;
}
function docFichier_(r) {
  var f;
  try { f = DriveApp.getFileById(r.Fichier); } catch (e) { f = null; }
  if (!f || f.isTrashed()) throw refus_('Le fichier « ' + r.Nom + ' » est introuvable dans Drive.', 'introuvable');
  return f;
}
/** Téléchargement d'un document : ouvert à tous ceux qui ont accès à la page du week-end. */
function docTelecharger_(P, u, id) {
  exigerProjet_(u, P, ROLES_INV);
  var r = docLigne_(P, id), b = docFichier_(r).getBlob();
  return { ok: true, nom: r.Nom, type: b.getContentType(), contenu: Utilities.base64Encode(b.getBytes()) };
}
/** Retirer un document : son auteur, l'intervenant du créneau ou un organisateur. */
function docSupprimer_(P, u, id) {
  exigerProjet_(u, P, ROLES_INV);
  var r = docLigne_(P, id);
  var mes = (u.emails || []).concat([u.email]).map(norm_);
  if (!peutDeposer_(P, u, r.Creneau) && mes.indexOf(norm_(r.Email)) < 0) throw refus_("Seul l'auteur du document ou un organisateur peut le retirer.", 'droits');
  return verrou_(function () {
    try { DriveApp.getFileById(r.Fichier).setTrashed(true); } catch (e) { /* déjà supprimé */ }
    supprimerLignes_(P.documents, function (x) { return x.Id === r.Id; });
    activite_(P, u.nom, 'retire le document « ' + r.Nom + ' » du carnet');
    return { ok: true };
  });
}
/** Tous les documents dans un ZIP, numérotés dans l'ordre du carnet. */
function docTout_(P, u) {
  exigerProjet_(u, P, ROLES_INV);
  var carnet = carnetListe_(P), rang = {};
  carnet.forEach(function (c, i) { rang[c.id] = i; });
  var docs = docsListe_(P).filter(function (d) { return d.creneau in rang; })
    .sort(function (a, b) { return (rang[a.creneau] - rang[b.creneau]) || (a.le - b.le); });
  if (!docs.length) throw refus_('Aucun document déposé pour le moment.', 'introuvable');
  var total = 0, pris = {};
  var blobs = docs.map(function (d, i) {
    var r = docLigne_(P, d.id), f = docFichier_(r);
    total += f.getSize();
    if (total > DOC_ZIP_MAX) throw refus_('Les documents dépassent 35 Mo au total : téléchargez-les un par un.', 'donnees');
    var lib = carnet[rang[d.creneau]].titre;
    var nom = (i < 9 ? '0' : '') + (i + 1) + ' - ' + String(lib).replace(/[\\\/:*?"<>|«»]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70) + ' - ' + r.Nom;
    while (pris[nom]) nom = '_' + nom;
    pris[nom] = 1;
    return f.getBlob().setName(nom);
  });
  var zip = Utilities.zip(blobs, 'Carnet des candidats.zip');
  return { ok: true, nom: 'Carnet des candidats.zip', type: 'application/zip', contenu: Utilities.base64Encode(zip.getBytes()), nb: docs.length };
}

/* ======================= Accès ======================= */
function accesLister_(u) {
  exigerGestion_(u);
  var personnes = lire_('Acces').map(function (r) {
    var x = userFromRow_(r); delete x.email; x.actif = oui_(r.Actif); x.note = r.Note || ''; x.sig = colSignature_(r);
    x.casquettes = codesCasquettes_(x.roles); return x;
  });
  var journal = lire_('Journal').slice(-60).reverse().map(function (r) { return { ts: Number(r.Date) || 0, qui: r.Qui, action: r.Action, detail: r.Detail }; });
  // Fonctions proposées pour le Courrier e-mail (colonne Roles), dans l'ordre du tableau CASQUETTES
  var casquettes = Object.keys(CASQUETTES).map(function (c) { var k = CASQUETTES[c]; return { code: c, entite: k.e, libelle: k.s + (k.e === 'asbl' ? ' (Asbl)' : ' (Lieutenance)') }; });
  return { ok: true, personnes: personnes, journal: journal, casquettes: casquettes };
}

function accesEnregistrer_(u, p, cleOriginale) {
  exigerGestion_(u);
  if (!p || typeof p !== 'object') throw refus_('Données invalides.', 'donnees');
  var ems = emails_(p.email);
  if (!ems.length) throw refus_('Indiquez au moins une adresse e-mail.', 'donnees');
  ems.forEach(function (e) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw refus_('Adresse e-mail invalide : ' + e, 'donnees'); });
  if (ems.length > 5) throw refus_('Cinq adresses au maximum par personne.', 'donnees');
  var orig = norm_(cleOriginale);
  var inv = ROLES_INV.indexOf(p.inv) > -1 ? p.inv : '';
  var ret = ROLES_INV.indexOf(p.ret) > -1 ? p.ret : '';
  var site = p.site || {};
  var ligne = {
    Email: ems.join('; '), Nom: texte_(p.nom, 80) || ems[0], Investiture: inv,
    Actualites: site.actualites ? 'oui' : '', Lectures: site.lectures ? 'oui' : '', Newsletter: site.newsletter ? 'oui' : '',
    Gestion: p.gestion ? 'oui' : '', Actif: p.actif === false ? 'non' : 'oui', Note: texte_(p.note, 200)
  };
  return verrou_(function () {
    var rows = lire_('Acces');
    var cible = orig ? rows.filter(function (r) { return cle_(r) === orig; })[0] : null;
    if (orig && !cible) throw refus_('Cette personne n’existe plus dans la liste.', 'introuvable');
    if (cible && emails_(cible.Email).indexOf(u.email) > -1 && (!ligne.Gestion || ligne.Actif !== 'oui' || ems.indexOf(u.email) < 0)) {
      throw refus_('Vous ne pouvez pas retirer vos propres droits de gestion, ni l’adresse avec laquelle vous êtes connecté.', 'droits');
    }
    var doublon = rows.filter(function (r) { return r !== cible && emails_(r.Email).some(function (e) { return ems.indexOf(e) > -1; }); })[0];
    if (doublon) throw refus_('Une de ces adresses est déjà attribuée à ' + (doublon.Nom || cle_(doublon)) + '.', 'donnees');
    if (cible) majLigne_('Acces', function (r) { return cle_(r) === orig; }, ligne);
    else ajouter_('Acces', ligne);
    if (!ecrireColonne_('Acces', function (r) { return cle_(r) === ems[0]; }, COL_RETRAITE, ret) && ret) {
      throw refus_("La colonne « Retraite » manque dans l'onglet Acces : lancez « installer » dans le script.", 'installation');
    }
    ligne.Retraite = ret;
    // Courrier e-mail : droit d'envoi, fonctions (colonne Roles) et nom de signature. Les codes de Roles inconnus ici
    // (ex. réservés à un autre outil) sont conservés tels quels.
    if (p.courriel && typeof p.courriel === 'object') {
      var c = p.courriel, choisies = (Array.isArray(c.casquettes) ? c.casquettes : []).map(norm_).filter(function (x) { return CASQUETTES[x]; });
      var avant = cible ? String(cible.Roles || '').split(/[,;\s]+/).filter(Boolean) : [];
      var autres = avant.filter(function (x) { var n = norm_(x); return !CASQUETTES[CASQUETTES_ALIAS[n] || n]; });
      var roles = autres.concat(choisies.filter(function (x, i) { return choisies.indexOf(x) === i; })).join(', ');
      var parCle = function (r) { return cle_(r) === ems[0]; };
      colonneAssuree_('Acces', COL_ENVOIS); colonneAssuree_('Acces', 'Roles'); var colSig = colonneAssuree_('Acces', 'Signature');
      ecrireColonne_('Acces', parCle, COL_ENVOIS, c.envois ? 'oui' : '');
      ecrireColonne_('Acces', parCle, 'Roles', roles);
      ecrireColonne_('Acces', parCle, colSig, texte_(c.signature, 80));
      ligne.Envois = c.envois ? 'oui' : ''; ligne.Roles = choisies.join(', ');
    }
    journal_(u.email, cible ? 'acces.modifie' : 'acces.ajoute', resumeDroits_(ligne));
    return { ok: true };
  });
}
/** Codes de fonction reconnus dans une valeur de la colonne Roles. */
function codesCasquettes_(roles) {
  return String(roles || '').split(/[,;\s]+/).map(function (c) { c = norm_(c); return CASQUETTES_ALIAS[c] || c; }).filter(function (c, i, t) { return CASQUETTES[c] && t.indexOf(c) === i; });
}
/** Renvoie l'en-tête exact d'une colonne (comparaison sans espaces ni casse) ; la crée en fin d'onglet si elle manque. */
function colonneAssuree_(nom, entete) {
  var sh = feuille_(nom), head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  for (var i = 0; i < head.length; i++) if (String(head[i]).trim().toLowerCase() === entete.toLowerCase()) return head[i];
  sh.getRange(1, head.length + 1).setValue(entete);
  return entete;
}

function accesSupprimer_(u, cle) {
  exigerGestion_(u);
  cle = norm_(cle);
  return verrou_(function () {
    var cible = lire_('Acces').filter(function (r) { return cle_(r) === cle; })[0];
    if (!cible) return { ok: true };
    if (emails_(cible.Email).indexOf(u.email) > -1) throw refus_('Vous ne pouvez pas supprimer votre propre accès.', 'droits');
    supprimerLignes_('Acces', function (r) { return cle_(r) === cle; });
    journal_(u.email, 'acces.supprime', cible.Email);
    return { ok: true };
  });
}
function accesDeconnecter_(u, cle) {
  exigerGestion_(u);
  cle = norm_(cle);
  var cible = lire_('Acces').filter(function (r) { return cle_(r) === cle; })[0];
  if (!cible) throw refus_('Personne introuvable.', 'introuvable');
  var ems = emails_(cible.Email);
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), n = 0;
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('s:') !== 0) return;
    try { if (ems.indexOf(JSON.parse(all[k]).email) > -1) { props.deleteProperty(k); n++; } } catch (e) {}
  });
  journal_(u.email, 'acces.deconnecte', cible.Email + ' — ' + n + ' session(s) fermée(s)');
  return { ok: true, fermees: n, vous: ems.indexOf(u.email) > -1 };
}
function resumeDroits_(l) {
  var d = [];
  if (l.Investiture) d.push('investiture : ' + l.Investiture);
  if (l.Retraite) d.push('retraite : ' + l.Retraite);
  ['Actualites', 'Lectures', 'Newsletter'].forEach(function (k) { if (l[k]) d.push(k.toLowerCase()); });
  if (l.Gestion) d.push('gestion des accès');
  if (l.Envois) d.push('courrier e-mail' + (l.Roles ? ' (' + l.Roles + ')' : ''));
  return l.Email + ' — ' + (d.join(', ') || 'aucun droit') + (l.Actif !== 'oui' ? ' (désactivé)' : '');
}
function journal_(qui, action, detail) { ajouter_('Journal', { Date: String(Date.now()), Qui: qui, Action: action, Detail: detail }); }

/* ======================= Publication sur le site (admin) ======================= */
var FICHIERS_PUB = { 'actualites.json': 'actualites', 'lectures.json': 'lectures', 'newsletters.json': 'newsletter', 'calendrier.json': 'actualites' };
var ASSET_RE = /^assets\/[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(jpe?g|png|webp|gif|pdf)$/i;

function aUnDroitSite_(u) { return !!(u.site && (u.site.actualites || u.site.lectures || u.site.newsletter)); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }

function pubGithub_(u, methode, chemin, corps) {
  if (!aUnDroitSite_(u)) throw refus_("Vous n'avez pas accès à l'administration du site.", 'droits');
  methode = String(methode || 'GET').toUpperCase();
  if (methode !== 'GET' && methode !== 'PUT') throw refus_('Opération non autorisée.', 'droits');
  chemin = String(chemin || '').split('?')[0].replace(/^\/+/, '');
  if (chemin.indexOf('..') > -1) throw refus_('Fichier non autorisé.', 'droits');
  var droit = FICHIERS_PUB[chemin];
  var estAsset = ASSET_RE.test(chemin);
  if (!droit && !estAsset) throw refus_('Fichier non autorisé : ' + chemin, 'droits');
  if (methode === 'PUT' && droit && !u.site[droit]) throw refus_("Vous n'avez pas le droit de modifier cette rubrique.", 'droits');

  var token = prop_('GITHUB_TOKEN');
  if (!token) throw refus_("La publication n'est pas encore configurée (jeton GitHub manquant dans le script).", 'config');
  var repo = prop_('GITHUB_REPO') || 'NN70007/oessh_site';
  var url = 'https://api.github.com/repos/' + repo + '/contents/' + chemin.split('/').map(encodeURIComponent).join('/');
  var opts = {
    method: methode.toLowerCase(), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'oessh-espace-membres' }
  };
  var detail = '';
  if (methode === 'PUT') {
    if (!corps || typeof corps.content !== 'string') throw refus_('Contenu manquant.', 'donnees');
    if (corps.content.length > 20 * 1024 * 1024) throw refus_('Fichier trop volumineux.', 'donnees');
    if (droit) {
      var txt;
      try { txt = Utilities.newBlob(Utilities.base64Decode(corps.content.replace(/\s/g, ''))).getDataAsString('UTF-8'); JSON.parse(txt); }
      catch (e) { throw refus_('Le contenu envoyé n’est pas un fichier valide : publication refusée.', 'donnees'); }
    }
    var message = texte_(corps.message, 180) || ('Mise à jour ' + chemin);
    message += ' — par ' + u.nom;
    var payload = { message: message, content: corps.content.replace(/\s/g, '') };
    if (corps.sha) payload.sha = String(corps.sha);
    opts.contentType = 'application/json';
    opts.payload = JSON.stringify(payload);
    detail = chemin + ' — ' + message;
  }
  var res = UrlFetchApp.fetch(url, opts);
  var code = res.getResponseCode(), txtRes = res.getContentText(), data;
  try { data = JSON.parse(txtRes); } catch (e) { data = { message: txtRes }; }
  if (methode === 'PUT') journal_(u.email, code < 300 ? 'publication' : 'publication.echec', detail + (code < 300 ? '' : ' (' + code + ')'));
  return { ok: true, status: code, data: data };
}

function pubClaude_(u, corps) {
  // Rédaction assistée : éditeurs du site et utilisateurs de l'outil courrier
  if (!aUnDroitSite_(u) && !u.courrier && !u.envois) throw refus_("Vous n'avez pas accès à la rédaction assistée.", 'droits');
  var key = prop_('CLAUDE_KEY');
  if (!key) throw refus_("La rédaction assistée n'est pas encore configurée (clé Claude manquante dans le script).", 'config');
  var cache = CacheService.getScriptCache(), k = 'claude:' + u.email, n = Number(cache.get(k) || 0);
  if (n >= 80) throw refus_('Trop de demandes de rédaction cette heure-ci. Réessayez plus tard.', 'limite');
  cache.put(k, String(n + 1), 3600);
  corps = corps || {};
  var messages = (Array.isArray(corps.messages) ? corps.messages : []).filter(function (m) {
    return m && (m.role === 'user' || m.role === 'assistant') && (typeof m.content === 'string' || Array.isArray(m.content));
  }).slice(0, 20);
  if (!messages.length) throw refus_('Demande vide.', 'donnees');
  var body = { model: prop_('CLAUDE_MODEL') || 'claude-sonnet-4-6', max_tokens: Math.min(Math.max(Number(corps.max_tokens) || 2000, 1), 8000), messages: messages };
  if (typeof corps.system === 'string') body.system = corps.system.slice(0, 50000);
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify(body)
  });
  var data; try { data = JSON.parse(res.getContentText()); } catch (e) { data = { error: { message: 'Réponse illisible du service de rédaction.' } }; }
  return { ok: true, status: res.getResponseCode(), data: data };
}

/* ======================= Courrier officiel ======================= */
var SHEET_COURRIERS = 'Courriers';

function courrierSauvegarder_(u, data) {
  if (!u.courrier && !u.admin) throw refus_("Vous n'avez pas accès à l'outil de courrier.", 'droits');
  var ss = classeur_(false);
  var tab = ss.getSheetByName(SHEET_COURRIERS);
  if (!tab) {
    tab = ss.insertSheet(SHEET_COURRIERS);
    tab.appendRow(['Date', 'Email', 'Ref', 'Entite', 'Role', 'Destinataire', 'Objet', 'Corps', 'Formule', 'Salut', 'EmailAffiche', 'Lang']);
    tab.setFrozenRows(1);
    tab.getRange('A1:L1').setFontWeight('bold');
  }
  tab.appendRow([
    new Date(),
    u.email,
    texte_(data.ref,     80),
    texte_(data.entite,  30),
    texte_(data.role,    60),
    texte_(data.dest,   400),
    texte_(data.objet,  200),
    texte_(data.corps, 8000),
    texte_(data.formule, 300),
    texte_(data.salut,  100),
    texte_(data.email,  120),
    texte_(data.lang,    10) || 'fr'
  ]);
  journal_(u.email, 'courrier.sauvegarde', texte_(data.ref, 80) + ' — ' + texte_(data.objet, 80));
  return { ok: true };
}

function courrierListe_(u) {
  if (!u.courrier && !u.admin) throw refus_("Vous n'avez pas accès à l'outil de courrier.", 'droits');
  var ss = classeur_(false);
  var tab = ss.getSheetByName(SHEET_COURRIERS);
  if (!tab) return { ok: true, courriers: [] };

  var rows = tab.getDataRange().getValues();
  var idx = {};
  rows[0].forEach(function (h, i) { idx[h] = i; });

  var result = [];
  for (var r = 1; r < rows.length; r++) {
    var row = rows[r];
    if (String(row[idx['Email']]).toLowerCase() !== u.email.toLowerCase()) continue;
    result.push({
      date:    row[idx['Date']] ? Utilities.formatDate(new Date(row[idx['Date']]), Session.getScriptTimeZone(), 'dd/MM/yyyy') : '',
      ref:     String(row[idx['Ref']]          || ''),
      entite:  String(row[idx['Entite']]       || ''),
      role:    String(row[idx['Role']]         || ''),
      dest:    String(row[idx['Destinataire']] || ''),
      objet:   String(row[idx['Objet']]        || ''),
      corps:   String(row[idx['Corps']]        || ''),
      formule: String(row[idx['Formule']]      || ''),
      salut:   String(row[idx['Salut']]        || ''),
      email:   String(row[idx['EmailAffiche']] || ''),
      lang:    String(row[idx['Lang']]         || 'fr')
    });
  }
  result.reverse();
  return { ok: true, courriers: result.slice(0, 50) };
}

/* ======================= Courrier e-mail ======================= */
/* Envoi de courriels personnalisés aux groupes du fichier des membres.
   Tout part de l'adresse commune CONFIG.ENVOI_ALIAS (alias du compte qui exécute le script) ;
   le nom affiché et l'adresse « Répondre à » dépendent de la casquette choisie par l'auteur.
   Un courriel par ligne du fichier des membres, même quand deux personnes partagent une adresse. */

var CASQUETTES = {
  lieutenant:                  { e: 'lt',   t: 'Le Lieutenant',                     s: 'Lieutenant',                     r: 'lieutenant@oessh.lu' },
  chancelier:                  { e: 'lt',   t: 'Le Chancelier',                     s: 'Chancelier',                     r: 'chancelier@oessh.lu' },
  tresorier:                   { e: 'lt',   t: 'Le Trésorier',                      s: 'Trésorier',                      r: 'tresorier@oessh.lu' },
  secretaire:                  { e: 'lt',   t: 'Le Secrétaire',                     s: 'Secrétaire',                     r: 'secretariat@oessh.lu' },
  secretaire_adjoint:          { e: 'lt',   t: 'Le Secrétaire adjoint',             s: 'Secrétaire adjoint',             r: 'secretaire.adjoint@oessh.lu' },
  ceremoniaire_laic:           { e: 'lt',   t: 'Le Cérémoniaire laïc',              s: 'Cérémoniaire laïc',              r: 'ceremoniaire.laic@oessh.lu' },
  ceremoniaire_ecclesiastique: { e: 'lt',   t: 'Le Cérémoniaire ecclésiastique',    s: 'Cérémoniaire ecclésiastique',    r: 'ceremoniaire.ecclesiastique@oessh.lu' },
  resp_informatique:           { e: 'lt',   t: 'Le Responsable de l’informatique',  s: 'Responsable de l’informatique',  r: 'webadmin@oessh.lu' },
  resp_communication:          { e: 'lt',   t: 'La Responsable de la communication', s: 'Responsable de la communication', r: 'communication@oessh.lu' },
  conseiller:                  { e: 'lt',   t: 'Le Conseiller',                     s: 'Conseiller',                     r: '' },
  president_asbl:              { e: 'asbl', t: 'Le Président',                      s: 'Président',                      r: 'president@oessh.lu' },
  vice_president_asbl:         { e: 'asbl', t: 'Le Vice-Président',                 s: 'Vice-Président',                 r: 'vice-president@oessh.lu' },
  secretaire_asbl:             { e: 'asbl', t: 'Le Secrétaire',                     s: 'Secrétaire',                     r: 'secretariat.asbl@oessh.lu' },
  tresorier_asbl:              { e: 'asbl', t: 'Le Trésorier',                      s: 'Trésorier',                      r: 'tresorier@oessh.lu' },
  administrateur_asbl:         { e: 'asbl', t: 'L’Administrateur',                  s: 'Administrateur',                 r: '' },
  administratrice_asbl:        { e: 'asbl', t: 'L’Administratrice',                 s: 'Administratrice',                r: '' }
};
// Codes déjà utilisés par l'outil Courrier papier (colonne Roles) : même casquette.
var CASQUETTES_ALIAS = { ceremoniaire_eccl: 'ceremoniaire_ecclesiastique' };
var ENTITES = { lt: 'Lieutenance pour le Luxembourg', asbl: 'Lieutenance pour le Luxembourg Asbl' };
// Nom affiché comme expéditeur : « Le Secrétaire - Ordre…, Lieutenance pour le Luxembourg » ;
// pour l'Asbl : « Prénom Nom - » suivi de sa dénomination officielle.
var EXPEDITEURS = { lt: 'Ordre Équestre du Saint-Sépulcre de Jérusalem, Lieutenance pour le Luxembourg', asbl: 'Ordre Équestre du Saint-Sépulcre de Jérusalem, Lieutenance pour le Luxembourg, a.s.b.l.' };

var GROUPES_ENVOI = [
  { id: 'lt',           nom: 'Lieutenance',                 f: function (m) { return m.groupe === 'lt'; } },
  { id: 'candidats',    nom: 'Candidats',                   f: function (m) { return m.groupe === 'candidat'; } },
  { id: 'asbl',         nom: 'Asbl',                        f: function (m) { return m.groupe === 'asbl'; } },
  { id: 'cognati',      nom: 'Cognati',                     f: function (m) { return m.groupe === 'cognati'; } },
  { id: 'malte',        nom: 'Ordre de Malte',              f: function (m) { return m.groupe === 'malte'; } },
  { id: 'conseil_lt',   nom: 'Conseil de la Lieutenance',   f: function (m) { return m.conseilLt; } },
  { id: 'conseil_asbl', nom: 'Conseil de l’Asbl',           f: function (m) { return m.conseilAsbl; } }
];

function journalEnvoi_(obj) {
  var ss = classeur_(false);
  var head = ONGLETS.JournalEnvois, sh = ss.getSheetByName('JournalEnvois');
  if (!sh) {
    sh = ss.insertSheet('JournalEnvois');
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
  } else {
    // Colonnes ajoutées après coup (PJ, puis Id, RepondreA, Destinataires) : en-têtes complétés à leur place
    var actuel = sh.getRange(1, 1, 1, head.length).getValues()[0];
    head.forEach(function (h, j) { if (actuel[j] !== h) sh.getRange(1, j + 1).setValue(h); });
  }
  ajouter_('JournalEnvois', obj);
}
function exigerEnvois_(u) { if (!u.envois && !u.admin) throw refus_("Vous n'avez pas accès au Courrier e-mail.", 'droits'); }

/** Casquettes de la personne connectée, lues dans la colonne Roles (codes séparés par des virgules). */
function casquettesDe_(u) {
  var codes = String(u.roles || '').split(/[,;\s]+/).map(function (c) { c = norm_(c); return CASQUETTES_ALIAS[c] || c; }).filter(function (c) { return CASQUETTES[c]; });
  return codes.filter(function (c, i) { return codes.indexOf(c) === i; }).map(function (c) {
    var k = CASQUETTES[c];
    return { code: c, entite: k.e, titre: k.t, signature: k.s, ligneFonction: ligneFonction_(k), ligneOrdre: ligneOrdre_(k), entiteNom: ENTITES[k.e], expediteur: (k.e === 'asbl' ? (u.signature || u.nom) : k.t) + ' - ' + EXPEDITEURS[k.e], repondreA: repondreA_(u, c) };
  });
}
/** Ligne de fonction de la signature (modèle du Lieutenant) : « Secrétaire pour le Luxembourg » ; pour l'Asbl : « Secrétaire ». */
function ligneFonction_(k) { return k.e === 'asbl' ? k.s : k.s + ' pour le Luxembourg'; }
/** Ligne sous la fonction : rattachement à l'Ordre (Lieutenance) ou dénomination officielle (Asbl). */
function ligneOrdre_(k) { return k.e === 'asbl' ? EXPEDITEURS.asbl : 'de l’Ordre Équestre du Saint-Sépulcre de Jérusalem (OESSH)'; }
/** Adresse « Répondre à » : adresse de fonction ; pour un conseiller ou un administrateur, son adresse @oessh.lu nominative. */
function repondreA_(u, code) {
  var k = CASQUETTES[code];
  if (k.r) return k.r;
  var fonctions = Object.keys(CASQUETTES).map(function (c) { return CASQUETTES[c].r; });
  var perso = (u.emails || []).filter(function (e) { return /@oessh\.lu$/.test(e) && fonctions.indexOf(e) < 0 && e !== CONFIG.ENVOI_ALIAS; })[0];
  return perso || (u.emails || [])[0] || u.email;
}

/** Lit le fichier des membres. Colonnes repérées par leur titre (accents, espaces et retours à la ligne ignorés) ;
    les deux premières colonnes (sans titre stable) donnent le groupe principal et le sous-groupe. */
function lireMembres_() {
  var id = prop_('MEMBRES_SHEET_ID') || CONFIG.MEMBRES_SHEET_ID;
  var sh = SpreadsheetApp.openById(id).getSheets()[0];
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return [];
  var cle = function (h) { return String(h || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z]/g, '').toUpperCase(); };
  var col = {};
  vals[0].forEach(function (h, j) { var k = cle(h); if (k && !(k in col)) col[k] = j; });
  var v = function (row, k) { return k in col ? String(row[col[k]] == null ? '' : row[col[k]]).trim() : ''; };
  var out = [], vus = {};
  vals.slice(1).forEach(function (row) {
    var nom = v(row, 'NOM');
    if (!nom) return;
    // « Défunt » ou « Décédé(e) » dans la 1re ou la 2e colonne : la personne n'est plus proposée à l'envoi.
    if (/d[ée]funt|d[ée]c[ée]d/i.test(String(row[0] || '') + ' ' + String(row[1] || ''))) return;
    var m = {
      groupe: norm_(row[0]), sousGroupe: String(row[1] || '').trim(),
      conseilLt: oui_(v(row, 'CONSEILLT')), conseilAsbl: oui_(v(row, 'CONSEILASBL')),
      nom: nom, prenom: v(row, 'PRENOMUSUEL'), civilite: v(row, 'CIVILITE'), titre: v(row, 'TITRE'),
      email: norm_(v(row, 'COURRIEL')),
      fonction: v(row, 'FONCTION')   // colonne facultative « Fonction » : Chancelier, Lieutenant d'honneur… (préséance)
    };
    var base = hash_(norm_(m.nom) + '|' + norm_(m.prenom) + '|' + m.email).slice(0, 12), id2 = base, n = 2;
    while (vus[id2]) id2 = base + '-' + (n++);
    vus[id2] = 1;
    m.id = id2;
    m.appel = appel_(m);
    m.politesse = politesse_(m.appel);
    out.push(m);
  });
  return out;
}

/** Formule d'appel selon la charte : clergé et dignitaires d'abord, puis Confrère / Consœur pour les membres de l'Ordre. */
function appel_(m) {
  var civ = norm_(m.civilite), titre = norm_(m.titre);
  if (civ.indexOf('éminence') > -1) return 'Éminence,';
  if (civ.indexOf('monseigneur') > -1) return 'Monseigneur,';
  if (civ.indexOf('abbé') > -1) return 'Monsieur l’Abbé,';
  if (titre.indexOf('son excellence') === 0) return 'Excellence,';
  var femme = civ === 'madame' || civ === 'frau' || civ === 'mme';
  var membreOrdre = m.groupe === 'lt' || m.groupe === 'cognati';
  if (membreOrdre) return femme ? 'Chère Consœur,' : 'Cher Confrère,';
  return femme ? 'Madame,' : 'Monsieur,';
}

/** Formule de politesse finale, liée à la formule d'appel (charte, § 6). */
function politesse_(appel) {
  switch (appel) {
    case 'Éminence,': return 'Je vous prie d’agréer, Éminence, l’expression de mon profond respect.';
    case 'Monseigneur,': return 'Je vous prie d’agréer, Monseigneur, l’expression de mon profond respect.';
    case 'Monsieur l’Abbé,': return 'Je vous prie d’agréer, Monsieur l’Abbé, l’expression de mes sentiments respectueux.';
    case 'Excellence,': return 'Je vous prie d’agréer, Excellence, l’expression de ma haute et respectueuse considération.';
    case 'Cher Confrère,': case 'Chère Consœur,': return 'Avec mes sentiments fraternels et chevaleresques.';
    case 'Madame,': return 'Je vous prie d’agréer, Madame, l’expression de mes sentiments distingués.';
    default: return 'Je vous prie d’agréer, Monsieur, l’expression de mes sentiments distingués.';
  }
}

function mailCharger_(u) {
  exigerEnvois_(u);
  nettoyerPJ_();
  entretienLeger_();
  var membres = lireMembres_();
  var groupes = GROUPES_ENVOI.map(function (g) {
    return { id: g.id, nom: g.nom, ids: membres.filter(g.f).map(function (m) { return m.id; }) };
  });
  var historique = [];
  try {
    var index = suiviActif_() ? indexReponses_() : {};
    var stats = statsInscriptions_();
    historique = lire_('JournalEnvois').slice(-30).reverse().map(function (r) {
      var h = { ts: Number(r.Date) || 0, qui: r.Qui, casquette: r.Casquette, objet: r.Objet, groupes: r.Groupes, nb: Number(r.Nb) || 0, erreurs: r.Erreurs, type: r.Type };
      // Suivi des réponses : visible par l'auteur de l'envoi et par l'administrateur
      if (r.Id && r.Type === 'envoi' && peutVoirReponses_(u, r)) {
        h.id = r.Id;
        h.reponses = (index[r.Id] || []).length;
        h.expire = h.ts ? h.ts + joursMs_(CONFIG.REPONSES_JOURS) : 0;
        h.efface = !!h.expire && Date.now() > h.expire;
        h.repondreA = r.RepondreA || '';
        var evt = evtDeLigne_(r);
        if (evt) { h.evenement = evt; h.insc = stats[r.Id] || { total: h.nb, oui: 0, personnes: 0, non: 0, sans: h.nb, couverts: 0 }; h.insc.repas = !!evt.repas; h.insc.heberg = !!evt.hebergement; }
      }
      return h;
    });
  } catch (e) { historique = []; }
  return {
    ok: true,
    casquettes: casquettesDe_(u),
    groupes: groupes,
    membres: membres.map(function (m) {
      return { id: m.id, nom: m.nom, prenom: m.prenom, appel: m.appel, politesse: m.politesse, groupe: m.groupe, sousGroupe: m.sousGroupe, sansCourriel: !m.email, feminin: feminin_(m), titre: m.titre, conseilLt: m.conseilLt, fonction: m.fonction };   // titre et conseilLt : préséance (page Placement et procession)
    }),
    historique: historique,
    adresses: adressesReponse_(u),
    signataire: u.signature || u.nom,
    version: CONFIG.VERSION,
    suivi: suiviActif_(),
    quota: MailApp.getRemainingDailyQuota(),
    essaiA: u.email
  };
}

/** Adresses personnelles de l'auteur, proposées en « Répondre à » à la place de l'adresse de fonction. */
function adressesReponse_(u) {
  var out = [];
  (u.emails || []).concat([u.email]).forEach(function (e) { e = norm_(e); if (e && e !== norm_(CONFIG.ENVOI_ALIAS) && out.indexOf(e) < 0) out.push(e); });
  return out;
}

/** Vérifie et normalise le courriel demandé ; refuse les textes inachevés. */
function preparerMail_(u, req) {
  var casq = casquettesDe_(u).filter(function (c) { return c.code === norm_(req.casquette); })[0];
  if (!casq) throw refus_('Choisissez une fonction au nom de laquelle vous écrivez.', 'donnees');
  var objet = texte_(req.objet, 200), corps = String(req.corps == null ? '' : req.corps).replace(/\r\n?/g, '\n').slice(0, 20000).trim();
  if (!objet) throw refus_('Indiquez un objet.', 'donnees');
  if (!corps) throw refus_('Le message est vide.', 'donnees');
  var reste = (objet + '\n' + corps).match(/\[[^\]\n]{0,60}\]/);
  if (reste) throw refus_('Le texte contient encore « ' + reste[0] + ' » : complétez-le avant d’envoyer.', 'donnees');
  if (/[–—]/.test(objet + corps)) throw refus_('Le texte contient un tiret long (— ou –) : la charte n’admet que le tiret court (-).', 'donnees');
  // Adresse de réponse : celle de la fonction, ou l'une des adresses de l'auteur
  var rep = norm_(req.repondreA);
  if (rep && rep !== norm_(casq.repondreA)) {
    if (adressesReponse_(u).indexOf(rep) < 0) throw refus_('Cette adresse de réponse ne vous est pas attribuée.', 'donnees');
    casq.repondreA = rep;
  }
  var pj = piecesJointes_(u, req.pieces);
  var evt = evenementDe_(req.evenement);
  // Texte propre à chaque destinataire ({perso}) : une ligne « Prénom NOM : texte » par personne
  var perso = String(req.perso || '').split('\n').map(function (l) { var k = l.indexOf(':'); return k > 0 ? { nom: l.slice(0, k).trim(), texte: l.slice(k + 1).trim() } : null; })
    .filter(function (p) { return p && p.nom && p.texte; }).slice(0, 200);
  if (corps.indexOf('{perso}') > -1 && !perso.length) throw refus_('Le message contient {perso} : indiquez le texte de chaque destinataire (« Prénom NOM : texte »).', 'donnees');
  return { casq: casq, objet: objet, corps: corps, pj: pj, evt: evt, perso: perso,
    empreinte: hash_(casq.code + '|' + casq.repondreA + '|' + objet + '|' + corps + '|' + pj.ids.join(',') + '|' + (evt ? JSON.stringify(evt) : '') + '|' + JSON.stringify(perso)).slice(0, 24) };
}
/** Texte {perso} d'un destinataire, cherché par son nom (casse, accents et ordre des mots ignorés). */
function persoDe_(P, m) {
  var nc = (m.prenom ? m.prenom + ' ' : '') + m.nom;
  var p = (P.perso || []).filter(function (x) { return memeNom_(x.nom, nc); })[0];
  return p ? p.texte : null;
}

var APPEL_ECRIT = /^\s*(Cher|Chère|Chers|Chères|Madame|Monsieur|Mesdames|Messieurs|Mademoiselle|Excellence|Éminence|Monseigneur|Mon Père|Révérend|Bonjour|Bonsoir|Liebe|Lieber|Sehr geehrte|Dear)\b/i;
/** Vrai pour une femme, d'après la civilité du fichier des membres (à défaut, la formule d'appel). */
function feminin_(m) { return /^(madame|mme|mademoiselle|mlle|frau|mrs|ms|dame|sœur|soeur)\b/.test(norm_(m.civilite)) || /^(madame|chère)\b/i.test(String(m.appel || '')); }
function personnaliser_(texte, m) {
  var t = texte;
  // Formule d'appel ajoutée en tête seulement si le texte n'a ni {appel} ni sa propre formule (« Cher Carlo, », « {Cher} {prenom}, »…).
  var avecAppel = t.indexOf('{appel}') > -1 || APPEL_ECRIT.test(t) || /^\s*\{Cher\}/.test(t);
  var f = feminin_(m);
  t = t.replace(/\{appel\}/g, m.appel).replace(/\{politesse\}/g, m.politesse || politesse_(m.appel)).replace(/\{prenom\}/g, m.prenom || '').replace(/\{nom\}/g, m.nom || '')
    .replace(/\{Cher\}/g, f ? 'Chère' : 'Cher').replace(/\{cher\}/g, f ? 'chère' : 'cher');
  return avecAppel ? t : m.appel + '\n\n' + t;
}

/** Début du dernier paragraphe s'il s'agit d'une formule finale écrite à la main, sinon -1. */
var FORMULE_FINALE = /^(Je vous prie|Veuillez|Recevez|Avec mes|Avec l’expression|Avec l'expression|Bien à vous|Bien cordialement|Fraternellement|Unis dans la prière)/;
function coupeFormule_(corps) {
  var k = corps.lastIndexOf('\n\n');
  return k > 0 && FORMULE_FINALE.test(corps.slice(k + 2).trim()) ? k + 2 : -1;
}

function composerMail_(u, P, m, lien) {
  var pt = persoDe_(P, m);
  var corps = personnaliser_(P.corps.replace(/\{perso\}/g, pt == null ? '(texte personnalisé de ' + ((m.prenom ? m.prenom + ' ' : '') + m.nom) + ')' : pt), m);
  var OESSH = P.casq.ligneOrdre;
  var signataire = u.signature || u.nom;
  var signature = [signataire, P.casq.ligneFonction, OESSH, P.casq.repondreA];
  var pied = P.suivi ? PIED_SUIVI : 'Pour répondre, utilisez simplement « Répondre » : votre message parviendra directement à son auteur.';
  var esc0 = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var invit = P.evt && lien ? blocInvitation_(P.evt, lien, esc0) : null;
  // L'encadré d'invitation se place avant la formule de politesse quand elle termine le message
  var pol = m.politesse || politesse_(m.appel), coupe = invit ? corps.lastIndexOf(pol) : -1;
  if (invit && coupe <= 0) coupe = coupeFormule_(corps);   // formule finale écrite à la main (« Je vous prie d'agréer, chère candidate… »)
  var avantPol = coupe > 0 ? corps.slice(0, coupe).trim() : corps, apresPol = coupe > 0 ? corps.slice(coupe).trim() : '';
  var texte = texteBrut_(avantPol) + (invit ? invit.texte : '') + (apresPol ? '\n\n' + texteBrut_(apresPol) : '') + '\n\n' + signature.join('\n') + '\n\n-- \n' + pied;
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var img = CONFIG.IMAGES_MAIL, lt = P.casq.entite !== 'asbl';
  var paras = corpsHtml_(avantPol, esc) + (invit ? invit.html : '') + (apresPol ? corpsHtml_(apresPol, esc) : '');
  // En-tête : armoiries (Lieutenance) ou croix de Jérusalem (Asbl), puis l'Ordre et l'entité.
  var embleme = lt ? '<img src="' + img + 'entete-lieutenance.png" width="44" height="56" alt="" class="oe-img" style="display:block;border:0">'
                   : '<img src="' + img + 'entete-asbl.png" width="60" height="56" alt="" class="oe-img" style="display:block;border:0">';
  // Signature : croix rouge devant le nom pour la Lieutenance, sans croix pour l'Asbl.
  var croix = lt ? '<img src="' + img + 'croix-signature.png" width="16" height="15" alt="" style="vertical-align:-2px;margin-right:6px;border:0">' : '';
  var styleMobile = '<style>@media only screen and (max-width:480px){' +
    '.oe-fond{padding:12px 6px !important}.oe-tete{padding:16px 18px 14px !important}.oe-pad{padding-left:18px !important;padding-right:18px !important}' +
    '.oe-emb{padding-right:14px !important}.oe-img{width:' + (lt ? 66 : 90) + 'px !important;height:84px !important}' +
    '.oe-l1,.oe-l2{font-size:16px !important}}</style>';
  var html = styleMobile +
    '<div class="oe-fond" style="background:#f7f4ee;padding:24px 12px;font-family:Georgia,\'Times New Roman\',serif;color:#1a1a1a">' +
    '<div style="max-width:640px;margin:0 auto;background:#ffffff;border-top:4px solid #b10103">' +
    '<div class="oe-tete" style="padding:16px 28px 14px;border-bottom:1px solid #b08a4f">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>' +
    '<td class="oe-emb" style="padding-right:18px;vertical-align:middle">' + embleme + '</td>' +
    '<td style="vertical-align:middle;font-family:Georgia,\'Times New Roman\',serif">' +
    '<div class="oe-l1" style="font-size:18px;color:#8a0102">Ordre Équestre du Saint-Sépulcre de Jérusalem</div>' +
    '<div class="oe-l2" style="font-size:18px;margin-top:2px;color:#1a1a1a">' + esc(P.casq.entiteNom) + '</div></td></tr></table></div>' +
    '<div class="oe-pad" style="padding:22px 28px 8px;font-size:16px;line-height:1.55">' + paras + '</div>' +
    '<div class="oe-pad" style="padding:6px 28px 24px;font-size:15px;line-height:1.45">' +
    '<div>' + croix + '<strong style="font-weight:bold">' + esc(signataire) + '</strong></div>' +
    '<div>' + esc(P.casq.ligneFonction) + '<br>' + esc(OESSH) + '<br>' +
    '<a href="mailto:' + esc(P.casq.repondreA) + '" style="color:#8a0102;text-decoration:underline">' + esc(P.casq.repondreA) + '</a></div></div>' +
    '<div style="padding:12px 28px;background:#faf7f0;font-size:12px;color:#6e6e6e;font-family:Arial,sans-serif">' + esc(pied) + '</div>' +
    '</div></div>';
  return { texte: texte, html: html };
}

/** Mise en forme légère du message : lignes commençant par « - » ou « • » = liste à puces, **texte** = gras. */
function corpsHtml_(corps, esc) {
  var gras = function (t) { return esc(t).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>'); };
  return corps.split(/\n{2,}/).map(function (bloc) {
    var out = '', para = [], liste = [];
    var finPara = function () { if (para.length) { out += '<p style="margin:0 0 14px">' + para.map(gras).join('<br>') + '</p>'; para = []; } };
    var finListe = function () { if (liste.length) { out += '<ul style="margin:0 0 14px;padding-left:24px">' + liste.map(function (l) { return '<li style="margin:0 0 6px">' + gras(l) + '</li>'; }).join('') + '</ul>'; liste = []; } };
    bloc.split('\n').forEach(function (l) {
      var m = l.match(/^\s*[-•]\s+(.*)$/);
      if (m) { finPara(); liste.push(m[1]); } else { finListe(); para.push(l); }
    });
    finPara(); finListe();
    return out;
  }).join('');
}
/** Version texte (messageries sans HTML) : gras retiré, puces « • ». */
function texteBrut_(corps) { return corps.replace(/\*\*([^*\n]+?)\*\*/g, '$1').replace(/^(\s*)[-•]\s+/gm, '$1• '); }

function expedier_(P, to, contenu, objet) {
  GmailApp.sendEmail(to, objet, contenu.texte, {
    from: CONFIG.ENVOI_ALIAS,
    name: P.casq.expediteur,
    // Avec le suivi des réponses : l'adresse de l'auteur ET l'adresse de collecte propre à cet envoi
    replyTo: P.suivi ? P.casq.repondreA + ', ' + P.suivi : P.casq.repondreA,
    htmlBody: contenu.html,
    attachments: P.pj.blobs
  });
}
function verifierAlias_() {
  var alias = [];
  try { alias = GmailApp.getAliases().map(norm_); } catch (e) { alias = []; }
  if (alias.indexOf(norm_(CONFIG.ENVOI_ALIAS)) < 0) throw refus_("L'adresse d'envoi " + CONFIG.ENVOI_ALIAS + " n'est pas configurée sur le compte du script (Gmail > « Envoyer en tant que »).", 'config');
}

/** Envoi d'essai à l'auteur, obligatoire avant l'envoi réel du même texte. */
function mailEssai_(u, req) {
  exigerEnvois_(u);
  var P = preparerMail_(u, req);
  verifierAlias_();
  var membres = lireMembres_().concat(externes_(req.externes));
  var modele = membres.filter(function (m) { return m.id === String(req.apercu || ''); })[0] ||
    { nom: '', prenom: '', appel: 'Cher Confrère,', groupe: 'lt' };
  P.suivi = adresseSuivi_('essai');   // l'essai montre exactement ce que recevront les destinataires
  var c = composerMail_(u, P, modele, P.evt ? URL_INSCRIPTION + '?t=essai' : '');
  expedier_(P, u.email, c, '[ESSAI] ' + P.objet);
  CacheService.getScriptCache().put('essai:' + u.email + ':' + P.empreinte, '1', 6 * 3600);
  journalEnvoi_({ Date: String(Date.now()), Qui: u.email, Casquette: P.casq.code, Objet: P.objet, Groupes: 'essai', Nb: '1', Erreurs: '', Type: 'essai', PJ: P.pj.noms.join(', ') });
  return { ok: true, envoyeA: u.email, empreinte: P.empreinte };
}

/** Envoi réel : un courriel par destinataire, jamais de liste visible. */
function mailEnvoyer_(u, req) {
  exigerEnvois_(u);
  var P = preparerMail_(u, req);
  var ids = (Array.isArray(req.ids) ? req.ids : []).map(String);
  var membres = lireMembres_().concat(externes_(req.externes));   // + personnes hors liste saisies à la main
  var cibles = membres.filter(function (m) { return ids.indexOf(m.id) > -1; });
  if (!cibles.length) throw refus_('Aucun destinataire sélectionné.', 'donnees');
  // Essai obligatoire, sauf pour une seule personne sans pièce jointe : l'aperçu montre alors exactement ce qu'elle reçoit.
  if (!essaiFacultatif_(cibles, P) && !CacheService.getScriptCache().get('essai:' + u.email + ':' + P.empreinte)) {
    throw refus_('Faites d’abord un envoi d’essai de ce texte exact : il a changé depuis le dernier essai.', 'essai');
  }
  var copie = adressesCopie_(req.copie);
  verifierAlias_();
  if (cibles.length > CONFIG.ENVOI_MAX) throw refus_('Trop de destinataires en une fois (' + cibles.length + ', maximum ' + CONFIG.ENVOI_MAX + ').', 'donnees');
  var avec = cibles.filter(function (m) { return m.email; });
  if (P.corps.indexOf('{perso}') > -1) {
    var manque = avec.filter(function (m) { return persoDe_(P, m) == null; }).map(function (m) { return (m.prenom ? m.prenom + ' ' : '') + m.nom; });
    if (manque.length) throw refus_('Texte personnalisé {perso} manquant pour : ' + manque.join(', ') + '.', 'donnees');
  }
  if (avec.length > MailApp.getRemainingDailyQuota()) throw refus_('Le quota d’envoi du jour est insuffisant. Réessayez demain.', 'limite');
  var envoiId = 'e' + Date.now().toString(36);
  P.suivi = adresseSuivi_(envoiId);
  // Événement : une ligne d'inscription par destinataire, créée avant l'envoi pour que les liens fonctionnent aussitôt
  if (P.evt) creerInscriptions_(envoiId, avec);
  var envoyes = 0, erreurs = [], recus = [];
  avec.forEach(function (m) {
    try { expedier_(P, m.email, composerMail_(u, P, m, P.evt ? URL_INSCRIPTION + '?t=' + jetonInsc_(envoiId, m.id) : ''), P.objet); envoyes++; recus.push([(m.prenom ? m.prenom + ' ' : '') + m.nom, m.email]); }
    catch (e) { erreurs.push((m.prenom ? m.prenom + ' ' : '') + m.nom); }
  });
  // Pièces jointes envoyées à tous : plus utiles, mises à la corbeille de Drive (gardées en cas d'échec, pour renvoyer).
  var pjSupprimees = !erreurs.length && P.pj.ids.length ? corbeillePJ_(P.pj.ids) : false;
  var sans = cibles.filter(function (m) { return !m.email; }).map(function (m) { return (m.prenom ? m.prenom + ' ' : '') + m.nom; });
  var copieOk = envoyes && copie.length ? envoyerCopie_(u, P, recus, avec, copie) : [];
  var groupesTxt = texte_(Array.isArray(req.groupes) ? req.groupes.join(', ') : req.groupes, 200);
  journalEnvoi_({ Date: String(Date.now()), Qui: u.email, Casquette: P.casq.code, Objet: P.objet, Groupes: groupesTxt, Nb: String(envoyes), Erreurs: erreurs.join(', '), Type: 'envoi', PJ: P.pj.noms.join(', '),
    Id: P.suivi || P.evt ? envoiId : '', RepondreA: P.casq.repondreA, Destinataires: P.suivi || P.evt ? JSON.stringify(recus) : '',
    Evenement: P.evt ? JSON.stringify(P.evt) : '', Copie: copieOk.join(', ') });
  journal_(u.email, 'mail.envoi', P.objet + ' - ' + envoyes + ' destinataire(s)' + (erreurs.length ? ', ' + erreurs.length + ' erreur(s)' : '') + (copieOk.length ? ', copie à ' + copieOk.join(', ') : ''));
  return { ok: true, envoyes: envoyes, erreurs: erreurs, sansCourriel: sans, pjSupprimees: pjSupprimees, copie: copieOk, copieEchec: copie.filter(function (a) { return copieOk.indexOf(a) < 0; }) };
}

/** Une seule personne (avec adresse) et aucune pièce jointe : l'essai n'est pas exigé. */
function essaiFacultatif_(cibles, P) { return cibles.length === 1 && !!cibles[0].email && !P.pj.ids.length; }

/** Personnes hors liste (absentes du fichier des membres) : nom, adresse et formule d'appel saisis dans la page.
    Identifiant « x… » choisi par la page ; la formule d'appel doit être l'une de celles de la charte. Jamais enregistrées ailleurs que dans le journal de l'envoi. */
var APPELS_HORS_LISTE = ['Monsieur,', 'Madame,', 'Cher Confrère,', 'Chère Consœur,', 'Monsieur l’Abbé,', 'Monseigneur,', 'Excellence,', 'Éminence,'];
function externes_(v) {
  var out = [], vus = {};
  (Array.isArray(v) ? v : []).slice(0, 50).forEach(function (x) {
    x = x || {};
    var id = String(x.id || ''), email = norm_(x.email), nom = texte_(x.nom, 80), prenom = texte_(x.prenom, 80), appel = String(x.appel || '');
    if (!/^x[a-z0-9]{4,16}$/.test(id) || vus[id]) return;
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) throw refus_('Adresse invalide pour la personne hors liste : ' + (email || '(vide)') + '.', 'donnees');
    if (!nom) throw refus_('Indiquez le nom de la personne hors liste (' + email + ').', 'donnees');
    if (APPELS_HORS_LISTE.indexOf(appel) < 0) throw refus_('Formule d’appel inconnue pour ' + email + '.', 'donnees');
    vus[id] = 1;
    out.push({ id: id, externe: true, nom: nom, prenom: prenom, email: email, appel: appel, politesse: politesse_(appel), civilite: '', titre: '', groupe: 'hors liste', sousGroupe: '' });
  });
  return out;
}

/** Adresses « Copie à » : 5 au plus, valides, sans doublon. */
function adressesCopie_(v) {
  var l = (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map(norm_).filter(Boolean), out = [];
  l.forEach(function (a) {
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(a)) throw refus_('Adresse en copie invalide : ' + a, 'donnees');
    if (out.indexOf(a) < 0) out.push(a);
  });
  if (out.length > 5) throw refus_('Cinq adresses au plus en copie.', 'donnees');
  return out;
}

/** Copie pour information : un seul courriel par adresse, sans boutons de réponse (un clic inscrirait le destinataire à sa place). */
function envoyerCopie_(u, P, recus, avec, copie) {
  var seul = recus.length === 1 ? avec.filter(function (m) { return norm_(m.email) === norm_(recus[0][1]); })[0] : null;
  var modele = seul || { nom: '', prenom: '', appel: 'Cher Confrère,', groupe: 'lt' };
  var c = composerMail_(u, P, modele, '');
  var qui = recus.length === 1 ? recus[0][0] + ' (' + recus[0][1] + ')' : recus.length + ' destinataires';
  var info = 'Copie pour information de l’e-mail envoyé à ' + qui + '.' +
    (P.evt ? ' L’invitation « ' + P.evt.titre + ' » et ses boutons de réponse personnels ont été retirés de cette copie.' : '');
  var esc = function (x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  c.texte = info + '\n\n' + c.texte;
  c.html = '<div style="max-width:640px;margin:0 auto 10px;padding:10px 14px;background:#fff8e6;border:1px solid #b08a4f;font:14px Arial,sans-serif;color:#5a4a2a">' + esc(info) + '</div>' + c.html;
  var ok = [];
  copie.forEach(function (a) { try { expedier_(P, a, c, '[Copie] ' + P.objet); ok.push(a); } catch (e) { /* signalé dans copieEchec */ } });
  return ok;
}

/* ======================= Courrier e-mail : suivi des réponses ======================= */
/* Chaque courriel porte deux adresses « Répondre à » : celle de l'auteur (alias de sa fonction) et une adresse
   de collecte propre à l'envoi, reponses+<id>@oessh.lu (alias du compte du script). Les copies reçues sont
   rangées sous l'étiquette « Réponses courrier », sorties de la boîte de réception, puis mises à la corbeille
   après CONFIG.REPONSES_JOURS jours (six mois). Actif seulement si la propriété du script REPONSES_ALIAS est renseignée. */
var PIED_SUIVI = 'Pour répondre, utilisez simplement « Répondre » en conservant les deux adresses proposées : votre message parviendra à son auteur et sera bien suivi.';

function aliasReponses_() { var a = norm_(prop_('REPONSES_ALIAS')); return /^[^\s@+]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : ''; }
function suiviActif_() { return !!aliasReponses_(); }
function adresseSuivi_(id) { var a = aliasReponses_(); if (!a) return ''; var p = a.split('@'); return p[0] + '+' + id + '@' + p[1]; }
function peutVoirReponses_(u, r) { return !!(u.admin || u.gestion) || (u.emails || []).concat([u.email]).map(norm_).indexOf(norm_(r.Qui)) > -1; }
function joursMs_(j) { return j * 24 * 3600 * 1000; }

/** Adresses du compte du script (principale et alias) : une copie qui leur est aussi adressée reste dans la boîte de réception. */
function adressesCompte_() {
  var out = CONFIG.ADMINS_INITIAUX[0].emails.map(norm_);
  try { GmailApp.getAliases().forEach(function (a) { out.push(norm_(a)); }); } catch (e) { /* sans alias */ }
  return out;
}
function etiquette_(nom) { return GmailApp.getUserLabelByName(nom) || GmailApp.createLabel(nom); }

/** Réponses reçues sur l'adresse de collecte, regroupées par envoi ; les range au passage. Résultat gardé 10 minutes. */
function indexReponses_(frais) {
  var cache = CacheService.getScriptCache();
  if (!frais) { var c = cache.get('rep:index'); if (c) { try { return JSON.parse(c); } catch (e) { /* recalcul */ } } }
  var alias = aliasReponses_();
  if (!alias) return {};
  var p = alias.split('@');
  var re = new RegExp(p[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\+([a-z0-9]+)@' + p[1].replace(/\./g, '\\.'), 'i');
  var tout = etiquette_(CONFIG.REPONSES_LABEL), copie = etiquette_(CONFIG.REPONSES_LABEL + '/copie');
  var miens = adressesCompte_().filter(function (a) { return a !== alias; });
  var index = {};
  GmailApp.search('{to:' + p[0] + ' deliveredto:' + p[0] + ' cc:' + p[0] + '} newer_than:' + (CONFIG.REPONSES_JOURS + 1) + 'd', 0, 500).forEach(function (t) {
    var trouve = false, garder = false;
    t.getMessages().forEach(function (msg) {
      var dest = norm_((msg.getTo() || '') + ',' + (msg.getCc() || ''));
      var m = dest.match(re);
      if (!m) return;
      trouve = true;
      // Copie aussi adressée à une adresse de ce compte (par ex. secretariat@) : c'est aussi le courrier de l'auteur, on la laisse en place.
      if (miens.some(function (a) { return dest.indexOf(a) > -1; })) garder = true;
      var id = m[1].toLowerCase();
      if (id === 'essai') return;
      (index[id] = index[id] || []).push({ m: msg.getId(), t: msg.getDate().getTime() });
    });
    if (!trouve) return;
    try {
      t.addLabel(tout);
      if (!garder) { t.addLabel(copie); if (t.isInInbox()) t.moveToArchive(); }
    } catch (e) { /* le rangement ne doit jamais bloquer le suivi */ }
  });
  try { cache.put('rep:index', JSON.stringify(index), 600); } catch (e) { /* index trop gros pour le cache */ }
  return index;
}

/** Copies de plus de CONFIG.REPONSES_JOURS jours : à la corbeille (seulement celles de l'étiquette « copie »). */
function purgerCopiesReponses_() {
  var copie = GmailApp.getUserLabelByName(CONFIG.REPONSES_LABEL + '/copie');
  if (!copie) return 0;
  var limite = Date.now() - joursMs_(CONFIG.REPONSES_JOURS), vieux = [];
  copie.getThreads(0, 500).forEach(function (t) { if (t.getLastMessageDate().getTime() < limite) vieux.push(t); });
  for (var i = 0; i < vieux.length; i += 100) GmailApp.moveThreadsToTrash(vieux.slice(i, i + 100));
  return vieux.length;
}

/** Entretien : à brancher sur un déclencheur horaire (Déclencheurs > Ajouter > entretienReponses > toutes les heures).
    Sans déclencheur, le rangement se fait à l'ouverture de la page et le ménage une fois par jour. */
function entretienReponses() {
  if (!suiviActif_()) return;
  indexReponses_(true);
  purgerCopiesReponses_();
}
function entretienLeger_() {
  if (!suiviActif_()) return;
  var cache = CacheService.getScriptCache();
  if (cache.get('rep:purge')) return;
  try { purgerCopiesReponses_(); } catch (e) { /* jamais bloquant */ }
  cache.put('rep:purge', '1', 6 * 3600);
}

/** Réponses à un envoi (auteur de l'envoi ou administrateur) : texte sans la citation, et liste de ceux qui n'ont pas répondu. */
function mailReponses_(u, req) {
  exigerEnvois_(u);
  var id = norm_(req.id);
  var r = lire_('JournalEnvois').filter(function (x) { return norm_(x.Id) === id && x.Type === 'envoi'; })[0];
  if (!id || !r) throw refus_('Envoi introuvable.', 'introuvable');
  if (!peutVoirReponses_(u, r)) throw refus_("Seul l'auteur de l'envoi peut en voir les réponses.", 'droits');
  var dest = [];
  try { dest = JSON.parse(r.Destinataires || '[]'); } catch (e) { dest = []; }
  var reponses = [];
  (indexReponses_(!!req.actualiser)[id] || []).forEach(function (x) {
    var msg;
    try { msg = GmailApp.getMessageById(x.m); } catch (e) { msg = null; }
    if (!msg || msg.isInTrash()) return;
    var de = adresseDe_(msg.getFrom());
    var d = dest.filter(function (q) { return norm_(q[1]) === de.email; })[0];
    reponses.push({ nom: d ? d[0] : (de.nom || de.email), email: de.email, ts: msg.getDate().getTime(), texte: sansCitation_(msg.getPlainBody()).slice(0, 8000) });
  });
  reponses.sort(function (a, b) { return a.ts - b.ts; });
  var ont = reponses.map(function (x) { return x.email; });
  return {
    ok: true,
    reponses: reponses,
    sansReponse: dest.filter(function (q) { return ont.indexOf(norm_(q[1])) < 0; }).map(function (q) { return q[0]; }),
    efface: Date.now() - (Number(r.Date) || 0) > joursMs_(CONFIG.REPONSES_JOURS),
    expire: (Number(r.Date) || 0) + joursMs_(CONFIG.REPONSES_JOURS),
    repondreA: r.RepondreA || ''
  };
}
function adresseDe_(s) {
  var m = String(s || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return m ? { nom: m[1].trim(), email: norm_(m[2]) } : { nom: '', email: norm_(s) };
}
/** Retire du texte d'une réponse le message d'origine cité (« Le … a écrit : », lignes « > », « De : »…). */
function sansCitation_(t) {
  var l = String(t || '').replace(/\r\n?/g, '\n').split('\n'), out = [];
  var entete = /^(le|on|am|el|il)\s.{4,400}(a écrit|wrote|schrieb|escribió|ha scritto)\s*:?\s*$/i;
  for (var i = 0; i < l.length; i++) {
    var x = l[i].trim(), bloc = x, coupe = entete.test(x);
    // L'en-tête « Le … a écrit : » tient souvent sur 2 à 4 lignes (nom et adresse longs)
    for (var k = 1; k < 4 && !coupe && /^(le|on|am|el|il)\s/i.test(x); k++) { bloc += ' ' + String(l[i + k] || '').trim(); coupe = entete.test(bloc); }
    if (coupe) break;
    if (/^-{2,}\s*(original message|message d.origine|ursprüngliche nachricht|message transféré)/i.test(x)) break;
    if (/^_{5,}$/.test(x)) break;
    if (/^(de|from|von)\s*:/i.test(x) && out.length && /^(envoyé|sent|gesendet|date)\s*:/i.test((l[i + 1] || '').trim())) break;
    if (/^>/.test(x)) continue;
    out.push(l[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ======================= Courrier e-mail : pièces jointes ======================= */
// Types acceptés, reconnus par l'extension du nom de fichier.
var PJ_TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
/** Dossier Drive où sont déposées les pièces jointes (créé au premier usage). */
function dossierPJ_() {
  var id = prop_('PJ_DOSSIER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé : on le recrée */ } }
  var d = DriveApp.createFolder('Courrier e-mail - pièces jointes');
  PropertiesService.getScriptProperties().setProperty('PJ_DOSSIER_ID', d.getId());
  return d;
}
/** Met à la corbeille les pièces jointes données (récupérables 30 jours dans la corbeille de Drive). */
function corbeillePJ_(ids) {
  var ok = true;
  ids.forEach(function (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { ok = false; } });
  return ok;
}
/** Pièces jointes déposées mais jamais envoyées : à la corbeille après CONFIG.PJ_JOURS jours. */
function nettoyerPJ_() {
  if (!prop_('PJ_DOSSIER_ID')) return;   // aucune pièce jointe encore déposée
  try {
    var limite = Date.now() - CONFIG.PJ_JOURS * 24 * 3600 * 1000, it = dossierPJ_().getFiles();
    while (it.hasNext()) { var f = it.next(); if (f.getDateCreated().getTime() < limite) f.setTrashed(true); }
  } catch (e) { /* le ménage ne doit jamais empêcher d'ouvrir la page */ }
}
/** À lancer une fois depuis l'éditeur Apps Script après la mise à jour : demande l'autorisation Google Drive et crée le dossier. */
function autoriserPiecesJointes() {
  var d = dossierPJ_();
  Logger.log('Dossier des pièces jointes : ' + d.getUrl());
}
/** Dépose un fichier envoyé par la page (contenu en base64) ; renvoie son identifiant. */
function mailJoindre_(u, req) {
  exigerEnvois_(u);
  var nom = texte_(req.nom, 150).replace(/[\\\/:*?"<>|]/g, '_');
  var ext = (nom.match(/\.([A-Za-z0-9]+)$/) || [])[1];
  var type = ext && PJ_TYPES[ext.toLowerCase()];
  if (!nom || !type) throw refus_('Type de fichier non accepté : PDF, images (JPG, PNG), Word ou Excel uniquement.', 'donnees');
  var b64 = String(req.contenu || '');
  if (!b64 || b64.length > Math.ceil(CONFIG.PJ_MAX / 3) * 4 + 8) throw refus_('Fichier trop lourd : 10 Mo au maximum.', 'donnees');
  var octets = Utilities.base64Decode(b64);
  if (!octets.length || octets.length > CONFIG.PJ_MAX) throw refus_('Fichier vide ou trop lourd : 10 Mo au maximum.', 'donnees');
  var f = dossierPJ_().createFile(Utilities.newBlob(octets, type, nom));
  f.setDescription('auteur:' + norm_(u.email));
  return { ok: true, id: f.getId(), nom: nom, taille: octets.length };
}
/** Pièces jointes d'un courriel : seulement des fichiers du dossier, déposés par la même personne, 10 Mo au total. */
function piecesJointes_(u, ids) {
  ids = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean);
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  var out = { ids: [], noms: [], blobs: [] };
  if (!ids.length) return out;
  if (ids.length > CONFIG.PJ_NB_MAX) throw refus_('Trop de pièces jointes : ' + CONFIG.PJ_NB_MAX + ' au maximum.', 'donnees');
  var dossier = dossierPJ_().getId(), mes = (u.emails || []).concat([u.email]).map(norm_), total = 0;
  ids.forEach(function (id) {
    var f;
    try { f = DriveApp.getFileById(id); } catch (e) { f = null; }
    var dansDossier = false;
    if (f) { var it = f.getParents(); while (it.hasNext()) { if (it.next().getId() === dossier) dansDossier = true; } }
    var auteur = f ? String(f.getDescription() || '').replace(/^auteur:/, '') : '';
    if (!f || f.isTrashed() || !dansDossier || mes.indexOf(auteur) < 0) throw refus_('Une pièce jointe est introuvable : retirez-la et joignez-la de nouveau.', 'donnees');
    total += f.getSize();
    out.ids.push(id); out.noms.push(f.getName()); out.blobs.push(f.getBlob());
  });
  if (total > CONFIG.PJ_MAX) throw refus_('Pièces jointes trop lourdes : 10 Mo au total au maximum.', 'donnees');
  return out;
}

/* ======================= Sauvegarde quotidienne ======================= */
/* Déclencheur quotidien (Déclencheurs > Ajouter > sauvegarderEspace > tous les jours, 2 h - 3 h) :
   copie de la feuille privée au format Excel dans le dossier Drive « Sauvegardes espace membres »,
   30 jours conservés. Les clés (propriétés du script) ne sont jamais sauvegardées. En cas d'échec, un courriel
   prévient le propriétaire du script. */
var SAUV_JOURS = 30;
function dossierSauvegardes_() {
  var id = prop_('SAUV_DOSSIER_ID');
  if (id) { try { var d0 = DriveApp.getFolderById(id); if (!d0.isTrashed()) return d0; } catch (e) { /* dossier supprimé : on le recrée */ } }
  var d = DriveApp.createFolder('Sauvegardes espace membres');
  PropertiesService.getScriptProperties().setProperty('SAUV_DOSSIER_ID', d.getId());
  return d;
}
function sauvegarderEspace() {
  try {
    var ss = classeur_(false), dossier = dossierSauvegardes_();
    var jour = Utilities.formatDate(new Date(), 'Europe/Luxembourg', 'yyyy-MM-dd');
    var res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('export refusé (code ' + res.getResponseCode() + ')');
    var nom = 'Espace membres OESSH - ' + jour + '.xlsx';
    // Une seule copie par jour : la précédente du même jour est remplacée
    var memes = dossier.getFilesByName(nom);
    while (memes.hasNext()) memes.next().setTrashed(true);
    var blob = res.getBlob().setName(nom);
    if (!blob.getBytes().length) throw new Error('fichier exporté vide');
    dossier.createFile(blob);
    // Rotation : copies de plus de SAUV_JOURS jours à la corbeille (récupérables 30 jours de plus)
    var limite = Date.now() - SAUV_JOURS * 86400000, it = dossier.getFiles(), retirees = 0;
    while (it.hasNext()) { var f = it.next(); if (/^Espace membres OESSH - \d{4}-\d{2}-\d{2}\.xlsx$/.test(f.getName()) && f.getDateCreated().getTime() < limite) { f.setTrashed(true); retirees++; } }
    PropertiesService.getScriptProperties().setProperty('SAUV_DERNIERE', jour);
    return 'Sauvegarde ' + nom + ' enregistrée (' + retirees + ' ancienne(s) retirée(s)) : ' + dossier.getUrl();
  } catch (e) {
    var dest = Session.getEffectiveUser().getEmail();
    try { GmailApp.sendEmail(dest, 'Espace membres OESSH : échec de la sauvegarde', 'La sauvegarde quotidienne de la feuille privée a échoué : ' + (e && e.message || e) + '\n\nDernière sauvegarde réussie : ' + (prop_('SAUV_DERNIERE') || 'aucune') + '.'); } catch (x) { /* rien d'autre à faire */ }
    throw e;
  }
}

/* ======================= Feuille : utilitaires ======================= */
function classeur_(creerSiAbsent) {
  var actif = null;
  try { actif = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { actif = null; }
  if (actif) return actif;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  if (!creerSiAbsent) throw refus_("La feuille n'est pas installée. Lancez « installer ».", 'installation');
  var ss = SpreadsheetApp.create('OESSH – Espace membres (privé)');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}
function feuille_(nom) {
  var sh = classeur_(false).getSheetByName(nom);
  if (!sh) throw refus_("La feuille n'est pas installée (onglet " + nom + ' manquant). Lancez « installer ».', 'installation');
  return sh;
}
function lire_(nom) {
  var sh = feuille_(nom), vals = sh.getDataRange().getValues();
  if (vals.length < 2) return [];
  var head = vals[0];
  return vals.slice(1).map(function (row, i) {
    var o = { _ligne: i + 2 };
    head.forEach(function (h, j) {
      var v = row[j];
      if (v === null || v === undefined) v = '';
      else if (!(v instanceof Date)) v = String(v).replace(/^'(?=[=+\-@])/, '');
      o[h] = v;
    });
    return o;
  });
}
function ajouter_(nom, obj) {
  var sh = feuille_(nom), head = ONGLETS[nom];
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, head.length).setNumberFormat('@').setValues([head.map(function (h) { return sur_(obj[h]); })]);
}
function majLigne_(nom, pred, champs) {
  var sh = feuille_(nom), head = ONGLETS[nom], rows = lire_(nom);
  for (var i = 0; i < rows.length; i++) {
    if (!pred(rows[i])) continue;
    var cur = head.map(function (h) { return h in champs ? sur_(champs[h]) : sur_(rows[i][h]); });
    sh.getRange(rows[i]._ligne, 1, 1, head.length).setNumberFormat('@').setValues([cur]);
    return true;
  }
  throw refus_('Ligne introuvable.', 'introuvable');
}
/** Ajoute une colonne en fin d'onglet si elle n'existe pas. Renvoie true si elle vient d'être créée. */
function ajouterColonne_(nom, entete) {
  var sh = feuille_(nom), head = sh.getDataRange().getValues()[0] || [];
  if (head.indexOf(entete) > -1) return false;
  var n = head.length; while (n > 0 && String(head[n - 1]) === '') n--;
  sh.getRange(1, n + 1, 1, 1).setNumberFormat('@').setValues([[entete]]);
  return true;
}
/** Écrit une seule cellule, repérée par le nom de sa colonne, dans la première ligne qui satisfait pred. */
function ecrireColonne_(nom, pred, entete, val) {
  var sh = feuille_(nom), head = sh.getDataRange().getValues()[0] || [];
  var c = head.indexOf(entete);
  if (c < 0) return false;
  var rows = lire_(nom);
  for (var i = 0; i < rows.length; i++) {
    if (!pred(rows[i])) continue;
    sh.getRange(rows[i]._ligne, c + 1, 1, 1).setNumberFormat('@').setValues([[sur_(val)]]);
    return true;
  }
  return false;
}
function supprimerLignes_(nom, pred) {
  var sh = feuille_(nom), rows = lire_(nom);
  for (var i = rows.length - 1; i >= 0; i--) if (pred(rows[i])) sh.deleteRow(rows[i]._ligne);
}
function verrou_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw refus_('Le serveur est occupé. Réessayez dans un instant.', 'occupe');
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ======================= Divers ======================= */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function refus_(msg, code) { var e = new Error(msg); e.public = true; e.code = code; return e; }
function norm_(s) { return String(s || '').trim().toLowerCase(); }
function oui_(v) { v = String(v || '').trim().toLowerCase(); return v === 'oui' || v === 'x' || v === 'true' || v === '1' || v === 'yes'; }
function texte_(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function sur_(v) { v = v instanceof Date ? dateTxt_(v) : String(v == null ? '' : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function dateTxt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Luxembourg', 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}
function hash_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

/* ======================= Courrier e-mail : événement et inscriptions ======================= */
/* Un envoi peut être rattaché à un événement du calendrier du site (calendrier.json), existant ou créé ici.
   Chaque destinataire reçoit deux boutons « Je viendrai » / « Je ne viendrai pas » menant à la page
   espace/inscription/ (lien personnel signé : aucune connexion nécessaire). La réponse n'est enregistrée
   qu'après un clic sur « Confirmer » (les antivirus qui ouvrent les liens ne peuvent donc pas répondre à la place).
   Rappels (déclencheur quotidien « rappelsInscriptions ») : 7 jours avant à ceux qui n'ont pas répondu,
   la veille à ceux qui viennent. Onglet « Inscriptions » de la feuille, créé au premier envoi. */
var URL_INSCRIPTION = 'https://luxembourg.oessh.lu/espace/inscription/';
var COLS_INSC = ['EnvoiId', 'Membre', 'Nom', 'Email', 'Reponse', 'Accompagnants', 'NomsAccompagnants', 'RepLe', 'Rappel7', 'Rappel1', 'Repas', 'Chambres', 'Remarque', 'Partage', 'Engagement', 'RepasChoix'];
var MOIS_CAL = ['JAN', 'FEV', 'MAR', 'AVR', 'MAI', 'JUN', 'JUL', 'AOU', 'SEP', 'OCT', 'NOV', 'DEC'];
var MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
var JOURS_LONGS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
var ACCOMP_MAX = 6;

function sansHtml_(s) { return String(s || '').replace(/<br\s*\/?>/gi, ' · ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }
function dateEvt_(iso) {
  var p = String(iso || '').split('-').map(Number);
  if (p.length !== 3 || !p[0]) return iso;
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
  return JOURS_LONGS[d.getUTCDay()] + ' ' + p[2] + (p[2] === 1 ? 'er' : '') + ' ' + MOIS_LONGS[p[1] - 1] + ' ' + p[0];
}
function quandEvt_(e) {
  // Événement sur plusieurs jours (ex. week-end) : « du samedi 9 au dimanche 10 janvier 2027, dès 9h00 »
  if (e.fin && e.fin > e.date) {
    var a = String(e.date).split('-'), b = String(e.fin).split('-');
    var debut = a[0] === b[0] && a[1] === b[1] ? dateEvt_(e.date).replace(/ [^ ]+ \d{4}$/, '') : a[0] === b[0] ? dateEvt_(e.date).replace(/ \d{4}$/, '') : dateEvt_(e.date);
    return 'du ' + debut + ' au ' + dateEvt_(e.fin) + (e.heure ? ', dès ' + e.heure.replace(/^0/, '').replace(':', 'h') : '') + (e.lieu ? ', ' + e.lieu : '');
  }
  return dateEvt_(e.date) + (e.heure ? ' à ' + e.heure.replace(/^0/, '').replace(':', 'h') : '') + (e.lieu ? ', ' + e.lieu : '');
}
function aujourdhui_() { return Utilities.formatDate(new Date(), 'Europe/Luxembourg', 'yyyy-MM-dd'); }
function joursAvant_(iso) {
  var a = aujourdhui_().split('-').map(Number), b = String(iso).split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}

/** Événement joint au courriel : contrôlé et normalisé (id, date, heure, titre, lieu). */
function evenementDe_(x) {
  if (!x || !x.id) return null;
  var e = {
    id: texte_(x.id, 80), date: texte_(x.date, 10), heure: texte_(x.heure, 5),
    titre: texte_(x.titre, 160), lieu: texte_(x.lieu, 160)
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw refus_("La date de l'événement est invalide.", 'donnees');
  if (e.heure && !/^\d{2}:\d{2}$/.test(e.heure)) e.heure = '';
  var fin = texte_(x.fin, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fin) && fin > e.date) e.fin = fin;
  if (!e.titre) throw refus_("L'événement n'a pas de titre.", 'donnees');
  // Repas après l'événement (facultatif) : lieu, heure, prix affiché, date limite d'inscription, remarque
  if (x.repas && x.repas.actif) {
    var r = { lieu: texte_(x.repas.lieu, 150), heure: texte_(x.repas.heure, 5), prix: texte_(x.repas.prix, 40), limite: texte_(x.repas.limite, 10), note: texte_(x.repas.note, 300) };
    if (r.heure && !/^\d{2}:\d{2}$/.test(r.heure)) r.heure = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.limite)) r.limite = decalerJours_(e.date, -3);
    if (r.limite > e.date) r.limite = e.date;
    e.repas = r;
  }
  // Date limite des réponses (facultatif) : passé ce jour, une réponse donnée ne se modifie plus en ligne
  var lim = texte_(x.limite, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(lim)) e.limite = lim > e.date ? e.date : lim;
  // Invitation strictement personnelle (ex. candidats) : pas d'accompagnants
  if (x.sansAccompagnants) e.sansAccompagnants = true;
  // Liste des réponses (facultatif) : sépare par ex. les candidats des orateurs, parrains et marraines pour un même événement
  var cat = texte_(x.categorie, 60);
  if (cat) e.categorie = cat;
  // Plusieurs repas au choix (facultatif) : une ligne par repas, « Déjeuner du samedi : 25 € » ; chacun coche les siens
  var lr = Array.isArray(x.repasListe) ? x.repasListe.map(function (r) { return r && r.lib ? r.lib + (r.prix ? ' : ' + r.prix : '') : String(r || ''); }) : String(x.repasListe || '').split('\n');
  lr = lr.map(function (l) { return String(l).trim(); }).filter(Boolean).slice(0, 6).map(function (l, i) {
    var k = l.lastIndexOf(' : '), prix = k > 0 && /\d/.test(l.slice(k + 3)) ? texte_(l.slice(k + 3), 40) : '';
    return { id: 'r' + (i + 1), lib: texte_(prix ? l.slice(0, k) : l, 100), prix: prix };
  });
  if (lr.length) e.repasListe = lr;
  // Rappels à dates choisies (facultatif) : relance de ceux qui n'ont pas répondu, à chacune de ces dates (remplace la relance automatique)
  var rp = (Array.isArray(x.rappels) ? x.rappels : String(x.rappels || '').split(/[\s,;]+/)).map(function (d) {
    d = String(d || '').trim();
    var m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(d);
    if (m) d = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= e.date ? d : '';
  }).filter(function (d, i, t) { return d && t.indexOf(d) === i; }).sort().slice(0, 6);
  if (rp.length) e.rappels = rp;
  // Engagement (paiement, conditions d'annulation) : rappelé au-dessus des boutons et à accepter pour confirmer « Je viendrai »
  var eng = texte_(x.engagement, 600);
  if (eng) e.engagement = eng;
  // Points quotidiens et récapitulatif final : destinataires en plus de l'auteur, et copie
  var adr = function (v) {
    return String(Array.isArray(v) ? v.join(',') : v || '').split(/[,;\s]+/).map(norm_).filter(Boolean).filter(function (a, i, t) { return t.indexOf(a) === i; }).slice(0, 6);
  };
  var sa = adr(x.suiviA), sc = adr(x.suiviCc);
  sa.concat(sc).forEach(function (a) { if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(a)) throw refus_('Adresse invalide pour les points quotidiens : ' + a, 'donnees'); });
  if (sa.length) e.suiviA = sa;
  if (sc.length) e.suiviCc = sc;
  // Hébergement (facultatif) : chaque personne choisit chambre individuelle, chambre double ou pas de nuitée
  if (x.hebergement && x.hebergement.actif) {
    var h = x.hebergement;
    e.hebergement = { lieu: texte_(h.lieu, 150), nuit: texte_(h.nuit, 100), prixSimple: texte_(h.prixSimple, 40), prixDouble: texte_(h.prixDouble, 40), note: texte_(h.note, 300) };
  }
  return e;
}
function decalerJours_(iso, n) {
  var p = String(iso).split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n, 12));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function repasTxt_(r) { return 'Repas' + (r.lieu ? ' : ' + r.lieu : '') + (r.heure ? ', ' + r.heure.replace(':', 'h') : '') + (r.prix ? ' (' + r.prix + ')' : ''); }
function repasFerme_(e) { return !!(e.repas && aujourdhui_() > e.repas.limite); }
function nomsRepas_(x) { return x.Repas ? String(x.Repas).split(' | ').filter(Boolean) : []; }
var CHAMBRES = { simple: 'chambre individuelle', double: 'chambre double', aucune: 'pas de nuitée' };
function limitePassee_(e) { return !!(e.limite && aujourdhui_() > e.limite); }
function hebergTxt_(h) {
  var p = [h.prixSimple ? 'individuelle ' + h.prixSimple : '', h.prixDouble ? 'double ' + h.prixDouble : ''].filter(Boolean).join(', ');
  return 'Hébergement' + (h.lieu ? ' : ' + h.lieu : '') + (h.nuit ? ', ' + h.nuit : '') + (p ? ' (chambre ' + p + ')' : '');
}
function prixNum_(s) { var n = parseFloat(String(s || '').replace(',', '.').replace(/[^\d.]/g, '')); return isFinite(n) && n > 0 ? n : null; }
/** Choix de chambre d'une réponse, enregistrés « Nom=simple | Nom=double ». */
function chambresDe_(x) {
  var o = {};
  String(x.Chambres || '').split(' | ').forEach(function (p) { var k = p.lastIndexOf('='); if (k > 0) o[p.slice(0, k)] = p.slice(k + 1); });
  return o;
}
/** Personnes en chambre individuelle, en chambre double, et nombre de chambres doubles (deux personnes d'une même réponse par chambre). */
function normNom_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim(); }
/** Vrai si deux noms désignent la même personne (casse, accents et ordre des mots ignorés ; l'un peut omettre un prénom). */
function memeNom_(a, b) {
  var x = normNom_(a).split(' ').filter(Boolean), y = normNom_(b).split(' ').filter(Boolean);
  if (!x.length || !y.length) return false;
  var court = x.length <= y.length ? x : y, long = court === x ? y : x;
  return court.length >= 2 || long.length === 1 ? court.every(function (m) { return long.indexOf(m) > -1; }) : false;
}
/** Chambres de plusieurs réponses : une chambre double réunit deux personnes d'une même réponse,
    ou deux personnes inscrites séparément dont l'une a nommé l'autre (« Partage »). */
function totalChambres_(rows) {
  var t = { simples: 0, doubles: 0, personnesDouble: 0, aucune: 0, seuls: [] }, isoles = [];
  rows.forEach(function (x) {
    var ch = chambresDe_(x), c = comptesChambres_(ch);
    t.simples += c.simple; t.personnesDouble += c.personnesDouble; t.aucune += c.aucune;
    t.doubles += Math.floor(c.personnesDouble / 2);
    if (c.personnesDouble % 2) isoles.push({ noms: Object.keys(ch).filter(function (n) { return ch[n] === 'double'; }), partage: x.Partage || '', fait: false });
  });
  isoles.forEach(function (a) {
    if (a.fait) return;
    var b = isoles.filter(function (o) {
      return o !== a && !o.fait && (o.noms.some(function (n) { return memeNom_(n, a.partage); }) || a.noms.some(function (n) { return memeNom_(n, o.partage); }));
    })[0];
    a.fait = true; t.doubles++;
    if (b) b.fait = true; else t.seuls.push(a.noms[0] + (a.partage ? ' (avec ' + a.partage + ', non inscrit ou non reconnu)' : ''));
  });
  return t;
}
/** Repas choisis par personne, enregistrés « Nom=r1,r3 | Nom2=r2 ». */
function repasChoixDe_(x) {
  var o = {};
  String(x.RepasChoix || '').split(' | ').forEach(function (p) { var k = p.lastIndexOf('='); if (k > 0) o[p.slice(0, k)] = p.slice(k + 1).split(',').filter(Boolean); });
  return o;
}
/** Nombre de couverts par repas (personnes invitées et accompagnants), avec les noms. */
function comptesRepas_(rows, evt) {
  var L = (evt && evt.repasListe || []).map(function (r) { return { id: r.id, lib: r.lib, prix: r.prix, n: 0, noms: [] }; });
  rows.forEach(function (x) {
    var c = repasChoixDe_(x);
    Object.keys(c).forEach(function (nom) { c[nom].forEach(function (id) { var r = L.filter(function (y) { return y.id === id; })[0]; if (r) { r.n++; r.noms.push(nom + (nom === x.Nom ? '' : ' (avec ' + x.Nom + ')')); } }); });
  });
  return L;
}
function repasListeTxt_(evt) { return 'Repas proposés : ' + evt.repasListe.map(function (r) { return r.lib + (r.prix ? ' (' + r.prix + ')' : ''); }).join(', '); }
function libRepas_(evt, ids) { return (ids || []).map(function (id) { var r = (evt.repasListe || []).filter(function (y) { return y.id === id; })[0]; return r ? r.lib : id; }); }
function comptesChambres_(ch) {
  var s = 0, d = 0, a = 0;
  Object.keys(ch).forEach(function (n) { if (ch[n] === 'simple') s++; else if (ch[n] === 'double') d++; else a++; });
  return { simple: s, personnesDouble: d, doubles: Math.ceil(d / 2), aucune: a };
}

/* ---- Calendrier du site (calendrier.json, dépôt GitHub) ---- */
function githubFichier_(chemin) {
  var token = prop_('GITHUB_TOKEN');
  if (!token) throw refus_("La publication n'est pas configurée (jeton GitHub manquant dans le script).", 'config');
  var repo = prop_('GITHUB_REPO') || 'NN70007/oessh_site';
  return {
    url: 'https://api.github.com/repos/' + repo + '/contents/' + chemin,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'oessh-espace-membres' }
  };
}
function lireCalendrier_() {
  var g = githubFichier_('calendrier.json');
  var res = UrlFetchApp.fetch(g.url, { headers: g.headers, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw refus_('Calendrier du site illisible (' + res.getResponseCode() + ').', 'config');
  var data = JSON.parse(res.getContentText());
  var txt = Utilities.newBlob(Utilities.base64Decode(String(data.content || '').replace(/\s/g, ''))).getDataAsString('UTF-8');
  return { cal: JSON.parse(txt), sha: data.sha };
}
function mailEvenements_(u) {
  exigerEnvois_(u);
  var cache = CacheService.getScriptCache(), c = cache.get('cal:liste');
  if (c) return { ok: true, evenements: JSON.parse(c) };
  var auj = aujourdhui_();
  var liste = (lireCalendrier_().cal.evenements || []).filter(function (e) { return e.date_iso >= auj; }).map(function (e) {
    // Heure en tête (« 9h00 · lieu ») ou en fin (« lieu · 16h00 »), retirée du lieu
    var lieu = sansHtml_(e.lieu && e.lieu.fr), heure = (lieu.match(/^(\d{1,2})h(\d{2})\b/) || []);
    if (!heure[0]) { heure = lieu.match(/\s*·\s*(\d{1,2})h(\d{2})$/) || []; if (heure[0]) lieu = lieu.slice(0, -heure[0].length); }
    // Plusieurs jours : « JAN 09 → 10 » dans date_affichee donne le jour de fin
    var jf = (String(e.date_affichee || '').match(/→\s*(\d{1,2})\s*$/) || [])[1], fin = '';
    if (jf) { var p0 = e.date_iso.split('-').map(Number); fin = decalerJours_(e.date_iso, Number(jf) >= p0[2] ? Number(jf) - p0[2] : Number(jf) + new Date(Date.UTC(p0[0], p0[1], 0)).getUTCDate() - p0[2]); }
    return { id: e.id, date: e.date_iso, fin: fin, heure: heure[0] ? ('0' + heure[1]).slice(-2) + ':' + heure[2] : '', titre: sansHtml_(e.titre && e.titre.fr), lieu: lieu.replace(/^\d{1,2}h\d{2}\s*·\s*/, '').replace(/\s*·\s*/g, ', '), publie: e.published !== false };
  }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  cache.put('cal:liste', JSON.stringify(liste), 300);
  return { ok: true, evenements: liste };
}
/** Ajoute un événement au calendrier du site (publié ou non), puis le renvoie pour le rattacher au courriel. */
function mailCreerEvenement_(u, req) {
  exigerEnvois_(u);
  var date = texte_(req.date, 10), heure = texte_(req.heure, 5), titre = texte_(req.titre, 150), lieu = texte_(req.lieu, 150);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw refus_('Indiquez la date de l’événement.', 'donnees');
  if (date < aujourdhui_()) throw refus_('La date de l’événement est déjà passée.', 'donnees');
  if (heure && !/^\d{2}:\d{2}$/.test(heure)) throw refus_('Heure invalide (format 18:30).', 'donnees');
  if (!titre) throw refus_('Indiquez le titre de l’événement.', 'donnees');
  if (/[<>]/.test(titre + lieu)) throw refus_('Le titre et le lieu ne doivent pas contenir < ou >.', 'donnees');
  var lieuTxt = (heure ? heure.replace(':', 'h') + ' · ' : '') + lieu;
  return verrou_(function () {
    var l = lireCalendrier_(), evts = l.cal.evenements || [];
    var slug = titre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'evenement';
    var id = date + '-' + slug, n = 2;
    while (evts.some(function (e) { return e.id === id; })) id = date + '-' + slug + '-' + (n++);
    var p = date.split('-');
    var e = {
      id: id, date_iso: date, date_affichee: MOIS_CAL[Number(p[1]) - 1] + ' ' + p[2], type: 'autre', published: req.publier !== false,
      titre: { fr: titre, de: titre, en: titre }, lieu: { fr: lieuTxt, de: lieuTxt, en: lieuTxt }
    };
    evts.push(e);
    evts.sort(function (a, b) { return a.date_iso < b.date_iso ? -1 : a.date_iso > b.date_iso ? 1 : 0; });
    l.cal.evenements = evts;
    var g = githubFichier_('calendrier.json');
    var res = UrlFetchApp.fetch(g.url, {
      method: 'put', headers: g.headers, contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ message: 'Calendrier : ajout « ' + titre + ' » (Courrier e-mail) — par ' + u.nom, sha: l.sha, content: Utilities.base64Encode(JSON.stringify(l.cal, null, 2) + '\n', Utilities.Charset.UTF_8) })
    });
    if (res.getResponseCode() >= 300) throw refus_('Le calendrier du site n’a pas pu être mis à jour (' + res.getResponseCode() + ').', 'config');
    CacheService.getScriptCache().remove('cal:liste');
    journal_(u.email, 'calendrier.ajout', id + (e.published ? '' : ' (non publié)'));
    return { ok: true, evenement: { id: id, date: date, heure: heure, titre: titre, lieu: lieu, publie: e.published } };
  });
}

/* ---- Liens personnels et feuille « Inscriptions » ---- */
function secretInsc_() {
  var p = PropertiesService.getScriptProperties(), s = p.getProperty('INSC_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('INSC_SECRET', s); }
  return s;
}
function jetonInsc_(envoiId, membreId) { return envoiId + '.' + membreId + '.' + hash_(secretInsc_() + '|' + envoiId + '|' + membreId).slice(0, 20); }
function lireJeton_(t) {
  var p = String(t || '').split('.');
  if (p.length !== 3 || jetonInsc_(p[0], p[1]) !== String(t)) throw refus_('Ce lien d’inscription n’est pas valide. Utilisez le lien reçu par e-mail.', 'lien');
  return { envoi: p[0], membre: p[1] };
}
function feuilleInsc_() {
  var ss = classeur_(false), sh = ss.getSheetByName('Inscriptions');
  if (!sh) { sh = ss.insertSheet('Inscriptions'); sh.getRange(1, 1, 1, COLS_INSC.length).setValues([COLS_INSC]); sh.setFrozenRows(1); }
  else if (sh.getRange(1, COLS_INSC.length).getValue() !== COLS_INSC[COLS_INSC.length - 1]) sh.getRange(1, 1, 1, COLS_INSC.length).setValues([COLS_INSC]);   // colonne Repas ajoutée après coup
  return sh;
}
function lignesInsc_() {
  var vals = feuilleInsc_().getDataRange().getValues();
  return vals.slice(1).map(function (r, i) { var o = { _ligne: i + 2 }; COLS_INSC.forEach(function (h, j) { o[h] = r[j] == null ? '' : String(r[j]); }); return o; });
}
function majInsc_(ligne, champs) {
  var sh = feuilleInsc_();
  Object.keys(champs).forEach(function (k) { var c = COLS_INSC.indexOf(k); if (c > -1) sh.getRange(ligne, c + 1).setNumberFormat('@').setValue(sur_(champs[k])); });
}
/** Une ligne par destinataire au moment de l'envoi (écriture groupée). */
function creerInscriptions_(envoiId, cibles) {
  if (!cibles.length) return;
  var sh = feuilleInsc_();
  var rows = cibles.map(function (m) { return [envoiId, m.id, (m.prenom ? m.prenom + ' ' : '') + m.nom, m.email].concat(COLS_INSC.slice(4).map(function () { return ''; })).map(sur_); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, COLS_INSC.length).setNumberFormat('@').setValues(rows);
}
function envoiParId_(id) {
  return lire_('JournalEnvois').filter(function (x) { return norm_(x.Id) === norm_(id) && x.Type === 'envoi'; })[0];
}
function evtDeLigne_(r) { try { return r && r.Evenement ? JSON.parse(r.Evenement) : null; } catch (e) { return null; } }

/** Bloc « Je viendrai / Je ne viendrai pas » ajouté au courriel (HTML et texte). */
function blocInvitation_(evt, lien, esc) {
  var bouton = function (txt, url, plein) {
    return '<a href="' + esc(url) + '" style="display:inline-block;margin:0 8px 8px 0;padding:11px 20px;border-radius:3px;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;' +
      (plein ? 'background:#b10103;color:#ffffff;border:1px solid #b10103' : 'background:#ffffff;color:#8a0102;border:1px solid #8a0102') + '">' + esc(txt) + '</a>';
  };
  var html = '<div style="margin:6px 0 18px;padding:16px 18px;background:#faf7f0;border-left:3px solid #b08a4f">' +
    '<div style="font-size:16px;margin-bottom:4px"><strong>' + esc(evt.titre) + '</strong></div>' +
    '<div style="font-size:14px;color:#444;margin-bottom:12px">' + esc(quandEvt_(evt)) +
    (evt.repas ? '<br>' + esc(repasTxt_(evt.repas)) + ' · inscription au repas jusqu’au ' + esc(dateEvt_(evt.repas.limite)) + (evt.repas.note ? '<br><em>' + esc(evt.repas.note) + '</em>' : '') : '') +
    (evt.hebergement ? '<br>' + esc(hebergTxt_(evt.hebergement)) + (evt.hebergement.note ? '<br><em>' + esc(evt.hebergement.note) + '</em>' : '') : '') +
    (evt.repasListe ? '<br>' + esc(repasListeTxt_(evt)) : '') +
    (evt.limite ? '<br><strong>Réponse attendue au plus tard le ' + esc(dateEvt_(evt.limite)) + '.</strong>' : '') +
    (evt.engagement ? '<div style="margin-top:10px;padding:10px 12px;background:#ffffff;border:1px solid #b10103;font-size:14px;color:#222"><strong>Important :</strong> ' + esc(evt.engagement) + '</div>' : '') + '</div>' +
    bouton('Je viendrai', lien + '&r=oui', true) + bouton('Je ne viendrai pas', lien + '&r=non', false) +
    '<div style="font-size:12px;color:#6e6e6e;font-family:Arial,sans-serif">' + (evt.sansAccompagnants
      ? (evt.hebergement ? 'Vous pourrez indiquer la chambre souhaitée.' : 'Un clic suffit, puis « Confirmer ».')
      : 'Vous pourrez indiquer le nombre et le nom des personnes qui vous accompagnent' + (evt.hebergement ? ', la chambre souhaitée pour chacun' : '') + (evt.repas ? ', et qui restera pour le repas' : '') + (evt.repasListe ? ', et les repas de chacun' : '') + '.') + '</div></div>';
  var texte = '\n\n' + evt.titre + '\n' + quandEvt_(evt) + (evt.repas ? '\n' + repasTxt_(evt.repas) + ' - inscription au repas jusqu’au ' + dateEvt_(evt.repas.limite) + (evt.repas.note ? '\n' + evt.repas.note : '') : '') +
    (evt.hebergement ? '\n' + hebergTxt_(evt.hebergement) + (evt.hebergement.note ? '\n' + evt.hebergement.note : '') : '') +
    (evt.repasListe ? '\n' + repasListeTxt_(evt) : '') +
    (evt.limite ? '\nRéponse attendue au plus tard le ' + dateEvt_(evt.limite) + '.' : '') + (evt.engagement ? '\nImportant : ' + evt.engagement : '') + '\nJe viendrai : ' + lien + '&r=oui\nJe ne viendrai pas : ' + lien + '&r=non';
  return { html: html, texte: texte };
}

/* ---- Page publique d'inscription (sans connexion, lien signé) ---- */
function inscLire_(req) {
  var j = lireJeton_(req.t);
  var r = lignesInsc_().filter(function (x) { return x.EnvoiId === j.envoi && x.Membre === j.membre; })[0];
  var envoi = envoiParId_(j.envoi), evt = evtDeLigne_(envoi);
  if (!r || !evt) throw refus_('Cette invitation est introuvable.', 'introuvable');
  return {
    ok: true, nom: r.Nom, reponse: r.Reponse, accompagnants: Number(r.Accompagnants) || 0,
    noms: r.NomsAccompagnants ? r.NomsAccompagnants.split(' | ') : [], evenement: evt, quand: quandEvt_(evt),
    ferme: joursAvant_(evt.date) < 0, max: evt.sansAccompagnants ? 0 : ACCOMP_MAX, partage: r.Partage,
    repas: nomsRepas_(r), repasTexte: evt.repas ? repasTxt_(evt.repas) : '', repasLimite: evt.repas ? dateEvt_(evt.repas.limite) : '', repasFerme: repasFerme_(evt),
    limite: evt.limite ? dateEvt_(evt.limite) : '', fige: limitePassee_(evt) && !!r.Reponse,
    hebergTexte: evt.hebergement ? hebergTxt_(evt.hebergement) : '', chambres: chambresDe_(r), remarque: r.Remarque,
    engagement: evt.engagement || '', engageLe: Number(r.Engagement) || 0,
    repasListe: evt.repasListe || [], repasChoix: repasChoixDe_(r)
  };
}
function inscRepondre_(req) {
  var j = lireJeton_(req.t);
  var rep = req.reponse === 'oui' ? 'oui' : req.reponse === 'non' ? 'non' : '';
  if (!rep) throw refus_('Choisissez « Je viendrai » ou « Je ne viendrai pas ».', 'donnees');
  var max = 0;
  try { max = evtDeLigne_(envoiParId_(j.envoi)).sansAccompagnants ? 0 : ACCOMP_MAX; } catch (e) { max = ACCOMP_MAX; }
  var n = rep === 'oui' ? Math.max(0, Math.min(max, parseInt(req.accompagnants, 10) || 0)) : 0;
  var noms = (Array.isArray(req.noms) ? req.noms : []).slice(0, n).map(function (s) { return texte_(s, 80).replace(/[|=]/g, '/'); });
  if (noms.length < n || noms.some(function (s) { return !s; })) throw refus_('Indiquez le nom de chaque personne qui vous accompagne.', 'donnees');
  return verrou_(function () {
    var r = lignesInsc_().filter(function (x) { return x.EnvoiId === j.envoi && x.Membre === j.membre; })[0];
    var evt = evtDeLigne_(envoiParId_(j.envoi));
    if (!r || !evt) throw refus_('Cette invitation est introuvable.', 'introuvable');
    if (joursAvant_(evt.date) < 0) throw refus_('Cet événement est passé : les réponses sont closes.', 'ferme');
    if (limitePassee_(evt) && r.Reponse) throw refus_('La date limite des réponses (' + dateEvt_(evt.limite) + ') est passée : pour toute modification, répondez à l’e-mail d’invitation.', 'ferme');
    if (rep === 'oui' && evt.engagement && req.engage !== true) throw refus_('Cochez la case qui confirme que vous avez pris connaissance des conditions (paiement et annulation).', 'donnees');
    // Hébergement : un choix pour chaque personne (la personne invitée, puis ses accompagnants, dans l'ordre)
    var chambres = [];
    if (evt.hebergement && rep === 'oui') {
      var choixCh = Array.isArray(req.chambres) ? req.chambres : [];
      [r.Nom].concat(noms).forEach(function (nom, i) {
        var c = String(choixCh[i] || '');
        if (!CHAMBRES[c]) throw refus_('Indiquez pour chaque personne la chambre souhaitée (ou « pas de nuitée »).', 'donnees');
        chambres.push(nom.replace(/[|=]/g, '/') + '=' + c);
      });
    }
    var remarque = rep === 'oui' ? texte_(req.remarque, 500) : '';
    // Chambre double pour un nombre impair de personnes : avec qui la partager (personne inscrite par ailleurs)
    var nbDouble = chambres.filter(function (c) { return /=double$/.test(c); }).length;
    var partage = nbDouble % 2 ? texte_(req.partage, 120) : '';
    if (nbDouble % 2 && !partage) throw refus_('Indiquez avec qui vous partagerez la chambre double.', 'donnees');
    // Plusieurs repas au choix : pour chaque personne (invitée, puis accompagnants), les repas cochés
    var repasChoix = [];
    if (evt.repasListe && rep === 'oui') {
      var ids = evt.repasListe.map(function (y) { return y.id; }), rc = Array.isArray(req.repasChoix) ? req.repasChoix : [];
      [r.Nom].concat(noms).forEach(function (nom, i) {
        var c = (Array.isArray(rc[i]) ? rc[i] : []).map(String).filter(function (id, k, a) { return ids.indexOf(id) > -1 && a.indexOf(id) === k; });
        if (c.length) repasChoix.push(nom.replace(/[|=]/g, '/') + '=' + c.join(','));
      });
    }
    // Repas : uniquement parmi la personne invitée et ses accompagnants ; figé après la date limite (sauf désistement)
    var repas = nomsRepas_(r);
    if (evt.repas) {
      if (rep === 'non') repas = [];
      else if (!repasFerme_(evt)) {
        var permis = [r.Nom].concat(noms);
        repas = (Array.isArray(req.repas) ? req.repas : []).map(function (x) { return texte_(x, 80).replace(/\|/g, '/'); })
          .filter(function (x, i, a) { return permis.indexOf(x) > -1 && a.indexOf(x) === i; });
      } else repas = repas.filter(function (x) { return x === r.Nom || noms.indexOf(x) > -1; });
    }
    majInsc_(r._ligne, { Reponse: rep, Accompagnants: n ? String(n) : '', NomsAccompagnants: noms.join(' | '), RepLe: String(Date.now()), Repas: repas.join(' | '), Chambres: chambres.join(' | '), Remarque: remarque, Partage: partage, Engagement: rep === 'oui' && evt.engagement ? String(Date.now()) : '', RepasChoix: repasChoix.join(' | ') });
    return { ok: true, reponse: rep, accompagnants: n, noms: noms, quand: quandEvt_(evt), evenement: evt, repas: repas, repasFerme: repasFerme_(evt), chambres: chambresDe_({ Chambres: chambres.join(' | ') }), remarque: remarque, partage: partage, repasChoix: repasChoixDe_({ RepasChoix: repasChoix.join(' | ') }) };
  });
}

/* ---- Tableau de bord de l'auteur ---- */
function statsInscriptions_() {
  var out = {};
  try {
    lignesInsc_().forEach(function (r) {
      var s = out[r.EnvoiId] = out[r.EnvoiId] || { total: 0, oui: 0, personnes: 0, non: 0, sans: 0, couverts: 0, simples: 0, doubles: 0, _oui: [] };
      s.total++;
      if (r.Reponse === 'oui') { s.oui++; s.personnes += 1 + (Number(r.Accompagnants) || 0); s.couverts += nomsRepas_(r).length; s._oui.push(r); }
      else if (r.Reponse === 'non') s.non++;
      else s.sans++;
    });
    Object.keys(out).forEach(function (k) { var t = totalChambres_(out[k]._oui); out[k].simples = t.simples; out[k].doubles = t.doubles; delete out[k]._oui; });
  } catch (e) { /* onglet absent */ }
  return out;
}
function mailInscriptions_(u, req) {
  exigerEnvois_(u);
  var r = envoiParId_(req.id);
  if (!r) throw refus_('Envoi introuvable.', 'introuvable');
  if (!peutVoirReponses_(u, r)) throw refus_("Seul l'auteur de l'envoi peut en voir les inscriptions.", 'droits');
  var lignes = lignesInsc_().filter(function (x) { return x.EnvoiId === r.Id; });
  var oui = lignes.filter(function (x) { return x.Reponse === 'oui'; }).map(function (x) {
    return { nom: x.Nom, accompagnants: Number(x.Accompagnants) || 0, noms: x.NomsAccompagnants ? x.NomsAccompagnants.split(' | ') : [], le: Number(x.RepLe) || 0, repas: nomsRepas_(x), chambres: chambresDe_(x), remarque: x.Remarque, partage: x.Partage, repasChoix: repasChoixDe_(x) };
  });
  var evt = evtDeLigne_(r), couverts = oui.reduce(function (t, x) { return t + x.repas.length; }, 0);
  var heberg = null;
  if (evt && evt.hebergement) {
    var tc = totalChambres_(lignes.filter(function (x) { return x.Reponse === 'oui'; }));
    heberg = { simples: tc.simples, doubles: tc.doubles, personnesDouble: tc.personnesDouble, sansNuitee: tc.aucune, seuls: tc.seuls };
    var ps = prixNum_(evt.hebergement.prixSimple), pd = prixNum_(evt.hebergement.prixDouble);
    heberg.montant = (heberg.simples && ps == null) || (heberg.doubles && pd == null) ? null : Math.round(((ps || 0) * heberg.simples + (pd || 0) * heberg.doubles) * 100) / 100;
  }
  var prix = evt && evt.repas ? parseFloat(String(evt.repas.prix).replace(',', '.').replace(/[^\d.]/g, '')) : NaN;
  return {
    ok: true, evenement: evt, oui: oui, couverts: couverts, montant: isFinite(prix) && prix > 0 ? Math.round(prix * couverts * 100) / 100 : null,
    repasFerme: evt ? repasFerme_(evt) : false, hebergement: heberg, limitePassee: evt ? limitePassee_(evt) : false,
    repasListe: evt && evt.repasListe ? comptesRepas_(lignes.filter(function (x) { return x.Reponse === 'oui'; }), evt) : null,
    personnes: oui.reduce(function (t, x) { return t + 1 + x.accompagnants; }, 0),
    non: lignes.filter(function (x) { return x.Reponse === 'non'; }).map(function (x) { return x.Nom; }),
    sans: lignes.filter(function (x) { return !x.Reponse; }).map(function (x) { return x.Nom; }),
    total: lignes.length
  };
}

/* ---- Placement et procession : réglages partagés d'une cérémonie (onglet « Ceremonial », créé au premier enregistrement) ---- */
function ongletCeremonial_() {
  var ss = classeur_(false), sh = ss.getSheetByName('Ceremonial');
  if (!sh) { sh = ss.insertSheet('Ceremonial'); sh.getRange(1, 1, 1, ONGLETS.Ceremonial.length).setValues([ONGLETS.Ceremonial]); sh.setFrozenRows(1); }
  return sh;
}
function ceremonialLire_(u, req) {
  exigerEnvois_(u);
  var id = texte_(req.evenement, 120);
  if (!id) throw refus_('Événement manquant.', 'donnees');
  ongletCeremonial_();
  var r = lire_('Ceremonial').filter(function (x) { return x.Evenement === id; })[0];
  var d = null;
  try { d = r && r.Donnees ? JSON.parse(r.Donnees) : null; } catch (e) { d = null; }
  return { ok: true, donnees: d, majLe: r ? Number(r.MajLe) || 0 : 0, majPar: r ? r.MajPar : '' };
}
function ceremonialEcrire_(u, req) {
  exigerEnvois_(u);
  var id = texte_(req.evenement, 120), txt = JSON.stringify(req.donnees || {});
  if (!id) throw refus_('Événement manquant.', 'donnees');
  if (txt.length > 45000) throw refus_('Réglages trop volumineux.', 'donnees');
  return verrou_(function () {
    ongletCeremonial_();
    var existe = lire_('Ceremonial').some(function (x) { return x.Evenement === id; });
    var champs = { Evenement: id, Donnees: txt, MajLe: String(Date.now()), MajPar: u.nom || u.email };
    if (existe) majLigne_('Ceremonial', function (x) { return x.Evenement === id; }, champs);
    else ajouter_('Ceremonial', champs);
    return { ok: true, majLe: Number(champs.MajLe) };
  });
}

/** Destinataires des points quotidiens et du récapitulatif : l'auteur de l'envoi, plus ceux choisis avec l'événement (et la copie). */
function destSuivi_(r, evt) { return [norm_(r.Qui)].concat(evt.suiviA || []).filter(function (a, i, t) { return a && t.indexOf(a) === i; }).join(','); }
function optsSuivi_(evt) {
  var o = { from: CONFIG.ENVOI_ALIAS, name: 'Courrier e-mail OESSH' };
  if (evt.suiviCc && evt.suiviCc.length) o.cc = evt.suiviCc.join(',');
  return o;
}
/** Chambres d'une réponse en clair, pour les rappels et le récapitulatif. */
function chambresTxt_(ch) {
  var noms = Object.keys(ch);
  if (!noms.length) return 'Hébergement : aucun choix enregistré.';
  return 'Hébergement : ' + noms.map(function (n) { return n + ' (' + (CHAMBRES[ch[n]] || ch[n]) + ')'; }).join(', ') + '.';
}
/** Lignes d'inscription d'une liste (un ou plusieurs envois du même événement) : une par personne,
    sa réponse la plus récente, sinon sa dernière invitation (même règle que inscriptionsEvenement_). */
function lignesListe_(ids) {
  var par = {}, ordre = [];
  lignesInsc_().forEach(function (x) {
    if (ids.indexOf(x.EnvoiId) < 0) return;
    var k = norm_(x.Nom) || x.Membre, a = par[k], rx = Number(x.RepLe) || 0, ra = a ? Number(a.RepLe) || 0 : -1;
    if (!a) ordre.push(k);
    if (!a || rx > ra || (rx === ra && !x.Reponse === !a.Reponse)) par[k] = x;
  });
  return ordre.map(function (k) { return par[k]; });
}
/** Listes de réponses à suivre : les envois réels regroupés par événement et liste (catégorie).
    Un envoi individuel compte s'il suit l'envoi groupé et ne part pas à son auteur. */
function listesSuivi_(envois) {
  var groupes = {}, cles = [];
  envois.forEach(function (r) {
    var e = evtDeLigne_(r); if (!e) return;
    var k = e.id + '|' + (e.categorie || '');
    if (!groupes[k]) { groupes[k] = []; cles.push(k); }
    groupes[k].push(r);
  });
  return cles.map(function (k) {
    var rs = groupes[k], grp = rs.filter(function (r) { return (Number(r.Nb) || 0) >= 2; });
    if (!grp.length) return null;
    var premier = Math.min.apply(null, grp.map(function (r) { return Number(r.Date) || 0; }));
    var reels = rs.filter(function (r) { return (Number(r.Nb) || 0) >= 2 || ((Number(r.Date) || 0) > premier && !envoiAAuteur_(r)); });
    var dernier = reels[reels.length - 1];
    return { r: { Id: dernier.Id, Ids: reels.map(function (x) { return x.Id; }), Qui: grp[0].Qui, Date: String(premier) }, evt: evtDeLigne_(dernier), cle: k };
  }).filter(Boolean);
}
/** Bilan d'un envoi en texte : qui vient, avec qui, quelle chambre, remarques ; qui ne vient pas ; qui n'a pas répondu. */
function bilanTexte_(r, evt, quotidien, section) {
  var lignes = lignesListe_(r.Ids || [r.Id]);
  var oui = lignes.filter(function (x) { return x.Reponse === 'oui'; });
  var j = evt.limite ? joursAvant_(evt.limite) : 0, depuis = Date.now() - joursMs_(1);
  var recentes = lignes.filter(function (x) { return x.Reponse && Number(x.RepLe) > depuis; });
  var t = (section ? '' : 'Bonjour,\n\n') + (quotidien
      ? (section ? 'Réponses' : 'Point des inscriptions du ' + dateEvt_(aujourdhui_())) + ' : ' + (lignes.length - lignes.filter(function (x) { return !x.Reponse; }).length) + ' réponse(s) sur ' + lignes.length + ' invitation(s). Date limite : ' + dateEvt_(evt.limite) +
        (j === 0 ? ' (aujourd’hui).' : ' (dans ' + j + ' jour' + (j > 1 ? 's' : '') + ').') +
        '\n\nNouvelles réponses ou modifications depuis hier : ' + (recentes.length ? recentes.map(function (x) { return x.Nom + ' (' + (x.Reponse === 'oui' ? 'vient' : 'ne vient pas') + ')'; }).join(', ') : 'aucune') + '.'
      : 'La date limite des réponses (' + dateEvt_(evt.limite) + ') est passée.') + '\n\n' + evt.titre + '\n' + quandEvt_(evt) + '\n\n' +
    'Viennent : ' + oui.length + (function (p) { return p > oui.length ? ' (' + p + ' personnes avec les accompagnants)' : ''; })(oui.reduce(function (s, x) { return s + 1 + (Number(x.Accompagnants) || 0); }, 0)) + '\n';
  if (evt.hebergement) {
    var tot = totalChambres_(oui);
    t += 'Chambres : ' + tot.simples + ' individuelle' + (tot.simples > 1 ? 's' : '') + ', ' + tot.doubles + ' double' + (tot.doubles > 1 ? 's' : '') + ' ; ' + tot.aucune + ' personne' + (tot.aucune > 1 ? 's' : '') + ' sans nuitée\n' +
      (tot.seuls.length ? 'À vérifier, chambre double sans partenaire inscrit : ' + tot.seuls.join(', ') + '\n' : '');
  }
  if (evt.repasListe) t += 'Repas : ' + comptesRepas_(oui, evt).map(function (y) { return y.lib + ' ' + y.n; }).join(' ; ') + '\n';
  t += '\n' + oui.map(function (x) {
    return '- ' + x.Nom + (Number(x.Accompagnants) ? ', avec ' + x.NomsAccompagnants.split(' | ').join(', ') : '') +
      (evt.hebergement ? '\n  ' + chambresTxt_(chambresDe_(x)) + (x.Partage ? ' Chambre partagée avec ' + x.Partage + '.' : '') : '') +
      (evt.repasListe ? '\n  Repas : ' + (function (c) { var k = Object.keys(c); return k.length ? k.map(function (n) { return n + ' (' + libRepas_(evt, c[n]).join(', ') + ')'; }).join(', ') : 'aucun'; })(repasChoixDe_(x)) : '') + (x.Remarque ? '\n  Remarque : ' + x.Remarque : '');
  }).join('\n');
  var non = lignes.filter(function (x) { return x.Reponse === 'non'; }).map(function (x) { return x.Nom; });
  var sans = lignes.filter(function (x) { return !x.Reponse; }).map(function (x) { return x.Nom; });
  t += '\n\nNe viennent pas : ' + (non.length ? non.join(', ') : 'personne') + '\nSans réponse : ' + (sans.length ? sans.join(', ') : 'personne');
  if (section) return t.replace(/\n{3,}/g, '\n\n');
  t += (quotidien ? '\n\nVous recevrez ce point chaque jour jusqu’à la date limite, puis le récapitulatif final le lendemain.'
      : '\n\nLes réponses données sont désormais figées sur la page de réponse ; une modification passe par vous.') +
    ' Le détail reste disponible dans le Courrier e-mail, rubrique « Derniers envois ».';
  return t;
}

/* ---- Rappels : déclencheur quotidien (Déclencheurs > Ajouter > rappelsInscriptions > tous les jours, 8 h - 9 h) ---- */
function rappelsInscriptions() {
  try { rappelsDepot_(); } catch (e) { console.error('Relances du dépôt : ' + (e && e.stack || e)); }
  var envois = lire_('JournalEnvois').filter(function (r) { return r.Type === 'envoi' && r.Id && r.Evenement; });
  if (!envois.length) return;
  var lignes = lignesInsc_(), membres = null, journal = [], remplacee = invitationsRemplacees_(envois, lignes);
  envois.forEach(function (r) {
    var evt = evtDeLigne_(r);
    if (!evt) return;
    var j = joursAvant_(evt.date);
    var recent = Date.now() - (Number(r.Date) || 0) <= joursMs_(2);   // pas de rappel juste après l'invitation
    // Relance de ceux qui n'ont pas répondu : 3 jours avant la date limite s'il y en a une, sinon 7 jours avant l'événement
    var jl = evt.limite ? joursAvant_(evt.limite) : null;
    // Rappels à dates choisies : ceux dont la date est atteinte et pas encore envoyés à la personne (colonne Rappel7)
    var dues = evt.rappels ? evt.rappels.filter(function (d) { return d <= aujourdhui_(); }) : null;
    var aFaire = function (x) { var deja = String(x.Rappel7 || '').split(','); return dues.filter(function (d) { return deja.indexOf(d) < 0; }); };
    var j7 = !recent && (dues ? dues.length > 0 && j >= 0 : (jl === null ? j >= 2 && j <= 7 : jl >= 0 && jl <= 3));
    var j1 = j >= 0 && j <= 1;
    if (!j7 && !j1) return;
    var acces = accesPour_(r.Qui);
    if (!acces) return;
    var u = userFromRow_(acces, r.Qui);
    var casq = casquettesDe_(u).filter(function (c) { return c.code === r.Casquette; })[0];
    if (!casq) return;
    if (r.RepondreA) casq.repondreA = r.RepondreA;
    membres = membres || lireMembres_();
    var parId = {};
    membres.forEach(function (m) { parId[m.id] = m; });
    lignes.filter(function (x) { return x.EnvoiId === r.Id; }).forEach(function (x) {
      var cas = j1 && x.Reponse === 'oui' && !x.Rappel1 ? 'veille' : (j7 && !x.Reponse && !remplacee(x) && (dues ? aFaire(x).length > 0 : !x.Rappel7) ? 'relance' : '');
      if (!cas || !x.Email) return;
      var m = parId[x.Membre] || { id: x.Membre, nom: x.Nom, prenom: '', appel: 'Madame, Monsieur,', groupe: '' };
      var rp = nomsRepas_(x);
      var corps = cas === 'veille'
        ? '{appel}\n\nNous nous réjouissons de vous accueillir ' + (j === 0 ? 'aujourd’hui' : 'demain') + ' :\n\n**' + evt.titre + '**\n' + quandEvt_(evt) +
          (Number(x.Accompagnants) ? '\n\nVous serez accompagné(e) de : ' + x.NomsAccompagnants.split(' | ').join(', ') + '.' : '') +
          (evt.repas ? '\n\n' + (rp.length ? repasTxt_(evt.repas) + ' : ' + rp.length + ' couvert' + (rp.length > 1 ? 's' : '') + ' réservé' + (rp.length > 1 ? 's' : '') + ' (' + rp.join(', ') + ').' : 'Vous n’êtes pas inscrit(e) au repas.') : '') +
          (evt.hebergement ? '\n\n' + chambresTxt_(chambresDe_(x)) : '') + '\n\n{politesse}'
        : '{appel}\n\nNous n’avons pas encore reçu votre réponse pour l’événement ci-dessous. Merci de nous dire si vous serez des nôtres, d’un simple clic' +
          (evt.limite ? ', au plus tard le ' + dateEvt_(evt.limite) + '.' : '.') +
          (evt.repas && !repasFerme_(evt) ? ' L’inscription au repas est possible jusqu’au ' + dateEvt_(evt.repas.limite) + '.' : '') + '\n\n{politesse}';
      var P = { casq: casq, objet: (cas === 'veille' ? 'Rappel : ' : 'Votre réponse : ') + evt.titre, corps: corps, pj: { ids: [], noms: [], blobs: [] }, suivi: adresseSuivi_(r.Id), evt: cas === 'relance' ? evt : null };
      try {
        expedier_(P, x.Email, composerMail_(u, P, m, URL_INSCRIPTION + '?t=' + jetonInsc_(r.Id, x.Membre)), P.objet);
        majInsc_(x._ligne, cas === 'veille' ? { Rappel1: aujourdhui_() } : { Rappel7: dues ? String(x.Rappel7 || '').split(',').filter(Boolean).concat(aFaire(x)).join(',') : aujourdhui_() });
        journal.push(cas + ' ' + r.Id + ' ' + x.Nom);
      } catch (e) { console.error('Rappel non envoyé à ' + x.Nom + ' : ' + e); }
    });
  });
  // Récapitulatif du repas à l'auteur, le lendemain de la date limite
  envois.forEach(function (r) {
    var evt = evtDeLigne_(r);
    if (!evt || !evt.repas || !repasFerme_(evt) || joursAvant_(evt.date) < 0) return;
    var props = PropertiesService.getScriptProperties(), cle = 'recapRepas:' + r.Id;
    if (props.getProperty(cle)) return;
    var ins = lignesInsc_().filter(function (x) { return x.EnvoiId === r.Id && x.Reponse === 'oui'; });
    var noms = [];
    ins.forEach(function (x) { nomsRepas_(x).forEach(function (n) { noms.push(n + (n === x.Nom ? '' : ' (avec ' + x.Nom + ')')); }); });
    var prix = parseFloat(String(evt.repas.prix).replace(',', '.').replace(/[^\d.]/g, ''));
    var corps = 'Bonjour,\n\nLes inscriptions au repas sont closes.\n\n' + evt.titre + '\n' + quandEvt_(evt) + '\n' + repasTxt_(evt.repas) + '\n\n' +
      'Couverts : ' + noms.length + (isFinite(prix) && prix > 0 ? ' (montant attendu : ' + (Math.round(prix * noms.length * 100) / 100) + ' €)' : '') + '\n\n' +
      (noms.length ? noms.map(function (n) { return '- ' + n; }).join('\n') : '(aucune inscription)') +
      '\n\nPersonnes attendues à l’événement : ' + ins.reduce(function (t, x) { return t + 1 + (Number(x.Accompagnants) || 0); }, 0) + '.\nLe détail reste disponible dans le Courrier e-mail, rubrique « Derniers envois ».';
    try {
      GmailApp.sendEmail(r.Qui, 'Repas - ' + evt.titre + ' : ' + noms.length + ' couvert' + (noms.length > 1 ? 's' : ''), corps, { from: CONFIG.ENVOI_ALIAS, name: 'Courrier e-mail OESSH' });
      props.setProperty(cle, aujourdhui_());
      journal.push('récap repas ' + r.Id);
    } catch (e) { console.error('Récapitulatif repas non envoyé : ' + e); }
  });
  // Plus de point quotidien des inscriptions (supprimé à la demande de Jean-Baptiste, 25/11/2026) :
  // seul le récapitulatif final part, le lendemain de la date limite.
  var listes = listesSuivi_(envois), props = PropertiesService.getScriptProperties();
  // Récapitulatif complet, le lendemain de la date limite : un par liste (envois d'une même liste réunis)
  listes.forEach(function (L) {
    var evt = L.evt;
    if (!evt || !limitePassee_(evt) || joursAvant_(evt.date) < 0) return;
    var cle = 'recapLimite:' + L.r.Ids[0];
    if (L.r.Ids.some(function (id) { return props.getProperty('recapLimite:' + id); })) return;
    try {
      GmailApp.sendEmail(destSuivi_(L.r, evt), 'Inscriptions closes - ' + evt.titre + (evt.categorie ? ' (' + evt.categorie + ')' : ''), bilanTexte_(L.r, evt), optsSuivi_(evt));
      props.setProperty(cle, aujourdhui_());
      journal.push('récap date limite ' + L.cle);
    } catch (e) { console.error('Récapitulatif non envoyé : ' + e); }
  });
  if (journal.length) journal_('système', 'inscriptions.rappels', journal.length + ' rappel(s) : ' + journal.slice(0, 20).join(', '));
}

/* ======================= Dépôt des présentations du week-end de retraite ======================= */
/* Page publique espace/depot/ : chaque intervenant reçoit un lien personnel signé (?t=…), sans connexion ni compte Google.
   La page affiche ses interventions ; il choisit l'intervention et envoie son fichier. Le serveur le nomme
   lui-même « NN - Jour HHhMM - Nom - Titre.ext » (le numéro range les fichiers dans l'ordre du programme)
   et le range dans le dossier Drive du compte du script (propriété RET_DEPOT_DOSSIER_ID, créé au premier dépôt).
   Chaque dépôt est signalé par e-mail au premier administrateur. Liens et état des dépôts : action depot.liste (administrateurs). */
var URL_DEPOT = 'https://luxembourg.oessh.lu/espace/depot/';
var DEPOT_MAX = 35 * 1024 * 1024;   // 35 Mo par fichier (limite d'une requête Apps Script : 50 Mo, encodage compris)
var DEPOT_LIMITE = 'samedi 2 janvier 2027';
var DEPOT_TYPES = {
  pdf: 'application/pdf', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pps: 'application/vnd.ms-powerpoint', ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  odp: 'application/vnd.oasis.opendocument.presentation', key: 'application/x-iwork-keynote-sffkey',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg'
};
var DEPOT_PERSONNES = {
  klein: 'Jacques Klein', buyse: 'Joris Buyse', cranfield: 'Tom Cranfield', decillia: 'Serge de Cillia', mulbach: 'Carlo Mulbach',
  jabre: 'Fatine Jabre', niedercorn: 'Jean-Baptiste Niedercorn', neckebroeck: 'Dominique Neckebroeck', ducorroy: 'Matthieu Ducorroy',
  scart: 'Isabelle Scart', schmit: 'Renée Schmit', simpson: 'William Simpson', bache: 'Claude Bache'
};
var DEPOT_CRENEAUX = [
  { n: '01', p: 'klein', jour: 'Samedi', h: '10h00', quand: 'samedi 9 janvier, 10h00', titre: 'Mot de bienvenue et programme' },
  { n: '02', p: 'buyse', jour: 'Samedi', h: '10h15', quand: 'samedi 9 janvier, 10h15-11h15', titre: 'Actualité des chrétiens en Terre sainte' },
  { n: '03', p: 'klein', jour: 'Samedi', h: '11h15', quand: 'samedi 9 janvier, 11h15-12h15', titre: 'PLJ et pèlerinage' },
  { n: '04', p: 'klein', jour: 'Samedi', h: '13h30', quand: 'samedi 9 janvier, 13h30-14h30', titre: "Statuts de l'OESSH" },
  { n: '05', p: 'cranfield', jour: 'Samedi', h: '14h30', quand: 'samedi 9 janvier, 14h30-14h45', titre: 'Témoignage' },
  { n: '06', p: 'decillia', jour: 'Samedi', h: '14h45', quand: 'samedi 9 janvier, 14h45-15h00', titre: "Statuts de l'Asbl et Fondation Sainte-Irmine" },
  { n: '07', p: 'mulbach', jour: 'Samedi', h: '16h00', quand: 'samedi 9 janvier, 16h00-17h00', titre: 'Implication et coopération, projets' },
  { n: '08', p: 'jabre', jour: 'Samedi', h: '17h00', quand: 'samedi 9 janvier, 17h00-17h15', titre: 'Témoignage' },
  { n: '09', p: 'klein', jour: 'Samedi', h: '17h15', quand: 'samedi 9 janvier, 17h15-17h30', titre: 'Normes de comportement' },
  { n: '10', p: 'niedercorn', jour: 'Samedi', h: '17h30', quand: 'samedi 9 janvier, 17h30-18h00', titre: 'Message du Pape lors du Jubilé' },
  { n: '11', p: 'neckebroeck', jour: 'Samedi', h: '19h00', quand: 'samedi 9 janvier, 19h00-20h00', titre: 'Le chevalier et la dame dans la société actuelle' },
  { n: '12', p: 'ducorroy', jour: 'Samedi', h: '20h00', quand: 'samedi 9 janvier, 20h00', titre: 'Témoignage' },
  { n: '13', p: 'scart', jour: 'Samedi', h: '20h15', quand: 'samedi 9 janvier, 20h15', titre: 'Témoignage' },
  { n: '14', p: 'klein', jour: 'Dimanche', h: '09h00', quand: 'dimanche 10 janvier, 9h00', titre: 'Histoire de la Lieutenance' },
  { n: '15', p: 'schmit', jour: 'Dimanche', h: '10h30', quand: 'dimanche 10 janvier, 10h30-11h30', titre: "Le défi de l'Évangélisation" },
  { n: '16', p: 'simpson', jour: 'Dimanche', h: '11h30', quand: 'dimanche 10 janvier, 11h30-12h00', titre: 'Conférences sur la Terre sainte' },
  { n: '17', p: 'buyse', jour: 'Dimanche', h: '13h00', quand: 'dimanche 10 janvier, 13h00-14h00', titre: 'Histoire de la chrétienté en Terre sainte' },
  { n: '18', p: 'bache', jour: 'Dimanche', h: '14h00', quand: 'dimanche 10 janvier, 14h00', titre: 'Religiosité du Chevalier et de la Dame' }
];
function jetonDepot_(p) { return 'd.' + p + '.' + hash_(secretInsc_() + '|depot|' + p).slice(0, 20); }
function lireJetonDepot_(t) {
  var x = String(t || '').split('.');
  if (x.length !== 3 || x[0] !== 'd' || !DEPOT_PERSONNES[x[1]] || jetonDepot_(x[1]) !== String(t)) throw refus_('Ce lien de dépôt n’est pas valide. Utilisez le lien reçu par e-mail.', 'lien');
  return x[1];
}
var DEPOT_COURT = { decillia: 'de Cillia' };   // nom de famille dans le nom du fichier, quand il ne se déduit pas du dernier mot
function depotBase_(c) { return c.n + ' - ' + c.jour + ' ' + c.h + ' - ' + (DEPOT_COURT[c.p] || DEPOT_PERSONNES[c.p].split(' ').slice(-1)[0]) + ' - ' + c.titre; }
var DOSSIER_DEPOT_ = null;   // gardé le temps d'une requête
function dossierDepot_() {
  if (DOSSIER_DEPOT_) return DOSSIER_DEPOT_;
  DOSSIER_DEPOT_ = dossierDepotTrouver_();
  return DOSSIER_DEPOT_;
}
function dossierDepotTrouver_() {
  var id = prop_('RET_DEPOT_DOSSIER_ID');
  if (id) { try { var d0 = DriveApp.getFolderById(id); if (!d0.isTrashed || !d0.isTrashed()) return d0; } catch (e) { /* dossier supprimé : on le recrée */ } }
  var d = DriveApp.createFolder('Week-end de retraite 2027 - Présentations des intervenants');
  PropertiesService.getScriptProperties().setProperty('RET_DEPOT_DOSSIER_ID', d.getId());
  return d;
}
/** Tous les fichiers du dossier, lus en une seule fois et rangés par numéro d'intervention (« NN - … »). */
function depotTous_() {
  var it = dossierDepot_().getFiles(), parN = {};
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed()) continue;
    var nom = f.getName(), n = nom.slice(0, 2);
    if (nom.slice(2, 5) !== ' - ') continue;
    (parN[n] = parN[n] || []).push({ id: f.getId(), nom: nom, taille: f.getSize ? f.getSize() : 0, le: f.getDateCreated ? f.getDateCreated().getTime() : 0 });
  }
  Object.keys(parN).forEach(function (n) { parN[n].sort(function (a, b) { return a.nom < b.nom ? -1 : 1; }); });
  return parN;
}
/** Fichiers déposés pour un créneau ; « tous » (résultat de depotTous_) évite de relire le dossier. */
function depotFichiers_(c, tous) { return ((tous || depotTous_())[c.n] || []).slice(); }
function depotVue_(c, tous) { return { n: c.n, quand: c.quand, titre: c.titre, fichier: depotBase_(c), fichiers: depotFichiers_(c, tous) }; }
function depotLire_(req) {
  var p = lireJetonDepot_(req.t);
  return { ok: true, nom: DEPOT_PERSONNES[p], limite: DEPOT_LIMITE, max: DEPOT_MAX,
    creneaux: (function (tous) { return DEPOT_CRENEAUX.filter(function (c) { return c.p === p; }).map(function (c) { return depotVue_(c, tous); }); })(depotTous_()) };
}
function depotDeposer_(req) {
  var p = lireJetonDepot_(req.t);
  var c = DEPOT_CRENEAUX.filter(function (x) { return x.p === p && x.n === String(req.n || ''); })[0];
  if (!c) throw refus_('Intervention introuvable.', 'introuvable');
  var ext = ((String(req.nom || '').match(/\.([A-Za-z0-9]+)$/) || [])[1] || '').toLowerCase();
  var type = DEPOT_TYPES[ext];
  if (!type) throw refus_('Type de fichier non accepté : PowerPoint, Keynote, PDF, Word, image, vidéo MP4/MOV ou MP3.', 'donnees');
  var b64 = String(req.contenu || '');
  if (!b64 || b64.length > Math.ceil(DEPOT_MAX / 3) * 4 + 8) throw refus_('Fichier trop lourd : 35 Mo au maximum. Pour un fichier plus lourd, répondez à l’e-mail reçu.', 'donnees');
  var octets = Utilities.base64Decode(b64);
  if (!octets.length || octets.length > DEPOT_MAX) throw refus_('Fichier vide ou trop lourd : 35 Mo au maximum.', 'donnees');
  return verrou_(function () {
    var base = depotBase_(c), dossier = dossierDepot_(), nom = base + '.' + ext, i = 2;
    var pris = depotFichiers_(c).map(function (f) { return f.nom; });
    while (pris.indexOf(nom) > -1) nom = base + ' (' + (i++) + ').' + ext;
    var f = dossier.createFile(Utilities.newBlob(octets, type, nom));
    f.setDescription('depot:' + c.n + ' intervenant:' + p + ' original:' + texte_(req.nom, 150));
    journal_(DEPOT_PERSONNES[p], 'depot.deposer', nom);
    try {
      MailApp.sendEmail({ to: CONFIG.ADMINS_INITIAUX[0].emails[0], name: CONFIG.NOM_EXPEDITEUR,
        subject: 'Dépôt reçu : ' + nom,
        body: DEPOT_PERSONNES[p] + ' a déposé « ' + nom + ' » (' + Math.round(octets.length / 1024) + ' Ko) pour le week-end de retraite.\n\nDossier : ' + dossier.getUrl() });
    } catch (e) { /* l'avis est facultatif */ }
    return { ok: true, nom: nom, creneau: depotVue_(c) };
  });
}
/** Retire un fichier déposé par l'intervenant lui-même (corbeille de Drive, 30 jours). */
function depotRetirer_(req) {
  var p = lireJetonDepot_(req.t);
  var c = DEPOT_CRENEAUX.filter(function (x) { return x.p === p && x.n === String(req.n || ''); })[0];
  if (!c) throw refus_('Intervention introuvable.', 'introuvable');
  var f = depotFichiers_(c).filter(function (x) { return x.id === String(req.id || ''); })[0];
  if (!f) throw refus_('Fichier introuvable.', 'introuvable');
  return verrou_(function () {
    DriveApp.getFileById(f.id).setTrashed(true);
    journal_(DEPOT_PERSONNES[p], 'depot.retirer', f.nom);
    return { ok: true, creneau: depotVue_(c) };
  });
}
/** Organisateurs du week-end et gestionnaires : liens personnels de chaque intervenant et état des dépôts. */
function depotListe_(u) {
  if (!(u.admin || u.gestion || u[PROJETS.ret.droit] === 'organisateur')) throw refus_('Réservé aux organisateurs du week-end.', 'droits');
  var personnes = Object.keys(DEPOT_PERSONNES).map(function (p) { return { p: p, nom: DEPOT_PERSONNES[p], lien: URL_DEPOT + '?t=' + jetonDepot_(p) }; });
  return { ok: true, dossier: dossierDepot_().getUrl(), personnes: personnes, sansSupport: depotSansSupport_(), relances: DEPOT_RELANCES,
    creneaux: (function (tous) { return DEPOT_CRENEAUX.map(function (c) { var v = depotVue_(c, tous); v.intervenant = DEPOT_PERSONNES[c.p]; return v; }); })(depotTous_()) };
}

/* ---------- Relances automatiques du dépôt ---------- */
/* Lancées par le déclencheur quotidien « rappelsInscriptions » : aux dates DEPOT_RELANCES (la dernière = jour de la date limite),
   chaque intervenant à qui il manque au moins une intervention (ni fichier déposé, ni « pas de support » coché par un organisateur)
   reçoit une relance en réponse au courriel « (Suite) … votre lien personnel de dépôt » (même objet précédé de « Re: »),
   au nom et avec la signature de l'auteur de ce courriel, avec son lien personnel. Un récapitulatif part ensuite à l'auteur. */
var DEPOT_RELANCES = ['2026-12-15', '2026-12-22', '2026-12-29', '2027-01-02'];
var DEPOT_OBJET_SUITE = 'votre lien personnel de dépôt';
var DEPOT_EXTERNES = { neckebroeck: { email: 'dominique.neckebroeck@wanadoo.fr', appel: 'Cher Confrère,' }, schmit: { email: 'directrice.cfd@cathol.lu', appel: 'Madame,' } };
/** Interventions marquées « pas de support » par les organisateurs (numéros séparés par des virgules). */
function depotSansSupport_() { return prop_('RET_DEPOT_SANS_SUPPORT').split(',').filter(Boolean); }
function depotMarquer_(u, req) {
  if (!(u.admin || u.gestion || u[PROJETS.ret.droit] === 'organisateur')) throw refus_('Réservé aux organisateurs du week-end.', 'droits');
  var n = String(req.n || '');
  if (!DEPOT_CRENEAUX.some(function (c) { return c.n === n; })) throw refus_('Intervention introuvable.', 'introuvable');
  var l = depotSansSupport_().filter(function (x) { return x !== n; });
  if (req.sansSupport) l.push(n);
  PropertiesService.getScriptProperties().setProperty('RET_DEPOT_SANS_SUPPORT', l.sort().join(','));
  journal_(u.email, 'depot.marquer', n + (req.sansSupport ? ' : pas de support' : ' : support attendu'));
  return { ok: true, sansSupport: l };
}
/** Interventions encore attendues pour un intervenant. */
function depotManquants_(p, tous) {
  var sans = depotSansSupport_();
  tous = tous || depotTous_();
  return DEPOT_CRENEAUX.filter(function (c) { return c.p === p && sans.indexOf(c.n) < 0 && !depotFichiers_(c, tous).length; });
}
function rappelsDepot_() {
  var auj = aujourdhui_(), props = PropertiesService.getScriptProperties();
  var dues = DEPOT_RELANCES.filter(function (d) { return d <= auj && !props.getProperty('depotRelance:' + d); });
  if (!dues.length) return;
  dues.forEach(function (d) { props.setProperty('depotRelance:' + d, auj); });   // une date manquée n'est rattrapée qu'une fois
  if (auj > DEPOT_RELANCES[DEPOT_RELANCES.length - 1]) return;
  var suite = lire_('JournalEnvois').filter(function (r) { return r.Type === 'envoi' && String(r.Objet).indexOf(DEPOT_OBJET_SUITE) > -1; })
    .sort(function (a, b) { return Number(b.Date) - Number(a.Date); })[0];
  if (!suite) return;
  var acces = accesPour_(suite.Qui);
  if (!acces) return;
  var u = userFromRow_(acces, suite.Qui);
  var casq = casquettesDe_(u).filter(function (c) { return c.code === suite.Casquette; })[0];
  if (!casq) return;
  if (suite.RepondreA) casq.repondreA = suite.RepondreA;
  var recus = [];
  try { recus = JSON.parse(suite.Destinataires || '[]'); } catch (e) { recus = []; }
  var tous = depotTous_(), membres = null, dernier = auj >= DEPOT_RELANCES[DEPOT_RELANCES.length - 1], faits = [], echecs = [];
  Object.keys(DEPOT_PERSONNES).forEach(function (p) {
    var manque = depotManquants_(p, tous);
    if (!manque.length) return;
    var nom = DEPOT_PERSONNES[p];
    // Adresse : celle du courriel « (Suite) », sinon le fichier des membres, sinon les personnes hors liste connues
    var r = recus.filter(function (x) { return memeNom_(x[0], nom); })[0];
    membres = membres || lireMembres_();
    var m = membres.filter(function (x) { return memeNom_((x.prenom ? x.prenom + ' ' : '') + x.nom, nom); })[0];
    var ext = DEPOT_EXTERNES[p];
    var email = r ? r[1] : m ? m.email : ext ? ext.email : '';
    if (!email) { echecs.push(nom + ' (pas d’adresse)'); return; }
    var dest = m || { id: 'x' + p, nom: nom.split(' ').slice(1).join(' '), prenom: nom.split(' ')[0], appel: ext ? ext.appel : 'Madame, Monsieur,', civilite: '' };
    var corps = '{appel}\n\n' + (dernier ? 'C’est aujourd’hui la date limite pour déposer les supports du week-end de formation des 9 et 10 janvier. ' : 'Petit rappel pour le week-end de formation des 9 et 10 janvier. ') +
      'Je n’ai pas encore reçu votre support pour :\n\n' +
      manque.map(function (c) { return '- **' + c.quand.charAt(0).toUpperCase() + c.quand.slice(1) + '** : ' + c.titre; }).join('\n') +
      '\n\nVous pouvez le déposer avec votre lien personnel, sans compte ni mot de passe :\n' + URL_DEPOT + '?t=' + jetonDepot_(p) +
      (dernier ? '' : '\n\nMerci de le faire au plus tard le **' + DEPOT_LIMITE + '**.') +
      '\n\nSi vous n’avez pas de support à projeter, un simple mot de réponse me permettra de le noter.\n\n{politesse}';
    var P = { casq: casq, objet: 'Re: ' + suite.Objet, corps: corps, pj: { ids: [], noms: [], blobs: [] }, suivi: suite.Id ? adresseSuivi_(suite.Id) : '', evt: null, perso: [] };
    try { expedier_(P, email, composerMail_(u, P, dest, ''), P.objet); faits.push(nom + ' (' + manque.map(function (c) { return c.n; }).join(', ') + ')'); }
    catch (e) { echecs.push(nom); console.error('Relance dépôt non envoyée à ' + nom + ' : ' + e); }
  });
  journal_('automatique', 'depot.relance', auj + ' : ' + faits.length + ' relance(s)' + (echecs.length ? ', échecs : ' + echecs.join(', ') : ''));
  try {
    GmailApp.sendEmail(suite.Qui, 'Dépôt des présentations : ' + (faits.length ? faits.length + ' relance' + (faits.length > 1 ? 's' : '') + ' envoyée' + (faits.length > 1 ? 's' : '') : 'tout est arrivé'),
      'Bonjour,\n\n' + (faits.length ? 'Relance du ' + auj + ' envoyée à :\n' + faits.map(function (x) { return '- ' + x; }).join('\n') : 'Toutes les interventions ont un support déposé ou sont marquées « pas de support » : aucune relance envoyée.') +
      (echecs.length ? '\n\nNon envoyées : ' + echecs.join(', ') : '') + '\n\nDossier des présentations : ' + dossierDepot_().getUrl(),
      { from: CONFIG.ENVOI_ALIAS, name: 'Courrier e-mail OESSH' });
  } catch (e) { console.error('Récapitulatif des relances non envoyé : ' + e); }
}
/** Organisateurs : télécharger un fichier déposé (contenu en base64, comme les documents du carnet). */
function depotTelecharger_(u, id) {
  if (!(u.admin || u.gestion || u[PROJETS.ret.droit] === 'organisateur')) throw refus_('Réservé aux organisateurs du week-end.', 'droits');
  var f;
  try { f = DriveApp.getFileById(String(id || '')); } catch (e) { f = null; }
  var dossier = dossierDepot_().getId(), dedans = false;
  if (f) { var it = f.getParents(); while (it.hasNext()) if (it.next().getId() === dossier) dedans = true; }
  if (!f || !dedans || f.isTrashed()) throw refus_('Fichier introuvable.', 'introuvable');
  var b = f.getBlob();
  return { ok: true, nom: f.getName(), type: b.getContentType(), contenu: Utilities.base64Encode(b.getBytes()) };
}
