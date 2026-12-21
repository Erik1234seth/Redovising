'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';

/**
 * Verifikationslistan i adminpanelen: summering, filter och varje verifikation
 * med sina konteringar. Används både för en enskild SIE-fil och för allt en
 * kund har, så formen är den minsta gemensamma.
 */

export interface VerRad {
  konto: string;
  kontonamn: string;
  belopp: number;
  text: string;
  objekt: { dimension: string; objekt: string }[];
  borttagen: boolean;
  tillagd: boolean;
}

export interface Ver {
  id?: string;
  serie: string;
  nummer: string;
  datum: string;
  text: string;
  registrerad: string;
  signatur: string;
  summa: number;
  balanserad: boolean;
  transaktioner: VerRad[];
  /** Var verifikationen kom ifrån — visas bara i kundens samlade lista. */
  kalla?: string;
  importerad?: boolean;
  momsdag?: string | null;
  underlagId?: string | null;
  fileName?: string | null;
  kundVat?: string | null;
  kundVatKalla?: 'hand' | 'auto' | 'flode' | null;
  kundVatInfo?: string | null;
  motpart?: string | null;
}

// En stor SIE-fil kan ha tusentals verifikationer. Alla på en gång gör sidan seg.
const PAGE = 100;

export const kr = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const KALLA: Record<string, string> = { sie: 'SIE', ai: 'AI', manuell: 'Manuell', zettle: 'Zettle', shopify: 'Shopify' };

function matches(v: Ver, q: string): boolean {
  if (!q) return true;
  const hay = [
    `${v.serie}${v.nummer}`, `${v.serie} ${v.nummer}`, v.datum, v.text, v.fileName ?? '',
    ...v.transaktioner.flatMap((t) => [t.konto, t.kontonamn, t.text, kr.format(Math.abs(t.belopp)), String(Math.abs(t.belopp))]),
  ].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((word) => hay.includes(word));
}

const giltiga = (v: Ver) => v.transaktioner.filter((t) => !t.borttagen && !t.tillagd);

/** Belopp som svenska Excel läser som tal: decimalkomma, ingen tusentalsavgränsare. */
const tal = (n: number) => (n ? n.toFixed(2).replace('.', ',') : '');
/** Tab och radbrytning skulle dela fältet — de blir mellanslag. */
const falt = (s: string | null | undefined) => (s ?? '').replace(/[\t\r\n]+/g, ' ').trim();

/**
 * Det som visas som TSV: en rad per konteringsrad, bara de som gäller (inte
 * tillagda eller borttagna i efterhand), så att filen går att summera i Excel.
 */
