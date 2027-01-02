// Kör med tsx --test scripts/regelark.test.ts. Ingen anslutning till Google eller databasen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { rubrik, synkad, tillFalt } from '../src/lib/regelark';
import { jamka } from '../src/lib/regelark-synk';
import { Regelverksfel, type Post } from '../src/lib/regelverk';

const post = (regel = 'Första', nyckel = 'LÖP-001'): Post => ({
  andradAt: '2027-01-01', slag: 'regel', nyckel, data: { kategori: 'Test', regel, villkor: 'Köp', typ: 'Intern policy' },
});
const mall = () => ({
  regel: { id: 1, rader: [rubrik('regel'), synkad(post())] },
  konto: { id: 2, rader: [rubrik('konto')] },
  leverantor: { id: 3, rader: [rubrik('leverantor')] },
});
const ingenSkrivning = async () => assert.fail('Oväntad skrivning till databasen');

test('Sheets till admin, därefter ingen rundgång', async () => {
  const ark = mall();
  ark.regel.rader[1][3] = 'Andra';
  const svar = await jamka(ark, [post()], async (slag, id, v, fore) => {
    assert.equal(id, 'LÖP-001');
    assert.deepEqual(tillFalt(slag, v), post('Andra').data);
    assert.deepEqual(fore, post());
  });
  assert.equal(svar.tillDatabas, 1);
  const kopia = structuredClone(ark);
  await jamka(ark, [post('Andra')], ingenSkrivning);
  assert.deepEqual(ark, kopia);
});

test('Ändringar i admin följer ID efter sortering. En saknad rad återställs.', async () => {
  const ark = mall();
  const b = post('B', 'LÖP-002');
  ark.regel.rader.splice(1, 0, synkad(b));
  const c = post('C', 'LÖP-003');
  const svar = await jamka(ark, [post('Ny'), b, c], ingenSkrivning);
  assert.equal(svar.tillArk, 2);
  assert.deepEqual(ark.regel.rader.slice(1), [synkad(b), synkad(post('Ny')), synkad(c)]);
});

test('Konflikt bevarar båda versionerna. HÄMTA väljer admin.', async () => {
  const ark = mall();
  ark.regel.rader[1][3] = 'Sheets';
  const svar = await jamka(ark, [post('Admin')], ingenSkrivning);
  assert.equal(svar.fel, 1);
  assert.equal(ark.regel.rader[1][3], 'Sheets');
  assert.match(ark.regel.rader[1][5], /Konflikt/);
  ark.regel.rader[1][5] = 'HÄMTA';
  await jamka(ark, [post('Admin')], ingenSkrivning);
  assert.deepEqual(ark.regel.rader[1], synkad(post('Admin')));
});

test('En borttagen post återuppstår inte. Ångra i admin återställer status.', async () => {
  const ark = mall();
  await jamka(ark, [], ingenSkrivning);
  assert.match(ark.regel.rader[1][5], /Borttagen/);
  await jamka(ark, [post()], ingenSkrivning);
  assert.deepEqual(ark, mall());
});

test('Avbryt vid ändrat ID eller dubblett', async () => {
  const ark = mall();
  ark.regel.rader[1][0] = 'LÖP-023';
  assert.equal((await jamka(ark, [post()], ingenSkrivning)).fel, 1);
  ark.regel.rader.push(synkad(post()));
  assert.equal((await jamka(ark, [post()], ingenSkrivning)).fel, 2);
});

test('En ny leverantör skapas en gång även vid avbrott efter INSERT', async () => {
  const ark = mall();
  const ny: Post = { slag: 'leverantor', nyckel: crypto.randomUUID(), andradAt: '2027-01-01',
    data: { namn: 'Test', land: '', nummer: '001', instruktion: 'Text', regler: ['LÖP-001'] } };
  const rad = synkad(ny);
  rad[6] = ny.nyckel + ':ny';
  ark.leverantor.rader.push(rad);
  const fore = structuredClone(ark);
  assert.equal((await jamka(ark, [post()], async (_, id) => { assert.equal(id, ny.nyckel); })).tillDatabas, 1);
  await jamka(fore, [post(), ny], ingenSkrivning);
  assert.deepEqual(fore, ark);
});

test('Valideringsfel lämnar användarens text och försöker igen efter rättning', async () => {
  const ark = mall();
  ark.regel.rader[1][3] = '';
  await jamka(ark, [post()], async () => { throw new Regelverksfel('Saknas'); });
  assert.equal(ark.regel.rader[1][5], 'Saknas');
  ark.regel.rader[1][3] = 'Rättad';
  assert.equal((await jamka(ark, [post()], async () => {})).tillDatabas, 1);
});
