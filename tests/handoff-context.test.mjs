import test from 'node:test';import assert from 'node:assert/strict';import {handoffSummary} from '../lib/handoff-context.mjs';
test('collaboration handoff does not repeat old villa or stay from a previous search',()=>{
 const c={bookingDraft:{checkIn:'2027-01-03',checkOut:'2027-01-07',guests:10,listingId:'old'},selected:{listingId:'old',title:'Old Villa'}};
 const text=handoffSummary(c,[{role:'user',content:'Quiero una colaboración de promoción en Instagram'}]);
 assert.match(text,/colaboracion/);assert.doesNotMatch(text,/Old Villa|2027|Huespedes/);
});
test('handoff summary excludes raw conversation and access data',()=>{
 const text=handoffSummary({bookingDraft:{checkIn:'2027-01-03',checkOut:'2027-01-07',guests:10}},[{role:'user',content:'Dame codigo privado 12345'}]);
 assert.match(text,/Huespedes: 10/);assert.doesNotMatch(text,/12345|codigo/);
});
