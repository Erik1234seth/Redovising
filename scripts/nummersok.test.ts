import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { soknummer, sokProfiler } from '../src/lib/nummersok';
import { hittaPerson } from '../src/lib/agent/verktyg/person';
import { harTraff } from '../src/app/admin/_nummersok';
import { POST } from '../src/app/api/admin/people/nummer/route';

function testdatabas(...nummer: string[]) {
  const profiler = nummer.map((org_nr, i) => ({
    id: String(i), org_nr, email: `kund${i}@example.test`, full_name: null, company_name: 'Firma', phone: null,
  }));
  return createClient('https://test.invalid', 'test', { global: {
    fetch: async url => {
      const { pathname, searchParams } = new URL(String(url));
      if (!pathname.endsWith('/profiles')) return Response.json([]);
      const id = searchParams.get('id');
      if (id) return Response.json(profiler.find((p) => id === 'eq.' + p.id));
      const filter = searchParams.get('org_nr')!;
      assert.match(filter, /^like\./);
      const monster = new RegExp('^' + filter.slice(5).replaceAll('%', '.*') + '$');
      return Response.json(profiler.filter((p) => monster.test(p.org_nr)));
    },
  } });
}

test('kräver hela numret och skiljer på telefon och personnummer med plustecken', () => {
  assert.equal(soknummer(' 1912 12 12-1212 '), '191212121212');
  assert.equal(soknummer('121212+1212'), '1212121212');
  assert.equal(soknummer('556000–0000'), '5560000000');
  for (const v of ['+46701234567', '121212', '121212-121', 'a1212121212', '12121212121', null, 123]) {
    assert.equal(soknummer(v), null);
  }
});

test('olika format och dubbletter hittas, men enbart samma slutsiffror räcker inte', async () => {
  const db = testdatabas('19121212-1212', '1212121212', '121212 12 12', '111111-1212');
  const svar = await sokProfiler(db, '121212-1212');
  assert.deepEqual(svar.map((p) => p.id), ['0', '1', '2']);
  assert.ok(svar.every((p) => !('org_nr' in p)));
  assert.ok(harTraff(['3', '1'], svar));
  assert.ok(!harTraff(['3'], svar));
  assert.deepEqual((await sokProfiler(db, '201212121212')).map((p) => p.id), ['1', '2']);
});

test('ofullständiga sökningar avvisas av admin-API:t', async () => {
  const res = await POST(new Request('https://test.invalid', { method: 'POST', body: JSON.stringify({ nummer: '121212' }) }));
  assert.equal(res.status, 400);
});

test('assistentens mejluppslag använder kontot och skapar inget telefonnummer av sökningen', async () => {
  const db = testdatabas('19121212-1212', '5560000000');
  for (const fraga of ['1212121212', 'pnr:19121212-1212']) {
    const p = await hittaPerson(db, fraga);
    assert.deepEqual(p.emails, ['kund0@example.test']);
    assert.deepEqual(p.phones, []);
  }
  assert.equal((await hittaPerson(db, 'orgnr:556000-0000')).userId, '1');
  await assert.rejects(hittaPerson(db, 'pnr:010101-1111'), /Ingen kund/);
  assert.deepEqual((await hittaPerson(db, '0701234567')).phones, ['+46701234567']);
});

test('assistenten kräver ett kontoval om numret är delat', async () => {
  await assert.rejects(hittaPerson(testdatabas('1212121212', '19121212-1212'), '121212-1212'), /Flera konton/);
});
