/**
 * Frågorna till kunden (tabellen kundfragor, supabase/kundfragor.sql).
 * Delas av servern, Flöde och kundens sida — inga importer härifrån till
 * sådant som bara finns på servern.
 */

export type Fragetyp = 'val' | 'text' | 'datum' | 'fil';
export type Fragestatus = 'forslag' | 'skickad' | 'besvarad' | 'hoppad' | 'borttagen' | 'inaktuell';

export interface Alternativ {
  text: string;
  /** Följdfråga som visas när alternativet är valt, t.ex. "Vilka var med?". */
  folj?: string;
  /** Följdfrågan besvaras med ett foto eller en fil i stället för text. */
  foljFil?: boolean;
}

export interface Svar {
  /** vet_ej: kunden vet inte. ej_betald: fakturan är inte betald än. */
  typ: Fragetyp | 'vet_ej' | 'ej_betald';
  /** Det valda alternativet, eller kundens egen text. */
  text?: string;
  /** Svaret på följdfrågan. */
  folj?: string;
  /** YYYY-MM-DD */
  datum?: string;
  /** Med ett betaldatum: kontot det betalades från eller kom in på. */
  konto?: 'foretag' | 'privat';
  /** Betald, men kunden vet inte när: datum är det vi antar (AntagenBetaldag). */
  ungefar?: true;
  /** Underlagen kunden laddade upp. */
  filer?: string[];
}

export interface Kundfraga {
  id: string;
  user_id: string;
  status: Fragestatus;
  /** betalning: har fakturan betalats (kontantmetoden). Svaret tas emot av koden, inte av AI:n. */
  kalla: 'flode' | 'betalning';
  typ: Fragetyp;
  fraga: string;
  forklaring: string | null;
  alternativ: Alternativ[];
  generell: boolean;
  transaktion_ids: string[];
  underlag_ids: string[];
  bakgrund: string | null;
  svar: Svar | null;
  ordning: number;
  skickad_at: string | null;
  besvarad_at: string | null;
  behandlad_at: string | null;
  behandling_fel: string | null;
  forsok: number;
  kontext_sparad_at: string | null;
  korning: string | null;
  created_at: string;
}

/** Ett köp som frågan gäller, så som det visas. */
export interface Kop {
  id: string;
  datum: string | null;
  motpart: string | null;
  beskrivning: string | null;
  belopp: number;
  valuta: string;
  riktning: 'in' | 'ut';
  underlagId: string | null;
}

/** En fil som frågan gäller, på kundens sida. */
export interface Fragefil {
  id: string;
  /** Underlaget filen hör till: samma som köpets underlagId, också för sidor av det. */
  underlagId: string;
  namn: string;
  typ: 'bild' | 'pdf' | 'annan';
  /** Filen precis som kunden skickade in den. */
  url: string | null;
  /** Vår förminskade kopia, bara till miniatyrerna. */
  mini: string | null;
}

/** Frågan på kundens sida. Bakgrunden till byrån följer aldrig med. */
export interface KundensFraga {
  id: string;
  kalla: 'flode' | 'betalning';
  typ: Fragetyp;
  fraga: string;
  forklaring: string | null;
  alternativ: Alternativ[];
  kop: Kop[];
  filer: Fragefil[];
  svar: Svar | null;
  /** Kunden väljer också konto: betaldagen, för den som inte betalar allt privat. */
  valjKonto: boolean;
  /** Dagen vi bokför på när kunden vet att fakturan är betald men inte när. */
  antagenBetaldag: AntagenBetaldag | null;
}

/** Förfallodagen, om den har varit. Annars dagens datum, eller fakturans datum när förfallodagen saknas. */
export interface AntagenBetaldag { datum: string; vad: 'förfallodagen' | 'dagens datum' | 'fakturans datum' }

export const DATUMFORMAT = /^\d{4}-\d{2}-\d{2}$/;

/** Svaret i en mening, till byrån och till konterings-AI:n. */
export function svarText(s: Svar | null): string {
  if (!s) return '';
  switch (s.typ) {
    case 'vet_ej': return 'Vet inte';
    case 'ej_betald': return 'Inte betald än';
    case 'datum': return [s.ungefar ? `Betald, vet inte när. Bokförs ${s.datum}` : s.datum, s.konto && (s.konto === 'privat' ? 'privat konto' : 'företagskontot')].filter(Boolean).join(', ');
    case 'fil': return s.filer?.length === 1 ? 'Laddade upp en fil' : `Laddade upp ${s.filer?.length ?? 0} filer`;
    default: return [s.text, s.folj, s.filer?.length ? 'laddade upp en fil' : ''].filter((x) => x?.trim()).join(' — ');
  }
}
