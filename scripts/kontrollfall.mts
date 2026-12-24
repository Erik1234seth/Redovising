/**
 * Kör kollegans kontrollfall (regelverk/kontrollfall/lopande.xlsx) genom samma
 * prompt, regler och bokföringskod som Flöde, och jämför med facit. Inget sparas
 * och ingen kund berörs. Kör det när regelverket (/admin/regelverk) eller prompterna ändrats.
 *
 *     npm run kontrollfall                alla fall
 *     npm run kontrollfall -- F05 F61     bara de här
 */
import { createServerClient } from '../src/lib/supabase-server';
import { laddaRegelverk, tabell } from '../regelverk/las';
import { MODELL, SCHEMA, instruktion, regelmeddelande, type Svar } from '../src/lib/kontering/omgang/anrop';
import { korSokverktyg, sokverktyg } from '../src/lib/kontering/leverantorsdatabas';
import { betalvag, medBetalvag } from '../src/lib/kontering/betalsatt';
import { planeradeVerifikationer, prova, type Transaktion } from '../src/lib/kontering/kontera';

const SAMTIDIGA = 24;
const valda = process.argv.slice(2).filter((a) => /^F\d+$/.test(a));
const fall = tabell('kontrollfall/lopande.xlsx', 'Kontrollfall', 'Fall').filter((r) => /^F\d+$/.test(r[0]) && (!valda.length || valda.includes(r[0])));
await laddaRegelverk(createServerClient());
const instruktionen = instruktion();

const ore = (n: number) => Math.round(n * 100) / 100;
type Rader = Map<string, number>;
const lagg = (m: Rader, konto: string, belopp: number) => { const b = ore((m.get(konto) ?? 0) + belopp); if (b) m.set(konto, b); else m.delete(konto); };
/** "6100   100\n2641   25" → konto och belopp */
const facitrader = (debet: string, kredit: string): Rader => {
  const ut: Rader = new Map();
  for (const [text, tecken] of [[debet, 1], [kredit, -1]] as const) {
    for (const rad of text.split('\n')) {
      const m = rad.trim().match(/^(\d{4})\s+(.+)$/);
      if (m) lagg(ut, m[1], tecken * Number(m[2].replace(/\s/g, '').replace(',', '.')));
    }
  }
  return ut;
};
const somText = (r: Rader) => [...r].sort((a, b) => a[0].localeCompare(b[0])).map(([k, b]) => `${k} ${b}`).join(', ') || 'inga rader';
const lika = (a: Rader, b: Rader) => a.size === b.size && [...a].every(([k, x]) => Math.abs(x - (b.get(k) ?? NaN)) <= 0.5);

/** Ärendena där AI:n sökte i leverantörsdatabasen. */
const sokta: string[] = [];

async function fraga(underlag: string): Promise<Svar> {
  // Kollegans förutsättningar står överst på fliken: godkänd kund, kontantmetod, huvudkonto, giltiga underlag och full avdragsrätt
  const kund = `KUNDEN
Enskild firma med K1, godkänt intag. Om inget annat sägs i ärendet: kontantmetoden, betalar via företagskonto, momsregistrerad med momspliktig verksamhet och full avdragsrätt.

KUNDENS TRANSAKTIONER: det som redan är bokfört framgår av ärendet.`;
  const arende = `F1: ärende.txt — inkom via byrån
Ärendet återger ett underlag i korthet. Underlaget är giltigt och fullständigt: det ärendet inte nämner, som datum, parternas namn och nummer, finns på det och är i sin ordning. Sätt datum till 2026-06-15 om inget annat framgår. Behandla filen som underlaget och bokför det som återstår.

${underlag}`;
  const input: unknown[] = [regelmeddelande(instruktionen), { role: 'user', content: [{ type: 'input_text', text: kund }, { type: 'input_text', text: 'UNDERLAGEN (1 filer):' }, { type: 'input_text', text: arende }] }];
  for (let vanda = 1; ; vanda++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: MODELL, store: false, reasoning: { effort: 'high' }, prompt_cache_key: 'kontrollfall', max_output_tokens: 32_000,
        text: { format: { type: 'json_schema', name: 'omgang', strict: true, schema: SCHEMA } },
        tools: [sokverktyg()], tool_choice: vanda > 3 ? 'none' : 'auto', include: ['reasoning.encrypted_content'], input,
      }),
    });
    if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    const sokningar = (json.output as { type: string; call_id: string; arguments: string }[]).filter((o) => o.type === 'function_call');
    if (sokningar.length) {
      sokta.push(arende.split('\n').at(-1)!.slice(0, 60));
      input.push(...json.output, ...sokningar.map((s) => ({ type: 'function_call_output', call_id: s.call_id, output: korSokverktyg(s.arguments).svar })));
      continue;
    }
    return JSON.parse(json.output.filter((o: { type: string }) => o.type === 'message').flatMap((o: { content: { text?: string }[] }) => o.content).map((c: { text?: string }) => c.text ?? '').join(''));
  }
}

