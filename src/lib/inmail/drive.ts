/** Vad Apps Script fick ut av kundens Google Drive-länkar (apps-script/drive-lankar.gs). */
export interface DriveResultat {
  /** Filer som finns hos oss: hämtade nu eller tidigare. */
  hamtade?: number;
  /** Länkar som inte gick att öppna. */
  lasta?: string[];
  /** Filer i en öppen mapp som inte gick att hämta. */
  misslyckade?: string[];
}

/** Det AI-medarbetaren får veta om länkarna, så att den inte ber om filer vi redan har. */
export function driveText(d: DriveResultat | undefined): string | undefined {
  const lista = (v: unknown) => (Array.isArray(v) ? v.slice(0, 10).map((x) => JSON.stringify(String(x).slice(0, 200))).join(', ') : '');
  const rader = [
    d?.hamtade ? `Filerna i kundens Google Drive-länk är hämtade och sparade som underlag (${Number(d.hamtade)} st). Be inte om dem igen.` : '',
    lista(d?.lasta) && `Google Drive-länken gick inte att öppna: ${lista(d?.lasta)}. Be kunden ändra delningen till att alla med länken kan visa, eller skicka filerna som bilagor.`,
    lista(d?.misslyckade) && `Filer på Google Drive som inte gick att hämta: ${lista(d?.misslyckade)}. Be kunden skicka dem som bilagor.`,
  ].filter(Boolean);
  return rader.length ? rader.join(' ') : undefined;
}
