import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { handleNewLead } from '@/lib/sms/lead';
import { ringlistaInfoEmail } from '@/lib/emails/lead-welcome';
import { byggExport, lasImport, statusFranText, type Falt } from '@/lib/ringlista-excel';

/**
 * Ringlistan: firmorna från Excel-filen som ringas upp en i taget.
 *
 * GET              → hela listan, utan personnummer
 * GET ?format=xlsx → hela listan som Excel-fil, med personnummer
 * POST (fil)       → importera en Excel-fil: nya läggs till, kända uppdateras, saknade tas bort
 * POST spara       → ändra mejl, anteckning eller status på en rad
 * POST skicka-info → infomejl + välkomst-SMS, och personen blir lead
 *
 * "Skicka info" går genom samma väg som Facebook-leads (handleNewLead): en rad
 * i contact_requests, mejlet loggat som lead_valkomst och samma SMS. Därför
 * syns de under Leads i inkorgen och får påminnelsen efter två veckor som alla
 * andra. Bara efter att personen sagt ja i telefon — enskilda firmor räknas
 * som privatpersoner, och reklam på mejl och SMS kräver samtycke.
 */

// Att infon skickats syns på info_skickad_at, inte i statusen
const STATUSAR = ['ej_ringd', 'ringd', 'ej_intresserad'] as const;

const fel = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

/** "Kuckovic, Nedzad" → "Nedzad Kuckovic", som man skriver ett namn i ett mejl. */
function fornamnForst(namn: string): string {
  const [efter, fore] = namn.split(',').map((s) => s.trim());
  return fore ? `${fore} ${efter}` : namn;
}

const LISTKOLUMNER = 'id, namn, bransch, email, telefon, postnr, ort, registrerad, anteckning, status, info_skickad_at, updated_at';
const ALLA_KOLUMNER = `${LISTKOLUMNER}, personnummer, sni, adress, reklam`;

// Supabase ger högst 1 000 rader per fråga
async function hamtaAlla(supabase: ReturnType<typeof createServerClient>, kolumner: string) {
  const rader: Record<string, unknown>[] = [];
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('ringlista').select(kolumner).order('id').range(fran, fran + 999);
    if (error) throw new Error(error.message);
    rader.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < 1000) return rader;
  }
}

