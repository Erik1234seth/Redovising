/**
 * En sparad mejlfil (.eml) i sina delar: texten och bilagorna. Byrån laddar
 * ibland upp en hel mapp mejl med kvitton — då ligger kvittot i texten eller
 * som bilaga, och båda ska läsas av Flöde (se packaUppEml i ./zip).
 *
 * Bara det som behövs: rubrikerna, multipart (också i flera nivåer), base64,
 * quoted-printable och teckenkodningen. HTML görs om till text.
 */

export interface EmlDelar {
  amne: string;
  fran: string;
  datum: string;
  text: string;
  bilagor: { namn: string; mime: string; bytes: Buffer }[];
}

type Rubriker = Map<string, string>;

function delaRubriker(raw: string): { rubriker: Rubriker; kropp: string } {
  const slut = raw.search(/\r?\n\r?\n/);
  const huvud = slut < 0 ? raw : raw.slice(0, slut);
  const kropp = slut < 0 ? '' : raw.slice(slut).replace(/^\r?\n\r?\n/, '');
  const rubriker: Rubriker = new Map();
  // Fortsättningsrader börjar med blanksteg och hör till raden före
  for (const rad of huvud.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = rad.indexOf(':');
    if (i > 0) rubriker.set(rad.slice(0, i).trim().toLowerCase(), rad.slice(i + 1).trim());
  }
  return { rubriker, kropp };
}

/** Ett parametervärde ur en rubrik: boundary, charset, name, filename (också filename*=utf-8''…). */
function parameter(rubrik: string | undefined, namn: string): string | null {
  if (!rubrik) return null;
  const utokad = rubrik.match(new RegExp(`${namn}\\*=([^']*)'[^']*'([^;]+)`, 'i'));
  if (utokad) {
    try { return avkoda(Buffer.from(decodeURIComponent(utokad[2].trim()).split('').map((c) => c.charCodeAt(0))), utokad[1] || 'utf-8'); } catch { /* vidare */ }
  }
  const delar = rubrik.match(new RegExp(`${namn}\\*0\\*?=`, 'i'))
    ? [...rubrik.matchAll(new RegExp(`${namn}\\*\\d+\\*?="?([^";]*)"?`, 'gi'))].map((m) => m[1]).join('')
    : null;
  if (delar) return ordkodat(delar);
  const m = rubrik.match(new RegExp(`(?:^|;)\\s*${namn}\\s*=\\s*(?:"([^"]*)"|([^;]+))`, 'i'));
  return m ? ordkodat((m[1] ?? m[2]).trim()) : null;
}

function avkoda(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function qp(text: string): Buffer {
  const utan = text.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < utan.length; i++) {
    const c = utan[i];
    if (c === '=' && /^[0-9A-F]{2}$/i.test(utan.slice(i + 1, i + 3))) {
      bytes.push(parseInt(utan.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(utan.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** =?utf-8?B?…?= och =?iso-8859-1?Q?…?= i rubriker och filnamn. */
function ordkodat(text: string): string {
  return text
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset: string, kod: string, data: string) => {
      const bytes = kod.toUpperCase() === 'B' ? Buffer.from(data, 'base64') : qp(data.replace(/_/g, ' '));
      return avkoda(bytes, charset);
    });
}

function kroppBytes(kropp: string, kodning: string | undefined): Buffer {
  const k = (kodning ?? '').toLowerCase();
  if (k === 'base64') return Buffer.from(kropp.replace(/\s+/g, ''), 'base64');
  if (k === 'quoted-printable') return qp(kropp);
  return Buffer.from(kropp, 'latin1');
}

export function htmlTillText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function lasDel(raw: string, ut: { text: string[]; html: string[]; bilagor: EmlDelar['bilagor'] }, djup: number) {
  const { rubriker, kropp } = delaRubriker(raw);
  const typ = rubriker.get('content-type') ?? 'text/plain';
  const mime = typ.split(';')[0].trim().toLowerCase();
  const disposition = rubriker.get('content-disposition') ?? '';
  const namn = parameter(disposition, 'filename') ?? parameter(typ, 'name');

  if (mime.startsWith('multipart/') && djup < 10) {
    const grans = parameter(typ, 'boundary');
    if (!grans) return;
    const delar = kropp.split(new RegExp(`\\r?\\n?--${grans.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*\\r?\\n?`));
    for (const del of delar.slice(1)) if (del.trim()) lasDel(del, ut, djup + 1);
    return;
  }

  const bytes = kroppBytes(kropp, rubriker.get('content-transfer-encoding'));
  const arBilaga = !!namn || /^attachment/i.test(disposition) || !(mime.startsWith('text/') || mime === 'message/rfc822');
  if (arBilaga) {
    if (bytes.length) ut.bilagor.push({ namn: namn || `bilaga-${ut.bilagor.length + 1}`, mime, bytes });
    return;
  }
  if (mime === 'message/rfc822') {
    lasDel(bytes.toString('latin1'), ut, djup + 1);
    return;
  }
  const text = avkoda(bytes, parameter(typ, 'charset') ?? 'utf-8');
  if (mime === 'text/html') ut.html.push(text);
  else ut.text.push(text);
}

export function tolkaEml(bytes: Buffer): EmlDelar {
  // latin1 bevarar varje byte, så att base64 och 8-bitars text kan avkodas rätt i varje del
  const raw = bytes.toString('latin1');
  const { rubriker } = delaRubriker(raw);
  const ut = { text: [] as string[], html: [] as string[], bilagor: [] as EmlDelar['bilagor'] };
  lasDel(raw, ut, 0);
  const rubrik = (n: string) => ordkodat(avkoda(Buffer.from(rubriker.get(n) ?? '', 'latin1'), 'utf-8'));
  // Textdelen är ibland bara "Öppna mejlet i webbläsaren" medan kvittot står i HTML-delen. Då gäller HTML:en
  const ren = ut.text.join('\n\n').trim();
  const html = htmlTillText(ut.html.join('\n'));
  const text = html.length > ren.length * 2 + 200 ? html : ren || html;
  return { amne: rubrik('subject'), fran: rubrik('from'), datum: rubrik('date'), text, bilagor: ut.bilagor };
}