let ratt = 0;
const fel: string[] = [];
async function kor([id, , underlag, beslut, utfall, debet, kredit]: string[]) {
  try {
    const svar = await fraga(underlag);
    const tx = svar.filer.flatMap((f) => f.transaktioner).filter((t) => t.dublett.status !== 'dublett');
    const rader: Rader = new Map();
    const flaggor: string[] = [];
    for (const s of tx) {
      const t = {
        ...s, datum: s.datum || null, belopp: Math.abs(s.belopp), moms: Math.abs(s.moms) || null, id: '', user_id: '', customer_email: null, underlag_id: null, detaljer: null, kronor: null,
        dublettkoll: null, tillrackligt: null, kalla: 'ai', uppgifter: Object.fromEntries(Object.entries(s.uppgifter).filter(([, v]) => v !== null)),
      } as Transaktion;
      if (!t.belopp) continue; // ärendet anger inget belopp, så det finns inga rader att jämföra
      t.uppgifter = medBetalvag(t.uppgifter, 'foretagskonto', betalvag(s.kontering.betalkonto));
      const k = prova(t, 'foretagskonto', s.kontering);
      flaggor.push(...k.flaggor.filter((f) => !['granskning', 'utanfor', 'datum'].includes(f.typ)).map((f) => f.text));
      if (!k.konto) continue;
      try {
        // Faktureringsmetoden bokför fakturan mot skuld eller fordran. Obetalda fakturor väntar med kontantmetoden.
        const faktureras = /faktureringsmetod/i.test(underlag);
        if (faktureras) t.uppgifter = { dokumenttyp: 'faktura', fakturadatum: t.datum, betalt_via: t.uppgifter?.betalt_via };
        const [plan] = planeradeVerifikationer(t, k.konto, k.momssats ?? 0, 'foretagskonto', faktureras ? 'faktureringsmetoden' : null, k.motkonto ?? undefined, k.momsdelar, k.omvand);
        if (!/obetald/i.test(underlag) || faktureras) for (const r of plan.rader) lagg(rader, r.konto, r.belopp);
      } catch (err) { flaggor.push(String(err)); }
    }
    const statusar = [...new Set(tx.map((t) => t.kontering.status))];
    const facit = facitrader(debet, kredit);
    // Raderna jämförs när facit är Godkänd; annars räcker rätt beslut
    const statusOk = statusar.includes(beslut as never) || (beslut === 'Godkänd' && !tx.length && !facit.size);
    // Ett ärende utan belopp eller om kunden själv har ingen affär: då ska det stå i anteckningarna
    const anteckning = !tx.length ? svar.anteckningar.join(' ') : '';
    const raderOk = beslut !== 'Godkänd' || lika(rader, facit);
    if ((statusOk || (beslut !== 'Godkänd' && anteckning)) && raderOk && !(beslut === 'Godkänd' && flaggor.length)) { ratt++; return; }
    fel.push([
      `${id}  ${underlag.replace(/\s+/g, ' ')}`,
      `   facit: ${beslut} | ${somText(facit)} | ${utfall.replace(/\s+/g, ' ')}`,
      `   AI:    ${statusar.join('+') || 'ingen affär'} | ${somText(rader)}`,
      ...tx.map((t) => `          ${[...new Set(t.kontering.logg.flatMap((l) => l.regler))].join(' ')} — ${t.kontering.motivering} ${t.kontering.att_avgora}${t.saknas.length ? ` Saknas: ${t.saknas.map((x) => x.vad).join(', ')}` : ''}`),
      ...(anteckning ? [`          anteckning: ${anteckning}`] : []),
      ...flaggor.map((f) => `          kontroll: ${f}`),
    ].join('\n'));
  } catch (err) {
    fel.push(`${id}  FEL: ${err instanceof Error ? err.message : err}`);
  }
}

const ko = [...fall];
await Promise.all(Array.from({ length: SAMTIDIGA }, async () => { for (let f = ko.shift(); f; f = ko.shift()) await kor(f); }));
console.log(fel.sort((a, b) => Number(a.slice(1, 3)) - Number(b.slice(1, 3))).join('\n\n'));
if (sokta.length) console.log(`\nSökte i leverantörsdatabasen: ${sokta.join(' | ')}`);
console.log(`\n${ratt} av ${fall.length} rätt`);
