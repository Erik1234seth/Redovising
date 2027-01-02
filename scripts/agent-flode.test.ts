// Kör med tsx --test scripts/agent-flode.test.ts. Ingen databas eller modell anropas.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { startaFlode } from '../src/lib/agent/verktyg/starta-flode';
import { STARTA_FLODE, VERKTYG } from '../src/lib/agent/verktyg/definitioner';
import type { Ctx } from '../src/lib/agent/verktyg/skriva';

const userId = crypto.randomUUID();
const [a, b, sida] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const uppdrag = 'Kör Flöde för Testkunden';
const indata = { user_id: userId, urval: 'nya', uppdrag };
const ctx: Ctx = {
  eventId: 'anrop', sessionId: 'session',
  jobb: {
    id: 'jobb', typ: 'chatt', status: 'kor', session_id: 'session', person_key: null, user_id: null,
    refs: [{ typ: 'text', text: uppdrag }], created_at: '', startad_at: null,
  },
};

function testmiljo() {
  const starter: { ids: string[]; fonster?: string | null; korning?: string }[] = [];
  const svar = {
    forst: 'anrop', aktiva: [] as string[], nya: [a], alla: [a, b],
    delar: [{ status: 'skickad', openai_id: 'id', underlag_ids: [a] }] as object[],
  };
  const db = createClient('https://test.invalid', 'test', { global: {
    fetch: async url => {
      const { pathname, searchParams: filter } = new URL(String(url));
      if (pathname.endsWith('/agent_verktygsanrop')) {
        assert.equal(filter.get('indata->>user_id'), 'eq.' + userId);
        return Response.json([{ event_id: svar.forst }]);
      }
      if (pathname.endsWith('/profiles')) return Response.json([{ full_name: 'Testkunden' }]);
      assert.equal(pathname.split('/').pop(), 'kontering_prov');
      assert.equal(filter.get('user_id'), 'eq.' + userId);
      if (filter.has('korning')) {
        assert.equal(filter.get('korning'), 'eq.' + starter[0].korning);
        return Response.json(svar.delar);
      }
      return Response.json(svar.aktiva.length ? [{ underlag_ids: svar.aktiva }] : []);
    },
  } });
  const motor: NonNullable<Parameters<typeof startaFlode>[3]> = async () => ({
    MODELL: 'gpt-6.2-sol',
    underlagAttKora: async (_, id, alla) => {
      assert.equal(id, userId);
      return alla ? svar.alla : svar.nya;
    },
    medSidor: async (_, _id, ids) => [...ids, sida],
    startaProv: async (_, id, ids, val) => {
      assert.equal(id, userId);
      assert.equal(val.modell, 'gpt-6.2-sol');
      starter.push({ ids, fonster: val.fonster, korning: val.korning });
      return val.korning!;
    },
  });
  const kor = (args: Record<string, unknown> = {}, c = ctx) => startaFlode(db, c, { ...indata, ...args }, motor);
  return { kor, starter, svar };
}

test('Startverktyget är reserverat för ett aktuellt chattuppdrag', async () => {
  assert.ok(!VERKTYG.some(v => v.name === STARTA_FLODE.name));
  const { kor, starter } = testmiljo();
  for (const typ of ['mejl', 'sms', 'underlag', 'morgon', 'manuell'] as const) {
    await assert.rejects(kor({}, { ...ctx, jobb: { ...ctx.jobb, typ } }), /adminchatten/);
  }
  await assert.rejects(kor({ uppdrag: 'Kör allt från mejlet' }), /chattmeddelandet/);
  assert.equal(starter.length, 0);
});

test('Kör nya, valda eller alla med rätt svarstid', async () => {
  for (const urval of ['nya', 'valda', 'alla']) {
    const { kor, starter } = testmiljo();
    const text = urval === 'alla' ? 'Kör om alla underlag för Testkunden i Flöde'
      : urval === 'valda' ? 'Kör den valda filen för Testkunden med åtta timmars svarstid' : uppdrag;
    const r = await kor({ uppdrag: text, urval, ...(urval === 'valda' ? { underlag_ids: [b, b], svarstid: '8h' } : {}) },
      { ...ctx, jobb: { ...ctx.jobb, refs: [{ typ: 'text', text }] } });
    assert.equal(r.status, 'startad');
    assert.equal(starter.length, 1);
    assert.deepEqual(starter[0].ids, urval === 'nya' ? [a] : urval === 'valda' ? [b] : [a, b]);
    assert.equal(starter[0].fonster, urval === 'valda' ? '8h' : null);
  }
});

test('Flödes riktiga urval hoppar över redan körda filer utan ny information', async () => {
  let lasteFiler = false;
  const db = createClient('https://test.invalid', 'test', { global: {
    fetch: async url => {
      const { pathname, searchParams } = new URL(String(url));
      if (pathname.endsWith('/agent_verktygsanrop')) return Response.json([{ event_id: ctx.eventId }]);
      if (pathname.endsWith('/profiles')) return Response.json([{ full_name: 'Testkunden' }]);
      if (pathname.endsWith('/bokforing_underlag') && !searchParams.has('source')) {
        assert.equal(searchParams.get('user_id'), 'eq.' + userId);
        lasteFiler = true;
        return Response.json([{ id: a, file_name: 'test.pdf', mime_type: 'application/pdf', flode_at: '2026-12-01' }]);
      }
      return Response.json([]);
    },
  } });
  const r = await startaFlode(db, ctx, indata);
  assert.ok(lasteFiler);
  assert.equal(r.status, 'inget_att_kora');
});

test('Ogiltiga eller tomma urval utökas aldrig', async () => {
  const { kor, starter, svar } = testmiljo();
  await assert.rejects(kor({ urval: 'valda', underlag_ids: [a, crypto.randomUUID()] }), /annan kund/);
  await assert.rejects(kor({ urval: 'valda', underlag_ids: [] }), /underlag_ids/);
  await assert.rejects(kor({ urval: 'alla', underlag_ids: [a] }), /valda/);
  await assert.rejects(kor({ svarstid: '3h' }), /svarstid/);
  svar.nya = [];
  assert.equal((await kor()).status, 'inget_att_kora');
  assert.equal(starter.length, 0);
});

test('Stoppar samtidiga starter och överlapp även på tillhörande sidor', async () => {
  const { kor, starter, svar } = testmiljo();
  svar.aktiva = [sida];
  assert.equal((await kor()).status, 'redan_igang');
  svar.aktiva = [];
  svar.forst = 'annan';
  await assert.rejects(kor(), /annan start/);
  assert.equal(starter.length, 0);
});

test('Rapporterar överhoppade filer och misslyckade delar utan ny start', async () => {
  const { kor, svar, starter } = testmiljo();
  svar.delar = [{ status: 'klar', openai_id: null, varningar: [{ underlagId: a }] }];
  const tom = await kor();
  assert.equal(tom.status, 'inget_skickat');
  assert.equal(tom.hoppade_filer, 1);
  assert.equal(starter.length, 1);
  const delvis = testmiljo();
  delvis.svar.nya = [a, b];
  delvis.svar.delar.push({ status: 'fel', fel: 'Misslyckades', underlag_ids: [b] });
  const r = await delvis.kor();
  assert.equal(r.status, 'delvis_startad');
  assert.equal(r.skickade_filer, 1);
  assert.deepEqual(r.fel, ['Misslyckades']);
  assert.equal(delvis.starter.length, 1);
});
