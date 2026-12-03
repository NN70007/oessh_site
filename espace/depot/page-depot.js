/* Dépôt des présentations du week-end de formation et de retraite.
   Le lien personnel (?t=…) suffit : aucune connexion ni compte Google. Le serveur nomme lui-même chaque fichier
   (numéro d'ordre, jour, heure, nom, titre) et le range dans le dossier des organisateurs. */
(function () {
"use strict";
var CFG = window.ESPACE_CONFIG || {};
var T = new URLSearchParams(location.search).get("t") || "";
var D = null;
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function mo(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " Mo" : Math.max(1, Math.round(n / 1024)) + " Ko"; }

function api(action, data) {
  return fetch(CFG.API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ action: action, t: T }, data || {})), redirect: "follow" })
    .then(function (r) { return r.json(); }, function () { throw { message: "Impossible de joindre le serveur. Vérifiez votre connexion internet." }; })
    .then(function (o) { if (!o.ok) throw { message: o.error || "Erreur." }; return o; });
}

function carte(c) {
  var f = c.fichiers || [];
  return '<div class="dp-c" data-n="' + esc(c.n) + '"><h2>' + esc(c.titre) + '</h2><div class="q">' + esc(c.quand.charAt(0).toUpperCase() + c.quand.slice(1)) + "</div>" +
    (f.length ? f.map(function (x) { return '<div class="dp-f"><span class="n">' + esc(x.nom) + (x.taille ? " (" + mo(x.taille) + ")" : "") + '</span><button type="button" data-retirer="' + esc(x.id) + '">Retirer</button></div>'; }).join("")
      : '<div class="dp-vide">Aucun fichier déposé pour l’instant.</div>') +
    '<label class="dp-envoi">' + (f.length ? "Ajouter un autre fichier" : "Choisir et envoyer mon fichier") + '<input type="file" accept=".pdf,.ppt,.pptx,.pps,.ppsx,.odp,.key,.doc,.docx,.jpg,.jpeg,.png,.mp4,.mov,.mp3"></label>' +
    '<div class="dp-glisser">ou glissez-déposez le fichier ici</div><div class="dp-msg"></div></div>';
}

function dessiner() {
  var plusieurs = D.creneaux.length > 1;
  $("contenu").innerHTML = '<div class="dp-intro"><p class="eyebrow">Week-end de formation · 9 et 10 janvier 2027</p><h1>Bonjour ' + esc(D.nom) + "</h1>" +
    "Déposez ici le support que vous projetterez" + (plusieurs ? ", intervention par intervention" : "") + ". Il sera installé sur l’ordinateur relié au projecteur des Sœurs franciscaines.<br>" +
    "Merci de le faire <b>au plus tard le " + esc(D.limite) + "</b>. Choisissez le fichier ou glissez-le sur l’intervention. Le nom du fichier est attribué automatiquement : vous n’avez rien à renommer.</div>" +
    D.creneaux.map(carte).join("") +
    '<p class="dp-note">Formats acceptés : PowerPoint, Keynote, PDF, Word, images, vidéo MP4 ou MOV, MP3 ; ' + mo(D.max) + " au maximum par fichier. " +
    "Vous pouvez revenir sur cette page avec le même lien pour ajouter ou remplacer un fichier. Pour un fichier plus lourd ou en cas de difficulté, répondez simplement à l’e-mail reçu.</p>";
}

function majCarte(c) {
  var vieux = document.querySelector('.dp-c[data-n="' + c.n + '"]');
  var tmp = document.createElement("div"); tmp.innerHTML = carte(c);
  vieux.parentNode.replaceChild(tmp.firstChild, vieux);
  return document.querySelector('.dp-c[data-n="' + c.n + '"]');
}
function msg(box, cls, txt) { var m = box.querySelector(".dp-msg"); m.className = "dp-msg " + cls; m.textContent = txt; }

