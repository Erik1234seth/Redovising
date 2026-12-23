// ─── Google Drive-länkar i kundens mejl ───────────────────────────────────────
// Länkar kunden till en mapp eller fil på Google Drive i stället för att bifoga
// hämtas filerna och sparas som underlag, samma väg som bilagorna
// (uploadOneFile i save-attachments.gs). Anropas från checkInbox.
//
//  - Undermappar tas med. Undermappens namn läggs först i filnamnet, för kunder
//    skriver där saker som "betalt med privat konto".
//  - Google-dokument och presentationer sparas som PDF, kalkylark som Excel.
//  - Bara kunder med konto.
//  - Servern känner igen Drive-filens id, så samma fil sparas en gång även om
//    mappen länkas igen.
//  - Går länken inte att öppna provas den igen några gånger. Sedan går mejlet
//    vidare, och AI:n får veta att den ska be kunden ändra delningen.
//
// Körs som erik@enklabokslut.se: både mappar som är öppna för alla med länken
// och mappar som bara delats med den adressen går att läsa.
//
// EFTER INKLISTRING: kör testaDrive() direkt och godkänn behörigheten till
// Drive. Tills det är gjort står alla utlösare i projektet stilla.

var DRIVE_MAX_ATTEMPTS = 3;
var DRIVE_MAX_FILER = 300;
var DRIVE_MAX_DJUP = 5;
/** Apps Script klarar inte större filer än 50 MB. */
var DRIVE_MAX_BYTES = 45 * 1024 * 1024;
/** En körning får ta 6 minuter. Det som inte hinns med tas nästa gång. */
var DRIVE_MAX_MS = 4 * 60 * 1000;
var DRIVE_KORNING_START = Date.now();

/** Var citatet av tidigare mejl börjar. Länkar där har vi redan tagit hand om. */
var DRIVE_CITAT_START = /class\s*=\s*["']?[^"'>]*\b(gmail_quote|moz-cite-prefix|yahoo_quoted)\b|<blockquote\b|id\s*=\s*["']?(divRplyFwdMsg|appendonsend)\b/i;

