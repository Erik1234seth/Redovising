'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdminMailMessage, InkorgFil } from '@/lib/admin-types';

/**
 * Mejlen med kunden, att läsa bredvid Flöde. Som brev i en hög: nyaste överst,
 * stor text, och tydligt vem som skrev. Bilder och PDF:er öppnas i samma ruta.
 * Bara att läsa; svara gör man i inkorgen.
 */

const DAG = new Intl.DateTimeFormat('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const KLOCKA = new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' });
/** Våra egna mejl är ofta långa och redan kända: de visas förkortade. Kundens visas alltid hela. */
const LANGT = 450;
const PER_SIDA = 30;

const filUrl = (id: string) => `/api/admin/underlag/${id}/ladda-ner?visa`;
/** Bilder som webbläsaren kan visa. HEIC och TIFF laddas ner i stället. */
const arBild = (f: InkorgFil) => (!!f.typ?.startsWith('image/') && !/heic|heif|tiff/i.test(f.typ)) || /\.(png|jpe?g|gif|webp)$/i.test(f.namn);
const arPdf = (f: InkorgFil) => f.typ === 'application/pdf' || /\.pdf$/i.test(f.namn);

/** Texten utan mejlprogrammens platshållare för bilder ("[image0.jpeg]", "[cid:…]") och utan rader av tomrum. */
const texten = (m: AdminMailMessage) => (m.body.trim() || (m.files.length ? '' : m.raw.trim())).replace(/\r/g, '')
  .replace(/\[(cid:[^\]\n]*|(image|bild): ?[^\]\n]*|[^\]\n]{1,80}\.(png|jpe?g|gif|webp|heic))\]/gi, '')
  .replace(/\n[ \t]*(\n[ \t]*)+/g, '\n\n').trim();
const amnet = (m: AdminMailMessage) => (m.subject ?? '').replace(/^((re|sv|fw|fwd|vb):\s*)+/i, '').trim() || 'Utan ämne';

/** Adresser i texten blir länkar. Långa visas förkortade, så att de inte tar över mejlet. */
function MedLankar({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]+)/g).map((bit, i) => {
    if (i % 2 === 0) return bit;
    const url = bit.replace(/[.,;:!?)\]]+$/, '');
    return (
      <span key={i}>
        <a href={url} title={url} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline underline-offset-2">{url.length > 50 ? `${url.replace(/^https?:\/\//, '').slice(0, 40)}…` : url}</a>
        {bit.slice(url.length)}
      </span>
    );
  });
}

function Mejlkort({ m, namn, epost, soker, onOppna }: { m: AdminMailMessage; namn: string; epost: string | null; /** Vid en sökning visas allt, så att träffen syns. */ soker: boolean; onOppna: (f: InkorgFil) => void }) {
  const [hela, setHela] = useState(false);
  const franOss = m.direction === 'out';
  const text = texten(m);
  const kort = franOss && !hela && !soker && text.length > LANGT;
  const at = new Date(m.at);
  const sparade = new Set(m.files.map((f) => f.namn.trim().toLowerCase()));
  const baraNamn = m.attachments.filter((n) => !sparade.has(n.trim().toLowerCase()));
  const annanAdress = !franOss && m.from && m.from.toLowerCase() !== epost?.toLowerCase() ? m.from : null;

  return (
    <article className={`rounded-xl border px-5 py-4 ${franOss ? 'bg-slate-50 border-slate-200' : 'bg-white border-slate-300'}`}>
      <p className="text-lg font-semibold text-slate-900">{franOss ? 'Vi skrev' : `${namn} skrev`}</p>
      <p className="text-[15px] text-slate-600">{DAG.format(at)}, kl. {KLOCKA.format(at)}</p>
      {annanAdress && <p className="text-[15px] text-slate-600 break-all">Från {annanAdress}</p>}
      <p className="mt-3 text-[17px] font-medium text-slate-900 break-words">{amnet(m)}</p>
      {text ? (
        <p className="mt-2 text-[17px] leading-[1.65] text-slate-900 whitespace-pre-wrap break-words">
          <MedLankar text={kort ? `${text.slice(0, LANGT).replace(/\s+\S*$/, '')} …` : text} />
        </p>
      ) : !m.files.length && !baraNamn.length && <p className="mt-2 text-[17px] text-slate-500">Mejlet har ingen text.</p>}
      {franOss && !soker && text.length > LANGT && (
        <button type="button" onClick={() => setHela(!hela)} className="mt-1 py-2 text-base font-medium text-blue-700 hover:underline">{hela ? 'Visa mindre' : 'Läs hela mejlet'}</button>
      )}

      {m.files.some(arBild) && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          {m.files.filter(arBild).map((f) => (
            <button key={f.id} type="button" onClick={() => onOppna(f)} title={f.namn} aria-label={`Visa bilden ${f.namn}`} className="rounded-lg overflow-hidden border border-slate-300 bg-white hover:border-blue-500">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={filUrl(f.id)} alt="" loading="lazy" className="block w-full h-44 object-cover" />
            </button>
          ))}
        </div>
      )}
      {(m.files.some((f) => !arBild(f)) || baraNamn.length > 0) && (
        <div className="mt-4 space-y-2">
          {m.files.filter((f) => !arBild(f)).map((f) => (arPdf(f) ? (
            <button key={f.id} type="button" onClick={() => onOppna(f)} className="w-full text-left rounded-lg border border-slate-300 bg-white hover:border-blue-500 px-4 py-3 text-base font-medium text-blue-700 break-words">{f.namn}</button>
          ) : (
            <a key={f.id} href={filUrl(f.id).replace('?visa', '')} className="block rounded-lg border border-slate-300 bg-white hover:border-blue-500 px-4 py-3 text-base font-medium text-blue-700 break-words">{f.namn} <span className="font-normal text-slate-600">(laddas ner)</span></a>
          )))}
          {baraNamn.map((n, i) => <p key={i} className="rounded-lg border border-dashed border-slate-300 px-4 py-3 text-base text-slate-600 break-words">{n} (finns bara i Gmail)</p>)}
        </div>
      )}
    </article>
  );
}