function envoyer(box, fichier) {
  var n = box.getAttribute("data-n"), lab = box.querySelector(".dp-envoi");
  if (fichier.size > D.max) { msg(box, "ko", "Ce fichier fait " + mo(fichier.size) + " : la limite est de " + mo(D.max) + ". Répondez à l’e-mail reçu pour nous le faire parvenir autrement."); return; }
  lab.classList.add("occupe"); lab.querySelector("input").disabled = true;
  msg(box, "en", "Envoi de « " + fichier.name + " » (" + mo(fichier.size) + ") en cours… Ne fermez pas cette page.");
  var lecteur = new FileReader();
  lecteur.onerror = function () { lab.classList.remove("occupe"); lab.querySelector("input").disabled = false; msg(box, "ko", "Le fichier n’a pas pu être lu."); };
  lecteur.onload = function () {
    var b64 = String(lecteur.result).split(",")[1] || "";
    api("depot.deposer", { n: n, nom: fichier.name, contenu: b64 }).then(function (o) {
      msg(majCarte(o.creneau), "ok", "Merci ! Votre fichier est bien arrivé, sous le nom « " + o.nom + " ».");
    }, function (e) {
      lab.classList.remove("occupe"); lab.querySelector("input").disabled = false; msg(box, "ko", e.message);
    });
  };
  lecteur.readAsDataURL(fichier);
}

document.addEventListener("change", function (ev) {
  var inp = ev.target;
  if (inp.type !== "file" || !inp.files || !inp.files[0]) return;
  envoyer(inp.closest(".dp-c"), inp.files[0]);
});
/* Glisser-déposer : chaque carte accepte un fichier lâché dessus */
function cible(ev) { var c = ev.target && ev.target.closest ? ev.target.closest(".dp-c") : null; return c && !c.querySelector(".dp-envoi.occupe") ? c : null; }
["dragenter", "dragover"].forEach(function (t) {
  document.addEventListener(t, function (ev) {
    if (!ev.dataTransfer || Array.prototype.indexOf.call(ev.dataTransfer.types || [], "Files") < 0) return;
    ev.preventDefault();   // empêche le navigateur d'ouvrir le fichier, même lâché à côté d'une carte
    var c = cible(ev);
    ev.dataTransfer.dropEffect = c ? "copy" : "none";
    Array.prototype.forEach.call(document.querySelectorAll(".dp-c.survol"), function (x) { if (x !== c) x.classList.remove("survol"); });
    if (c) c.classList.add("survol");
  });
});
document.addEventListener("dragleave", function (ev) {
  var c = cible(ev);
  if (c && !c.contains(ev.relatedTarget)) c.classList.remove("survol");
});
document.addEventListener("drop", function (ev) {
  if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
  ev.preventDefault();
  Array.prototype.forEach.call(document.querySelectorAll(".dp-c.survol"), function (x) { x.classList.remove("survol"); });
  var c = cible(ev);
  if (!c) return;
  if (ev.dataTransfer.files.length > 1) { msg(c, "ko", "Un seul fichier à la fois, s’il vous plaît."); return; }
  envoyer(c, ev.dataTransfer.files[0]);
});

document.addEventListener("click", function (ev) {
  var b = ev.target.closest("[data-retirer]");
  if (!b) return;
  var box = b.closest(".dp-c");
  b.disabled = true;
  api("depot.retirer", { n: box.getAttribute("data-n"), id: b.getAttribute("data-retirer") }).then(function (o) {
    msg(majCarte(o.creneau), "ok", "Fichier retiré.");
  }, function (e) { b.disabled = false; msg(box, "ko", e.message); });
});

if (!T) { $("contenu").innerHTML = '<div class="dp-msg ko" style="display:block">Ce lien est incomplet. Utilisez le lien reçu par e-mail.</div>'; return; }
api("depot.lire").then(function (o) { D = o; dessiner(); }, function (e) {
  $("contenu").innerHTML = '<div class="dp-msg ko" style="display:block">' + esc(e.message) + "</div>";
});
})();