/** Drive-länkarna i kundens egen text: [{ url, id, nyckel }]. I vidarebefordrade mejl läses allt. */
function getDriveLinks(message) {
  var html = message.getBody() || '';
  var slut = html.search(DRIVE_CITAT_START);
  if (slut !== -1 && !/^\s*(fwd?|vb|vs)\s*:/i.test(message.getSubject() || '')) html = html.slice(0, slut);

  var sett = {};
  var lankar = [];
  (html.match(/https?:\/\/(?:drive|docs)\.google\.com\/[^\s"'<>]+/gi) || []).forEach(function (ra) {
    var url = ra.replace(/&amp;/g, '&');
    var id = url.match(/\/folders\/([\w-]{20,})/) || url.match(/\/d\/([\w-]{20,})/) || url.match(/[?&]id=([\w-]{20,})/);
    if (!id || sett[id[1]] || /\/forms\//.test(url)) return;
    sett[id[1]] = true;
    var nyckel = url.match(/[?&]resourcekey=([\w-]+)/i);
    lankar.push({ url: url, id: id[1], nyckel: nyckel ? nyckel[1] : null });
  });
  return lankar;
}

/**
 * Hämtar filerna bakom länkarna i kundens obehandlade mejl. klar är false när
 * mejlet ska lämnas obehandlat och tas om vid nästa körning.
 */
function saveThreadDrive(config, messages) {
  var ut = { klar: true, hamtade: 0, lasta: [], misslyckade: [] };
  var nya = 0;
  var tidenSlut = false;

  for (var m = 0; m < messages.length && !tidenSlut; m++) {
    var lankar = getDriveLinks(messages[m]);
    for (var l = 0; l < lankar.length && !tidenSlut; l++) {
      var r = saveDriveLink(config, messages[m].getId(), extractEmail(messages[m].getFrom()), lankar[l]);
      ut.hamtade += r.hamtade;
      nya += r.nya;
      ut.misslyckade = ut.misslyckade.concat(r.misslyckade);
      if (r.last) ut.lasta.push(lankar[l].url);
      tidenSlut = r.tidenSlut;
    }
  }

  if (!tidenSlut && !ut.lasta.length && !ut.misslyckade.length) return ut;

  // Stor mapp som tar flera körningar: fortsätt så länge det går framåt
  if (tidenSlut && nya > 0) {
    console.log('Drive: ' + nya + ' filer sparade, resten tas nästa körning.');
    ut.klar = false;
    return ut;
  }

  var cache = CacheService.getScriptCache();
  var key = 'drive-attempts:' + messages[messages.length - 1].getId();
  var attempts = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(attempts), 6 * 60 * 60);
  ut.klar = attempts >= DRIVE_MAX_ATTEMPTS;
  console.warn('Drive: ' + ut.lasta.length + ' länkar gick inte att öppna och ' + ut.misslyckade.length + ' filer gick inte att hämta, försök '
    + attempts + ' av ' + DRIVE_MAX_ATTEMPTS + (ut.klar ? '. Går vidare med mejlet.' : ''));
  return ut;
}

/** Sparar filerna bakom en länk. */
function saveDriveLink(config, messageId, senderEmail, lank) {
  var ut = { hamtade: 0, nya: 0, misslyckade: [], last: false, tidenSlut: false };
  var filer = listDriveFiles(lank);
  if (!filer) { ut.last = true; return ut; }
  if (filer.fler) ut.misslyckade.push('Mappen har fler än ' + DRIVE_MAX_FILER + ' filer');
  ut.misslyckade = ut.misslyckade.concat(filer.olasta);
  if (!filer.lista.length) return ut;

  // Vilka har vi redan? Frågas för hela mappen på en gång, så att en stor mapp
  // som tar flera körningar inte lägger tiden på det som är klart.
  var koll = callApi(config, '/api/inmail/underlag', {
    action: 'drive-koll', senderEmail: senderEmail, driveIds: filer.lista.map(function (f) { return f.file.getId(); }),
  });
  if (!koll) { ut.misslyckade.push('Kunde inte fråga servern om filerna'); return ut; }
  if (!koll.konto) return ut; // ingen kund, då hämtas inget

  for (var i = 0; i < filer.lista.length; i++) {
    if (Date.now() - DRIVE_KORNING_START > DRIVE_MAX_MS) { ut.tidenSlut = true; return ut; }
    if (koll.finns.indexOf(filer.lista[i].file.getId()) !== -1) { ut.hamtade++; continue; }
    var namn = filer.lista[i].namn;
    var status = 'fel';
    try {
      var fil = driveFil(filer.lista[i]);
      if (!fil) continue; // formulär, kartor och annat som inte är en fil
      namn = fil.info.fileName;
      if (fil.info.size <= DRIVE_MAX_BYTES) {
        status = uploadOneFile(config, Object.assign({ senderEmail: senderEmail, messageId: messageId }, fil.info), fil.getBytes);
      }
    } catch (err) {
      console.error('Drive: ' + namn + ': ' + err.message);
    }
    if (status !== 'saved' && status !== 'exists') { ut.misslyckade.push(namn); continue; }
    ut.hamtade++;
    if (status === 'saved') ut.nya++;
  }
  console.log('Drive: ' + ut.hamtade + ' filer från ' + senderEmail + ' (' + ut.nya + ' nya)');
  return ut;
}

/** Filerna bakom en länk: { lista: [{ file, namn }], fler, olasta }, eller null om den inte går att öppna. */
function listDriveFiles(lank) {
  var ut = { lista: [], fler: false, olasta: [] };
  var mapp = null;
  try {
    mapp = lank.nyckel ? DriveApp.getFolderByIdAndResourceKey(lank.id, lank.nyckel) : DriveApp.getFolderById(lank.id);
    mapp.getName();
  } catch (err) {
    mapp = null;
  }
  try {
    if (mapp) listDriveFolder(mapp, '', 0, ut);
    else {
      var file = lank.nyckel ? DriveApp.getFileByIdAndResourceKey(lank.id, lank.nyckel) : DriveApp.getFileById(lank.id);
      ut.lista.push({ file: file, namn: file.getName() });
    }
    return ut;
  } catch (err) {
    console.warn('Drive: kunde inte öppna ' + lank.url + ': ' + err.message);
    return null;
  }
}

function listDriveFolder(mapp, sokvag, djup, ut) {
  var filer = mapp.getFiles();
  while (filer.hasNext()) {
    if (ut.lista.length >= DRIVE_MAX_FILER) { ut.fler = true; return; }
    var file = filer.next();
    var namn = sokvag + file.getName();
    if (file.getMimeType() !== 'application/vnd.google-apps.shortcut') { ut.lista.push({ file: file, namn: namn }); continue; }
    // En genväg till en fil eller mapp som ligger någon annanstans
    try {
      if (file.getTargetMimeType() !== 'application/vnd.google-apps.folder') {
        ut.lista.push({ file: DriveApp.getFileById(file.getTargetId()), namn: namn });
      } else if (djup < DRIVE_MAX_DJUP) {
        listDriveFolder(DriveApp.getFolderById(file.getTargetId()), namn + ' - ', djup + 1, ut);
      }
    } catch (err) {
      ut.olasta.push(namn);
    }
  }
  if (djup >= DRIVE_MAX_DJUP) return;
  var mappar = mapp.getFolders();
  while (mappar.hasNext() && !ut.fler) {
    var under = mappar.next();
    listDriveFolder(under, sokvag + under.getName() + ' - ', djup + 1, ut);
  }
}

/** Filen som den ska sparas. Innehållet hämtas först när servern sagt att den ska laddas upp. Null = inget att spara. */
function driveFil(rad) {
  var file = rad.file;
  var typ = file.getMimeType();
  var info = { fileName: rad.namn, mimeType: typ || 'application/octet-stream', size: file.getSize(), driveId: file.getId() };
  if (String(typ).indexOf('application/vnd.google-apps.') !== 0) {
    return { info: info, getBytes: function () { return file.getBlob().getBytes(); } };
  }

  info.size = 0; // storleken finns först när dokumentet gjorts om till en fil
  if (typ === 'application/vnd.google-apps.spreadsheet') {
    info.fileName += '.xlsx';
    info.mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return {
      info: info,
      getBytes: function () {
        var res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + info.driveId + '/export?format=xlsx', {
          headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
          muteHttpExceptions: true,
        });
        if (res.getResponseCode() !== 200) throw new Error('kalkylarket gick inte att exportera (' + res.getResponseCode() + ')');
        return res.getContent();
      },
    };
  }
  if (/\.(document|presentation|drawing)$/.test(typ)) {
    info.fileName += '.pdf';
    info.mimeType = 'application/pdf';
    return { info: info, getBytes: function () { return file.getAs('application/pdf').getBytes(); } };
  }
  return null;
}

/**
 * Kör den här för hand efter inklistring. Den ber om behörigheten till Drive
 * och visar vad som skulle hämtas ur den senaste månadens mejl. Sparar inget.
 */
function testaDrive() {
  DriveApp.getRootFolder().getName();
  var antal = 0;
  GmailApp.search('newer_than:30d {drive.google.com docs.google.com} -from:me', 0, 20).forEach(function (trad) {
    trad.getMessages().forEach(function (message) {
      getDriveLinks(message).forEach(function (lank) {
        antal++;
        var filer = listDriveFiles(lank);
        console.log(extractEmail(message.getFrom()) + ': ' + (filer ? filer.lista.length + ' filer' : 'GÅR INTE ATT ÖPPNA') + ' i ' + lank.url);
      });
    });
  });
  console.log('Klart. Behörigheten finns och ' + antal + ' länkar provades. Inget sparades.');
}
