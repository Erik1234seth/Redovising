// ─── Bilagor sparas som underlag, före allt annat ─────────────────────────────
// Varje fil i ett inkommande mejl sparas i bucketen bokforing-underlag och
// kopplas till avsändarens adress. Alla filtyper, ingen tolkning — det görs i
// ett separat steg senare.
//
// Filerna laddas upp direkt till lagringen med en engångslänk från servern, så
// de passerar aldrig Vercel (max 4,5 MB per anrop):
//   1. POST /api/inmail/underlag  { action: 'prepare', ... }  → signedUrl
//   2. PUT  signedUrl  (filens bytes)
//   3. POST /api/inmail/underlag  { action: 'confirm', ... }
//
// Går något snett lämnar checkInbox mejlet obehandlat och tar om det vid nästa
// körning. Servern stoppar dubbletter, så en omkörning sparar bara det som
// saknas. Efter UNDERLAG_MAX_ATTEMPTS försök ges det upp, så att ett trasigt
// mejl inte blockerar inkorgen för evigt.
//
// Bilder som kunden klistrat in i mejltexten (inte bifogat) sparas likadant
// sedan 2026-12-13, se getPastedImages().
//
// Ligger i samma projekt som check-inbox.gs och sync-mail.gs och återanvänder
// getConfig(), callApi(), extractEmail(), isNoReplyAddress() och
// getMailSyncOwners() därifrån. Äger varken doGet eller doPost.

var UNDERLAG_MAX_ATTEMPTS = 5;

/** Mindre inklistrade bilder än så är ikoner och logotyper, inga kvitton. */
var INKLISTRAD_MIN_BYTES = 10 * 1024;

/**
 * Var kundens egen text slutar i mejlets HTML: citatet av tidigare mejl eller
 * signaturen. Gmail, Apple Mail, Outlook, Thunderbird och Yahoo märker ut dem så.
 */
var CITAT_START = /class\s*=\s*["']?[^"'>]*\b(gmail_quote|gmail_signature|moz-cite-prefix|yahoo_quoted)\b|<blockquote\b|id\s*=\s*["']?(divRplyFwdMsg|appendonsend|Signature)\b/i;

/**
 * Filerna i ett meddelande: bilagorna och bilderna kunden klistrat in i
 * texten. Inbäddade bilder i citat och signaturer räknas inte.
 */
function getMailFiles(message) {
  return message.getAttachments({ includeInlineImages: false }).concat(getPastedImages(message));
}

/**
 * Bilder som kunden klistrat in i själva mejlet (inte som bilaga), till exempel
 * ett foto av ett kvitto. Tre villkor:
 *  - det finns en inbäddad bild i kundens egen text, före citat och signatur
 *  - bilden är större än INKLISTRAD_MIN_BYTES (logotyper och ikoner är mindre)
 *  - samma bild (namn + storlek) fanns inte redan i ett tidigare mejl i tråden,
 *    för Gmail bifogar citerade bilder igen i varje svar
 * Servern stoppar dessutom samma bild från samma avsändare i en annan tråd.
 */