export function KundensMejl({ personKey, namn, epost }: { personKey: string | null; namn: string; epost: string | null }) {
  const [mejl, setMejl] = useState<AdminMailMessage[] | null>(null);
  const [fel, setFel] = useState('');
  const [sok, setSok] = useState('');
  const [baraKunden, setBaraKunden] = useState(false);
  const [antal, setAntal] = useState(PER_SIDA);
  const [fil, setFil] = useState<InkorgFil | null>(null);
  const tillbaka = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!personKey) { setMejl([]); return; }
    let aktuell = true;
    fetch(`/api/admin/people?view=mejl&key=${encodeURIComponent(personKey)}`).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kunde inte hämta mejlen');
      if (aktuell) setMejl([...(d.mail as AdminMailMessage[])].reverse());
    }).catch((e) => { if (aktuell) setFel(e instanceof Error ? e.message : 'Kunde inte hämta mejlen'); });
    return () => { aktuell = false; };
  }, [personKey]);
  useEffect(() => { if (fil) tillbaka.current?.focus(); }, [fil]);

  const synliga = useMemo(() => {
    const ord = sok.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (mejl ?? []).filter((m) => {
      if (baraKunden && m.direction === 'out') return false;
      const allt = [m.subject, m.body || m.raw, m.from, ...m.attachments, ...m.files.map((f) => f.namn)].join(' ').toLowerCase();
      return ord.every((o) => allt.includes(o));
    });
  }, [mejl, sok, baraKunden]);

  if (fel) return <p className="px-6 py-5 text-[17px] text-red-700">{fel}</p>;
  if (!mejl) return <p className="px-6 py-5 text-[17px] text-slate-600">Hämtar mejlen…</p>;
  if (!mejl.length) return <p className="px-6 py-5 text-[17px] text-slate-600">Inga mejl med {namn} än.</p>;

  return (
    <div className="relative h-full">
      {fil && (
        <div className="absolute inset-0 z-10 bg-white flex flex-col" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setFil(null); } }}>
          <div className="flex flex-wrap items-center gap-x-4 px-6 py-3 border-b border-slate-200">
            <button ref={tillbaka} type="button" onClick={() => setFil(null)} className="py-1.5 text-[17px] font-medium text-blue-700 hover:underline">← Tillbaka till mejlen</button>
            <a href={filUrl(fil.id)} target="_blank" rel="noreferrer" className="ml-auto py-1.5 text-base text-blue-700 hover:underline">Öppna i egen flik</a>
          </div>
          {arBild(fil) ? (
            <div className="flex-1 min-h-0 overflow-auto bg-slate-100 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={filUrl(fil.id)} alt={fil.namn} className="block w-full h-auto" />
            </div>
          ) : <iframe src={`${filUrl(fil.id)}#navpanes=0&view=FitH`} title={fil.namn} className="flex-1 min-h-0 w-full bg-slate-100" />}
        </div>
      )}
      {/* Ligger kvar bakom filen, så att man kommer tillbaka till samma mejl */}
      <div inert={!!fil} className="h-full overflow-y-auto px-6 py-5">
        <input value={sok} onChange={(e) => { setSok(e.target.value); setAntal(PER_SIDA); }} placeholder="Sök i mejlen" aria-label="Sök i mejlen" autoFocus
          className="w-full bg-white border border-slate-300 rounded-lg px-4 py-2.5 text-[17px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-500" />
        <label className="flex items-center gap-3 py-3 text-base text-slate-800 cursor-pointer w-fit">
          <input type="checkbox" checked={baraKunden} onChange={(e) => { setBaraKunden(e.target.checked); setAntal(PER_SIDA); }} className="w-5 h-5 accent-blue-600" />
          Visa bara det kunden skrivit
        </label>
        <div className="space-y-4">
          {synliga.slice(0, antal).map((m) => <Mejlkort key={m.id} m={m} namn={namn} epost={epost} soker={!!sok.trim()} onOppna={setFil} />)}
        </div>
        {!synliga.length && <p className="py-3 text-[17px] text-slate-600">{sok.trim() ? 'Inget mejl matchar sökningen.' : 'Kunden har inte skrivit något än.'}</p>}
        {synliga.length > antal && (
          <button type="button" onClick={() => setAntal(antal + PER_SIDA)} className="mt-4 w-full rounded-lg border border-slate-300 bg-white hover:border-slate-400 px-4 py-3 text-base font-medium text-slate-800">Visa äldre mejl</button>
        )}
      </div>
    </div>
  );
}