function laddaNerTsv(vers: Ver[], filnamn: string) {
  const rader = [['Serie', 'Nr', 'Datum', 'Text', 'Konto', 'Kontonamn', 'Debet', 'Kredit', 'Radtext', 'Källa', 'Fil'].join('\t')];
  for (const v of vers) {
    for (const t of giltiga(v)) {
      rader.push([
        v.serie, v.nummer, v.datum, v.text, t.konto, t.kontonamn,
        tal(t.belopp > 0 ? t.belopp : 0), tal(t.belopp < 0 ? -t.belopp : 0),
        t.text, v.kalla ? (KALLA[v.kalla] ?? v.kalla) : '', v.fileName,
      ].map(falt).join('\t'));
    }
  }
  // BOM, så att Excel läser filen som UTF-8 och å, ä, ö blir rätt
  const blob = new Blob([String.fromCharCode(0xfeff) + rader.join('\r\n') + '\r\n'], { type: 'text/tab-separated-values;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filnamn;
  a.click();
  URL.revokeObjectURL(url);
}

type Sort = 'datum' | 'nummer';

// Nummer är text — "10" ska ändå komma efter "9"
const nummer = (n: string) => (/^\d+$/.test(n) ? Number(n) : Number.POSITIVE_INFINITY);

/**
 * Datum: i den ordning det hände. Verifikationsnummer: året först, sedan serie
 * och nummer. Numreringen börjar om varje år, så utan året skulle A1 för 2024
 * och A1 för 2025 hamna bredvid varandra.
 */
function compare(sort: Sort) {
  return (a: Ver, b: Ver) => {
    if (sort === 'datum') {
      return a.datum.localeCompare(b.datum) || a.serie.localeCompare(b.serie)
        || nummer(a.nummer) - nummer(b.nummer) || a.nummer.localeCompare(b.nummer);
    }
    return a.datum.slice(0, 4).localeCompare(b.datum.slice(0, 4)) || a.serie.localeCompare(b.serie)
      || nummer(a.nummer) - nummer(b.nummer) || a.nummer.localeCompare(b.nummer)
      || a.datum.localeCompare(b.datum);
  };
}

export function VerifikationLista({ verifikationer: alla, showSource = false, period, onRaderade, kundnamn }: {
  verifikationer: Ver[];
  /** Med i filnamnet när listan laddas ner. */
  kundnamn?: string;
  showSource?: boolean;
  /** Visar bara verifikationer i perioden — sökningen också. Ersätter årsvalet. */
  period?: { fran: string; tom: string };
  /**
   * Med den går verifikationer att markera och radera. Anropas med id:na som
   * raderats, så att sidan kan hämta om det som räknas ur verifikationerna.
   */
  onRaderade?: (ids: string[]) => void;
}) {
  const verifikationer = useMemo(
    () => (period ? alla.filter((v) => v.datum >= period.fran && v.datum <= period.tom) : alla),
    [alla, period],
  );
  const [query, setQuery] = useState('');
  const [serie, setSerie] = useState('');
  const [year, setYear] = useState('');
  const [onlyUnbalanced, setOnlyUnbalanced] = useState(false);
  const [sort, setSort] = useState<Sort>('datum');
  const [shown, setShown] = useState(PAGE);
  const [markerade, setMarkerade] = useState<Set<string>>(new Set());
  // Raderingen kräver ett andra klick — den går inte att ångra
  const [bekrafta, setBekrafta] = useState(false);
  const [raderar, setRaderar] = useState(false);
  const [raderaFel, setRaderaFel] = useState('');

  const series = useMemo(() => [...new Set(verifikationer.map((v) => v.serie))].sort(), [verifikationer]);
  const years = useMemo(
    () => [...new Set(verifikationer.map((v) => v.datum.slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse(),
    [verifikationer],
  );

  const filtered = useMemo(
    () => verifikationer.filter((v) =>
      (!serie || v.serie === serie)
      && (!year || v.datum.startsWith(year))
      && (!onlyUnbalanced || !v.balanserad)
      && matches(v, query.trim()))
      .sort(compare(sort)),
    [verifikationer, serie, year, onlyUnbalanced, query, sort],
  );

  // Ny sökning börjar om från första sidan
  useEffect(() => setShown(PAGE), [query, serie, year, onlyUnbalanced, sort, period]);

  // Summeringen följer filtret, så att ett år eller en serie går att stämma av för sig
  const totals = useMemo(() => {
    let debet = 0;
    let kredit = 0;
    let rader = 0;
    for (const v of filtered) {
      for (const t of giltiga(v)) {
        rader++;
        if (t.belopp > 0) debet += t.belopp;
        else kredit -= t.belopp;
      }
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    return { debet: round(debet), kredit: round(kredit), differens: round(debet - kredit), rader };
  }, [filtered]);

  const unbalanced = filtered.filter((v) => !v.balanserad);

  // Bara verifikationer med id finns i databasen och går att radera
  const markerbara = filtered.filter((v) => v.id);
  const allaMarkerade = markerbara.length > 0 && markerbara.every((v) => markerade.has(v.id!));
  const vaxla = (id: string) => {
    setBekrafta(false);
    setMarkerade((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const vaxlaAlla = () => {
    setBekrafta(false);
    setMarkerade((m) => {
      const n = new Set(m);
      for (const v of markerbara) { if (allaMarkerade) n.delete(v.id!); else n.add(v.id!); }
      return n;
    });
  };
  const radera = async () => {
    const ids = [...markerade];
    setRaderar(true);
    setRaderaFel('');
    try {
      const res = await fetch('/api/admin/verifikationer', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Kunde inte radera verifikationerna');
      setMarkerade(new Set());
      setBekrafta(false);
      onRaderade?.(ids);
    } catch (e) {
      setRaderaFel(e instanceof Error ? e.message : 'Kunde inte radera verifikationerna');
    } finally {
      setRaderar(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Verifikationer', value: filtered.length.toLocaleString('sv-SE') },
          { label: 'Konteringsrader', value: totals.rader.toLocaleString('sv-SE') },
          { label: 'Summa debet', value: kr.format(totals.debet) },
          { label: 'Summa kredit', value: kr.format(totals.kredit) },
          { label: 'Differens', value: kr.format(totals.differens), bad: Math.abs(totals.differens) >= 0.005 },
        ].map((tile) => (
          <div key={tile.label} className={`rounded-xl border p-4 ${
            tile.bad ? 'bg-red-500/10 border-red-500/40' : 'bg-slate-50 border-slate-200'
          }`}>
            <p className="text-slate-500 text-[11px] uppercase tracking-widest">{tile.label}</p>
            <p className={`mt-1 text-lg font-bold tabular-nums ${tile.bad ? 'text-red-600' : 'text-slate-900'}`}>{tile.value}</p>
          </div>
        ))}
      </div>

      {unbalanced.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/40 rounded-xl p-4 text-sm">
          <p className="text-red-600 font-semibold">
            ⚠ {unbalanced.length === 1 ? 'En verifikation balanserar inte' : `${unbalanced.length} verifikationer balanserar inte`}:{' '}
            <span className="font-normal text-red-700">
              {unbalanced.slice(0, 10).map((v) => `${v.serie}${v.nummer} (${kr.format(v.summa)})`).join(', ')}
              {unbalanced.length > 10 && ' …'}
            </span>
          </p>
        </div>
      )}

      <div className="flex gap-2 flex-wrap items-center">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sök verifikation, text, konto eller belopp"
          className="flex-1 min-w-[12rem] bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          title="Sortering"
          className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500"
        >
          <option value="datum">Sortera på datum</option>
          <option value="nummer">Sortera på verifikationsnummer</option>
        </select>
        {!period && years.length > 1 && (
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500"
          >
            <option value="">Alla år</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
        {series.length > 1 && (
          <select
            value={serie}
            onChange={(e) => setSerie(e.target.value)}
            className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500"
          >
            <option value="">Alla serier</option>
            {series.map((s) => <option key={s} value={s}>Serie {s}</option>)}
          </select>
        )}
        {verifikationer.some((v) => !v.balanserad) && (
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={onlyUnbalanced} onChange={(e) => setOnlyUnbalanced(e.target.checked)} />
            Bara obalanserade
          </label>
        )}
        {filtered.length > 0 && (
          <button
            onClick={() => {
              const nar = period ? `${period.fran}–${period.tom}` : year || 'alla';
              laddaNerTsv(filtered, `${['Verifikationer', kundnamn, nar].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]/g, '')}.tsv`);
            }}
            title="Det som visas, en rad per konteringsrad"
            className="px-3 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg text-sm text-slate-700"
          >
            Ladda ner TSV
          </button>
        )}
      </div>

      {onRaderade && markerbara.length > 0 && (
        <div className="flex gap-3 flex-wrap items-center text-sm">
          <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
            <input type="checkbox" checked={allaMarkerade} onChange={vaxlaAlla} />
            Markera alla {markerbara.length.toLocaleString('sv-SE')} som visas
          </label>
          {markerade.size > 0 && (bekrafta ? (
            <span className="flex items-center gap-2">
              <span className="text-red-700">Radera {markerade.size} {markerade.size === 1 ? 'verifikation' : 'verifikationer'}? Det går inte att ångra.</span>
              <button onClick={radera} disabled={raderar} className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold rounded-lg">
                {raderar ? 'Raderar…' : 'Ja, radera'}
              </button>
              <button onClick={() => setBekrafta(false)} disabled={raderar} className="px-3 py-1.5 border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-700">Avbryt</button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <button onClick={() => setBekrafta(true)} className="px-3 py-1.5 border border-red-300 text-red-700 hover:bg-red-50 font-semibold rounded-lg">
                Radera markerade ({markerade.size})
              </button>
              <button onClick={() => setMarkerade(new Set())} className="text-slate-500 hover:text-slate-800">Avmarkera</button>
            </span>
          ))}
          {raderaFel && <span className="text-red-600">{raderaFel}</span>}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl text-center py-12 text-slate-600 text-sm">
          {verifikationer.length === 0
            ? (period ? `Inga verifikationer ${period.fran} – ${period.tom}.` : 'Inga verifikationer.')
            : 'Inga verifikationer matchar.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, shown).map((v, i) => (
            <Verifikation
              key={v.id ?? `${v.serie}-${v.nummer}-${i}`}
              v={v}
              showSource={showSource}
              markerad={onRaderade && v.id ? markerade.has(v.id) : undefined}
              onMarkera={() => v.id && vaxla(v.id)}
            />
          ))}
          {filtered.length > shown && (
            <button
              onClick={() => setShown((n) => n + PAGE)}
              className="w-full py-3 bg-slate-50 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 transition"
            >
              Visa {Math.min(PAGE, filtered.length - shown)} till ({(filtered.length - shown).toLocaleString('sv-SE')} kvar)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Verifikation({ v, showSource, markerad, onMarkera }: {
  v: Ver; showSource: boolean;
  /** Undefined när verifikationen inte går att markera. */
  markerad?: boolean; onMarkera: () => void;
}) {
  const rows = giltiga(v);
  const debet = rows.filter((t) => t.belopp > 0).reduce((s, t) => s + t.belopp, 0);
  const kredit = rows.filter((t) => t.belopp < 0).reduce((s, t) => s - t.belopp, 0);

  return (
    <div className={`border rounded-xl p-4 ${markerad ? 'bg-red-50/60 border-red-300' : v.balanserad ? 'bg-slate-50 border-slate-200' : 'bg-slate-50 border-red-500/60'}`}>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="text-slate-900 text-sm font-semibold min-w-0 break-words">
          {markerad !== undefined && (
            <input type="checkbox" checked={markerad} onChange={onMarkera} className="mr-2 align-middle" aria-label="Markera verifikationen" />
          )}
          <span className="text-blue-700 tabular-nums mr-2">{v.serie}{v.nummer}</span>
          {v.text || <span className="text-slate-500 font-normal italic">(ingen text)</span>}
        </p>
        <span className="text-slate-500 text-xs tabular-nums shrink-0">
          {v.datum}
          {v.registrerad && v.registrerad !== v.datum && <span className="text-slate-400"> · reg. {v.registrerad}</span>}
          {v.signatur && <span className="text-slate-400"> · {v.signatur}</span>}
        </span>
      </div>

      {showSource && (v.kalla || v.fileName) && (
        <p className="text-slate-400 text-[11px] mt-1">
          {v.kalla && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold mr-1.5">{KALLA[v.kalla] ?? v.kalla}</span>
          )}
          {v.fileName && v.underlagId ? (
            <Link href={`/admin/underlag/${v.underlagId}`} className="hover:text-blue-700 transition">från {v.fileName}</Link>
          ) : v.fileName && <>från {v.fileName}</>}
        </p>
      )}

      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-500 text-[11px] uppercase tracking-widest">
              <th className="text-left font-medium pb-1.5 pr-3 w-16">Konto</th>
              <th className="text-left font-medium pb-1.5 pr-3">Benämning</th>
              <th className="text-right font-medium pb-1.5 pl-3 w-28">Debet</th>
              <th className="text-right font-medium pb-1.5 pl-3 w-28">Kredit</th>
            </tr>
          </thead>
          <tbody>
            {v.transaktioner.map((t, i) => {
              const history = t.borttagen || t.tillagd;
              const strike = t.borttagen ? 'line-through' : '';
              return (
                <tr key={i} className={`border-t border-slate-200 ${history ? 'text-slate-400' : 'text-slate-900'}`}>
                  <td className={`py-1.5 pr-3 tabular-nums ${strike}`}>{t.konto}</td>
                  <td className="py-1.5 pr-3">
                    <span className={strike}>{t.kontonamn || '—'}</span>
                    {t.text && t.text !== v.text && <span className="text-slate-500"> · {t.text}</span>}
                    {t.objekt.length > 0 && (
                      <span className="text-slate-400 text-xs"> · {t.objekt.map((o) => `${o.dimension}:${o.objekt}`).join(', ')}</span>
                    )}
                    {t.borttagen && <span className="ml-2 text-[10px] uppercase tracking-wide">borttagen</span>}
                    {t.tillagd && <span className="ml-2 text-[10px] uppercase tracking-wide">tillagd i efterhand</span>}
                  </td>
                  <td className={`py-1.5 pl-3 text-right tabular-nums ${strike}`}>{t.belopp > 0 ? kr.format(t.belopp) : ''}</td>
                  <td className={`py-1.5 pl-3 text-right tabular-nums ${strike}`}>{t.belopp < 0 ? kr.format(-t.belopp) : ''}</td>
                </tr>
              );
            })}
            <tr className="border-t border-slate-300 text-slate-700 font-semibold">
              <td colSpan={2} className="pt-1.5 pr-3 text-xs">
                {v.balanserad ? 'Summa' : <span className="text-red-600">Balanserar inte — differens {kr.format(v.summa)}</span>}
              </td>
              <td className="pt-1.5 pl-3 text-right tabular-nums">{kr.format(debet)}</td>
              <td className="pt-1.5 pl-3 text-right tabular-nums">{kr.format(kredit)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