export async function GET(request: NextRequest) {
  const supabase = createServerClient();
  const excel = request.nextUrl.searchParams.get('format') === 'xlsx';
  let rader;
  try { rader = await hamtaAlla(supabase, excel ? ALLA_KOLUMNER : LISTKOLUMNER) as unknown as Rad[]; }
  catch (e) { return fel(e instanceof Error ? e.message : 'Kunde inte hämta listan', 500); }
  // Samma ordning som de utskrivna listorna: bransch (kolumn C), sedan
  // mobilnumret från störst till minst. Sorteras här och inte i databasen,
  // som lägger Å, Ä och Ö bland A och O.
  const sv = new Intl.Collator('sv');
  const siffror = (t: string | null) => Number((t ?? '').replace(/\D/g, '')) || 0;
  rader.sort((a, b) => sv.compare(a.bransch ?? '', b.bransch ?? '') || siffror(b.telefon) - siffror(a.telefon));
  if (excel) {
    const fil = byggExport(rader as unknown as Record<string, unknown>[]);
    return new NextResponse(new Uint8Array(fil), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Ringlista ${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  }
  return NextResponse.json({ rader });
}

type Rad = { bransch: string | null; telefon: string | null };

const siffrorAv = (t: unknown) => String(t ?? '').replace(/\D/g, '');

/**
 * Importen. En firma känns igen på personnumret, annars på telefonnumret.
 * Kända firmor får de fält som är ifyllda i filen — en tom cell raderar
 * aldrig något. Okända läggs till som Ej ringd. "Info skickad" rörs inte.
 *
 * Firmor som finns i listan men inte i filen tas bort — men bara när filen
 * är i exportens format (med eller utan rubrikrad). En fil i den köpta
 * listans format är bara nya firmor att lägga till och tar aldrig bort något.
 *
 * Utan bekraftat görs ingenting, svaret säger bara vad som skulle hända.
 * Sidan frågar då först om det är något som ska tas bort.
 */
async function importera(supabase: ReturnType<typeof createServerClient>, fil: File, bekraftat: boolean) {
  let filrader, kanTaBort;
  try { ({ rader: filrader, kanTaBort } = lasImport(await fil.arrayBuffer())); }
  catch (e) {
    const text = e instanceof Error && /Kolumnerna|kolumnen/.test(e.message) ? e.message : 'Filen gick inte att läsa. Är det en Excel-fil?';
    return fel(text);
  }
  if (filrader.length === 0) return fel('Hittade inga rader med namn i filen');

  const befintliga = await hamtaAlla(supabase, ALLA_KOLUMNER);
  const viaPnr = new Map<string, Record<string, unknown>>();
  const viaTel = new Map<string, Record<string, unknown>>();
  for (const r of befintliga) {
    const p = siffrorAv(r.personnummer), t = siffrorAv(r.telefon);
    if (p) viaPnr.set(p, r);
    if (t) viaTel.set(t, r);
  }

  const nu = new Date().toISOString();
  const nya: Record<string, unknown>[] = [];
  const andringar: { id: string; andring: Record<string, unknown> }[] = [];
  const settIFilen = new Set<string>();
  const iFilen = new Set<unknown>();
  let dubbletter = 0;

  for (const f of filrader) {
    const varden: Record<string, unknown> = {};
    for (const [falt, v] of Object.entries(f) as [Falt, string][]) {
      if (falt === 'status') { const s = statusFranText(v); if (s) varden.status = s; }
      else if (falt === 'email') { if (v.includes('@')) varden.email = v.toLowerCase(); }
      else if (falt === 'registrerad') { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) varden.registrerad = v; }
      else varden[falt] = v;
    }
    const p = siffrorAv(f.personnummer), t = siffrorAv(f.telefon);
    const nyckel = p ? `p${p}` : t ? `t${t}` : `n${f.namn}`;
    if (settIFilen.has(nyckel)) { dubbletter++; continue; }
    settIFilen.add(nyckel);

    const finns = (p && viaPnr.get(p)) || (t && viaTel.get(t));
    if (finns) {
      iFilen.add(finns.id);
      const andring = Object.fromEntries(Object.entries(varden).filter(([k, v]) => String(finns[k] ?? '') !== String(v)));
      if (Object.keys(andring).length) andringar.push({ id: String(finns.id), andring: { ...andring, updated_at: nu } });
    } else {
      nya.push({ status: 'ej_ringd', ...varden });
    }
  }

  const tasBort = kanTaBort ? befintliga.filter((r) => !iFilen.has(r.id)) : [];
  const sammanfattning = {
    rader: filrader.length,
    nya: nya.length,
    uppdaterade: andringar.length,
    oforandrade: filrader.length - dubbletter - nya.length - andringar.length,
    dubbletter,
    borttagna: tasBort.length,
    borttagnaNamn: tasBort.slice(0, 10).map((r) => String(r.namn)),
    borttagnaInfoSkickad: tasBort.filter((r) => r.info_skickad_at).length,
  };
  if (!bekraftat) return NextResponse.json({ ok: true, provkorning: true, ...sammanfattning });

  for (let i = 0; i < nya.length; i += 500) {
    const { error } = await supabase.from('ringlista').insert(nya.slice(i, i + 500));
    if (error) return fel(`Kunde inte lägga till: ${error.message}`, 500);
  }
  for (let i = 0; i < andringar.length; i += 20) {
    const svar = await Promise.all(andringar.slice(i, i + 20).map(({ id, andring }) =>
      supabase.from('ringlista').update(andring).eq('id', id)));
    const e = svar.find((s) => s.error)?.error;
    if (e) return fel(`Kunde inte uppdatera: ${e.message}`, 500);
  }
  for (let i = 0; i < tasBort.length; i += 200) {
    const { error } = await supabase.from('ringlista').delete().in('id', tasBort.slice(i, i + 200).map((r) => r.id));
    if (error) return fel(`Kunde inte ta bort: ${error.message}`, 500);
  }
  return NextResponse.json({ ok: true, ...sammanfattning });
}

export async function POST(request: NextRequest) {
  const supabase = createServerClient();
  if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    const fil = form?.get('fil');
    if (!(fil instanceof File)) return fel('Ingen fil skickades');
    return importera(supabase, fil, form?.get('bekraftat') === '1');
  }
  const body = await request.json().catch(() => ({}));
  const id = String(body.id ?? '');
  if (!id) return fel('id krävs');

  switch (body.action) {
    case 'spara': {
      const andring: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if ('email' in body) {
        const email = String(body.email ?? '').trim().toLowerCase();
        if (email && !email.includes('@')) return fel('Ogiltig mejladress');
        andring.email = email || null;
      }
      if ('anteckning' in body) andring.anteckning = String(body.anteckning ?? '').trim() || null;
      if ('status' in body) {
        if (!STATUSAR.includes(body.status)) return fel('Okänd status');
        andring.status = body.status;
      }
      const { error } = await supabase.from('ringlista').update(andring).eq('id', id);
      return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
    }

    case 'skicka-info': {
      // Raden låses först, så att två klick inte ger två mejl
      const nu = new Date().toISOString();
      const { data: rad, error } = await supabase.from('ringlista')
        .update({ info_skickad_at: nu, updated_at: nu })
        .eq('id', id).is('info_skickad_at', null)
        .select('namn, email, telefon, anteckning').maybeSingle();
      if (error) return fel(error.message, 500);
      if (!rad) return fel('Infon är redan skickad till den här personen', 409);
      if (!rad.email) {
        await supabase.from('ringlista').update({ info_skickad_at: null }).eq('id', id);
        return fel('Lägg in en mejladress först');
      }

      const resultat = await handleNewLead(supabase, {
        name: fornamnForst(rad.namn),
        email: rad.email,
        phone: rad.telefon,
        ref: 'ringlista',
        notes: ['Från ringlistan', rad.anteckning].filter(Boolean).join(': '),
        welcomeEmail: ringlistaInfoEmail(),
      });

      if (!resultat.emailed) {
        // Gick inte mejlet går det att försöka igen
        await supabase.from('ringlista').update({ info_skickad_at: null }).eq('id', id);
        return fel('Mejlet kunde inte skickas. Försök igen om en stund.', 502);
      }
      // Har man skickat info har man ringt — att infon gått iväg syns på info_skickad_at
      await supabase.from('ringlista').update({ status: 'ringd' }).eq('id', id);
      return NextResponse.json({
        ok: true,
        sms: resultat.outcome === 'sent',
        smsFel: resultat.outcome === 'failed' ? resultat.error : undefined,
      });
    }

    default:
      return fel('Okänd action');
  }
}