function getPastedImages(message) {
  try {
    var html = message.getBody() || '';
    var slut = html.search(CITAT_START);
    var egenText = slut === -1 ? html : html.slice(0, slut);
    if (!/src\s*=\s*["']?cid:/i.test(egenText)) return [];

    var tidigare = tidigareBilder(message);
    return message.getAttachments({ includeInlineImages: true, includeAttachments: false }).filter(function (att) {
      if (!/^image\//i.test(att.getContentType() || '')) return false;
      if (att.getSize() < INKLISTRAD_MIN_BYTES) return false;
      return !tidigare[bildNyckel(att)];
    });
  } catch (err) {
    console.warn('Kunde inte läsa de inklistrade bilderna i ' + message.getId() + ': ' + err.message);
    return [];
  }
}

/** Inbäddade bilder i mejlen före det här i samma tråd. */
function tidigareBilder(message) {
  var sett = {};
  var id = message.getId();
  var mejl = message.getThread().getMessages();
  for (var i = 0; i < mejl.length && mejl[i].getId() !== id; i++) {
    mejl[i].getAttachments({ includeInlineImages: true, includeAttachments: false }).forEach(function (att) {
      sett[bildNyckel(att)] = true;
    });
  }
  return sett;
}

function bildNyckel(att) {
  return (att.getName() || '') + '|' + att.getSize();
}

/** Det mail-AI:n får veta om bilagorna: namn och typ, inte innehållet. */
function getAttachmentInfo(message) {
  return getMailFiles(message).map(function (att, i) {
    return {
      name: att.getName() || ('bilaga-' + (i + 1)),
      mimeType: att.getContentType() || 'application/octet-stream',
      size: att.getSize(),
    };
  });
}

/**
 * Sparar bilagorna i kundens obehandlade meddelanden (checkInbox väljer ut dem).
 * Returnerar true när allt är sparat (eller försöken är slut), false när
 * mejlet ska lämnas obehandlat och tas om.
 */
function saveThreadAttachments(config, messages) {
  var ok = true;

  for (var m = 0; m < messages.length; m++) {
    var message = messages[m];
    if (!saveMessageAttachments(config, message, extractEmail(message.getFrom()))) ok = false;
  }

  return ok;
}

function saveMessageAttachments(config, message, senderEmail) {
  var bilagor = message.getAttachments({ includeInlineImages: false });
  var files = bilagor.concat(getPastedImages(message));
  if (!files.length) return true;

  var messageId = message.getId();
  var failed = uploadMailFiles(config, messageId, senderEmail, files.map(function (att, i) {
    return { att: att, inklistrad: i >= bilagor.length };
  }));

  if (!failed) return true;

  var cache = CacheService.getScriptCache();
  var key = 'underlag-attempts:' + messageId;
  var attempts = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(attempts), 6 * 60 * 60);

  if (attempts >= UNDERLAG_MAX_ATTEMPTS) {
    console.error('Ger upp efter ' + attempts + ' försök: ' + failed + ' bilagor från ' + senderEmail + ' kunde inte sparas (meddelande ' + messageId + ')');
    return true;
  }

  console.warn(failed + ' bilagor från ' + senderEmail + ' kunde inte sparas — försök ' + attempts + ' av ' + UNDERLAG_MAX_ATTEMPTS);
  return false;
}

/**
 * Laddar upp filerna ([{ att, inklistrad }]) som underlag. Returnerar hur
 * många som inte gick att spara. extra skickas med i varje anrop.
 */
function uploadMailFiles(config, messageId, senderEmail, files, extra) {
  var failed = 0;

  files.forEach(function (fil, i) {
    var att = fil.att;
    var info = Object.assign({
      senderEmail: senderEmail,
      messageId: messageId,
      fileName: att.getName() || ('bilaga-' + (i + 1)),
      mimeType: att.getContentType() || 'application/octet-stream',
      size: att.getSize(),
      inklistrad: !!fil.inklistrad,
    }, extra || {});

    if (uploadOneFile(config, info, function () { return att.getBytes(); }) === 'fel') failed++;
  });

  return failed;
}

/**
 * Laddar upp en fil som underlag. Innehållet (getBytes) hämtas först när
 * servern sagt att filen ska sparas. Svarar 'saved', 'exists', 'skipped' eller
 * 'fel'. Används också för filer från Drive (drive-lankar.gs).
 */
function uploadOneFile(config, info, getBytes) {
  var prepared = callApi(config, '/api/inmail/underlag', Object.assign({ action: 'prepare' }, info));
  if (!prepared) return 'fel';
  if (prepared.status !== 'upload') return prepared.status; // exists eller skipped

  var bytes = getBytes();
  var put = UrlFetchApp.fetch(prepared.signedUrl, {
    method: 'put',
    contentType: info.mimeType,
    payload: bytes,
    muteHttpExceptions: true,
  });
  if (put.getResponseCode() >= 300) {
    console.error('Uppladdning av ' + info.fileName + ' misslyckades: ' + put.getResponseCode() + ' ' + put.getContentText().substring(0, 200));
    return 'fel';
  }

  var confirmed = callApi(config, '/api/inmail/underlag', Object.assign({ action: 'confirm', path: prepared.path }, info, { size: info.size || bytes.length }));
  return confirmed ? confirmed.status : 'fel';
}

// ─── Engångskörning: inklistrade bilder i äldre mejl ──────────────────────────
// Före 2026-12-13 sparades inte bilder som kunden klistrat in i mejltexten.
// Kör sparaInklistradeBilderBakat() för hand, om och om igen, tills den säger
// KLART. Bara inklistrade bilder, bara från kunder med konto, och servern
// stoppar dubbletter, så det är ofarligt att köra om. Bilagor rörs inte.
// resetInklistradeBilderBakat() börjar om.

var INKLISTRADE_BAKAT_QUERY = 'newer_than:6m -in:sent -in:spam -in:trash -category:promotions -category:social';
var INKLISTRADE_BAKAT_TRADAR = 25;

function sparaInklistradeBilderBakat() {
  var config = getConfig();
  var owners = getMailSyncOwners();
  var props = PropertiesService.getScriptProperties();
  var offset = Number(props.getProperty('INKLISTRADE_OFFSET') || 0);

  var threads = GmailApp.search(INKLISTRADE_BAKAT_QUERY, offset, INKLISTRADE_BAKAT_TRADAR);
  if (threads.length === 0) {
    console.log('KLART. Inga fler trådar. Totalt genomgånget: ' + offset);
    return;
  }

  var bilder = 0;
  var failed = 0;
  for (var t = 0; t < threads.length; t++) {
    var messages = threads[t].getMessages();
    for (var m = 0; m < messages.length; m++) {
      var message = messages[m];
      if (message.isDraft()) continue;
      var from = extractEmail(message.getFrom());
      if (owners.indexOf(from) !== -1 || isNoReplyAddress(from)) continue;

      var inklistrade = getPastedImages(message);
      if (!inklistrade.length) continue;
      bilder += inklistrade.length;
      failed += uploadMailFiles(config, message.getId(), from, inklistrade.map(function (att) {
        return { att: att, inklistrad: true };
      }), { bakat: true });
    }
  }

  // Gick något inte fram står offseten kvar, så nästa körning tar om portionen
  if (failed > 0) {
    console.log(failed + ' bilder kunde inte sparas. Kör sparaInklistradeBilderBakat() igen.');
    return;
  }

  var next = offset + threads.length;
  props.setProperty('INKLISTRADE_OFFSET', String(next));
  console.log('Trådar ' + offset + '-' + next + ': ' + bilder + ' inklistrade bilder hittade. Kör sparaInklistradeBilderBakat() igen för nästa portion.');
}

function resetInklistradeBilderBakat() {
  PropertiesService.getScriptProperties().deleteProperty('INKLISTRADE_OFFSET');
  console.log('Nollställt. Nästa sparaInklistradeBilderBakat() börjar om från första tråden.');
}
