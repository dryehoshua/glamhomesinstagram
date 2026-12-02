import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog, buildBookingLink, validateStay } from '../lib/catalog.mjs';

const id = '695fd09d1d66b80031baa14e';
const row = { listing_id: id, title: 'Villa test', city: 'Miami', accommodates: 12, bedrooms: 4,
  active_public: 1, public_url_en: `https://theglamhomes.guestybookings.com/en/properties/${id}?token=old` };
const snapshot = rows => ({ source: 'https://theglamhomes.guestybookings.com/en/properties',
  generated_at: '2026-05-20T00:09:06Z', public_listing_count: rows.length, rows });
const stay = { checkIn: '2027-01-10', checkOut: '2027-01-15', guests: 8 };

test('historical import retains provenance without authorizing recommendations', () => {
  const c = new Catalog();
  try {
    c.importLegacy(snapshot([row]));
    assert.equal(c.status().records, 1);
    assert.equal(c.status().public_membership_verified, 0);
    assert.equal(c.get(id).description_json, null);
    assert.equal(c.search({ guests: 8 })[0].publication, 'historical_only');
    assert.equal(c.search({ guests: 13 }).length, 0);
    assert.equal(c.importLegacy(snapshot([row])).added, 0);
  } finally { c.close(); }
});

test('bad or duplicate exports cannot partially change the catalog', () => {
  const c = new Catalog();
  try {
    assert.throws(() => c.importLegacy(snapshot([row, row])), /duplicados/);
    assert.equal(c.status().records, 0);
    assert.throws(() => c.importLegacy({ ...snapshot([row]), public_listing_count: 2 }), /incompleto/);
  } finally { c.close(); }
});

test('links encode dates and guests, strip tokens and validate destination', () => {
  const p = { ...row, public_url: row.public_url_en };
  const url = new URL(buildBookingLink(p, stay));
  assert.equal(url.pathname, `/es/properties/${id}`);
  assert.equal(url.searchParams.get('checkIn'), stay.checkIn);
  assert.equal(url.searchParams.get('checkOut'), stay.checkOut);
  assert.equal(url.searchParams.get('minOccupancy'), '8');
  assert.equal(url.searchParams.has('token'), false);
  assert.throws(() => buildBookingLink({ ...p, public_url: 'https://example.com' }, stay));
  assert.throws(() => buildBookingLink({ ...p, accommodates: 7 }, stay), /capacidad/);
});

test('dates and occupancy reject impossible or ambiguous input', () => {
  for (const changes of [
    { checkIn: '2027-02-30' }, { checkIn: '10/01/2027' }, { checkOut: stay.checkIn },
    { checkOut: '2026-01-01' }, { guests: 1.5 }, { guests: 0 }, { guests: '8' },
  ]) assert.throws(() => validateStay({ ...stay, ...changes }));
  assert.deepEqual(validateStay(stay), stay);
});
