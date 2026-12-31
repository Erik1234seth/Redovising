// Kör med tsx --test scripts/bank-kontoval.test.ts. Ingen bank eller databas behövs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { bekraftaKonton, sparaSession, synkaBank } from '../src/lib/bank/sync';

type Konto = { konto_hash: string; vald: boolean };
const bank = { name: 'Testbank', country: 'SE' };
const session = (...hashar: string[]) => ({
  session_id: 'ny',
  accounts: hashar.map((identification_hash) => ({ identification_hash, uid: identification_hash })),
});

// Låt Supabase-klienten bygga riktiga frågor men fånga dem innan de går ut.
function databas(konton: Konto[], giltigTill: string | null = null) {
  const anrop: { metod: string; tabell: string; filter: URLSearchParams; data: unknown }[] = [];
  const db = createClient('https://test.invalid', 'test', {
    global: {
      fetch: async (url, init) => {
        const { pathname, searchParams: filter } = new URL(String(url));
        const tabell = pathname.split('/').pop()!;
        const metod = init?.method ?? 'GET';
        anrop.push({ metod, tabell, filter, data: init?.body ? JSON.parse(String(init.body)) : null });
        if (tabell === 'bank_kopplingar' && metod === 'GET') {
          return Response.json([{ session_id: 'ny', giltig_till: giltigTill }]);
        }
        if (tabell === 'bank_konton') {
          return Response.json(filter.has('vald') ? konton.filter((k) => k.vald) : konton);
        }
        return Response.json([]);
      },
    },
  });
  return { db, anrop };
}

for (const hashar of [['a'], ['a', 'b']]) {
  test(hashar.length === 1 ? 'ett ensamt konto väntar på bekräftelse' : 'flera nya konton väntar på bekräftelse', async () => {
    const { db, anrop } = databas([]);
    const resultat = await sparaSession(db, 'kund', bank, session(...hashar));
    assert.equal(resultat.visaKontoval, true);
    const sparade = anrop.find((a) => a.tabell === 'bank_konton' && a.metod === 'POST')?.data as Konto[];
    assert.deepEqual(sparade.map((k) => k.vald), hashar.map(() => false));
  });
}

for (const vald of [false, true]) {
  test(`återanslutning bevarar vald=${vald} och visar rätt nästa steg`, async () => {
    const { db, anrop } = databas([{ konto_hash: 'a', vald }]);
    const resultat = await sparaSession(db, 'kund', bank, session('a'));
    assert.equal(resultat.visaKontoval, !vald);
    const uppdaterade = anrop.find((a) => a.tabell === 'bank_konton' && a.metod === 'POST')?.data as Konto[];
    assert.equal('vald' in uppdaterade[0], false);
  });
}

test('ett nytt konto bredvid ett aktivt konto kräver ett eget val', async () => {
  const { db, anrop } = databas([{ konto_hash: 'a', vald: true }]);
  const resultat = await sparaSession(db, 'kund', bank, session('a', 'b'));
  assert.equal(resultat.visaKontoval, true);
  const rader = anrop.filter((a) => a.tabell === 'bank_konton' && a.metod === 'POST').flatMap((a) => a.data as Konto[]);
  assert.deepEqual(rader.map((k) => [k.konto_hash, k.vald]), [['a', undefined], ['b', false]]);
});

test('bekräftelse uppdaterar flera konton tillsammans inom kundens bankkoppling', async () => {
  const { db, anrop } = databas(['a', 'b'].map((konto_hash) => ({ konto_hash, vald: false })));
  assert.equal(await bekraftaKonton(db, 'kund', 'ny', ['a', 'b']), true);
  const patch = anrop.filter((a) => a.metod === 'PATCH');
  assert.equal(patch.length, 1);
  assert.deepEqual(patch[0].data, { vald: true });
  assert.equal(patch[0].filter.get('user_id'), 'eq.kund');
  assert.equal(patch[0].filter.get('session_id'), 'eq.ny');
  assert.equal(patch[0].filter.get('konto_hash'), 'in.(a,b)');
});

test('fel konto eller utgånget medgivande stoppar hela valet', async () => {
  const konton = [{ konto_hash: 'a', vald: false }];
  const aktiv = databas(konton);
  const gammal = databas(konton, '2000-01-01');
  assert.equal(await bekraftaKonton(aktiv.db, 'kund', 'ny', ['a', 'okänd']), false);
  assert.equal(await bekraftaKonton(gammal.db, 'kund', 'ny', ['a']), false);
  assert.equal([...aktiv.anrop, ...gammal.anrop].some((a) => a.metod === 'PATCH'), false);
});

test('ingen hämtning eller ny synktid när inga konton är valda', async () => {
  const { db, anrop } = databas([{ konto_hash: 'a', vald: false }]);
  const resultat = await synkaBank(db, 'kund');
  assert.deepEqual(resultat.fel, []);
  assert.equal(resultat.transaktioner, 0);
  assert.equal(anrop.some((a) => a.tabell === 'bank_kopplingar' && a.metod === 'PATCH'), false);
});
