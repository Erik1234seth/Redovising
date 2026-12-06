// ─── Mejlutskicket: knackar på varje minut ────────────────────────────────────
// Anropar /api/kampanj/skicka-nasta en gång i minuten. Servern avgör om det är
// dags för nästa mejl: takten (var 5:e minut, var 2:a …), tidsfönstret och
// pausen ställs in på /admin/kampanj, inte här. Mejlen skickas av servern via
// Resend, inte från Gmail.
//
// Ligger i samma Apps Script-projekt som check-inbox.gs och återanvänder
// getConfig() och callApi() därifrån. Äger varken doGet eller doPost.
//
// Kör setUpKampanj() EN gång från redigeraren. removeKampanj() tar bort
// triggern igen när utskicket är klart.

function kampanjTick() {
  var svar = callApi(getConfig(), '/api/kampanj/skicka-nasta', {});
  if (svar && svar.skickat) console.log('Utskick: skickade till ' + svar.till);
}

function setUpKampanj() {
  var removed = removeKampanjTriggers();
  ScriptApp.newTrigger('kampanjTick').timeBased().everyMinutes(1).create();
  console.log('Utskicket uppsatt: knackar på varje minut.' + (removed ? ' Tog bort ' + removed + ' tidigare trigger(s).' : ''));
}

function removeKampanj() {
  console.log('Tog bort ' + removeKampanjTriggers() + ' trigger(s) för kampanjTick.');
}

function removeKampanjTriggers() {
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'kampanjTick') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  return removed;
}
