import test from'node:test';import assert from'node:assert/strict';import{publicQuote}from'../lib/quotes.mjs';import{GuestyClient}from'../lib/guesty.mjs';
const stay={listingId:'aaaaaaaaaaaaaaaaaaaaaaa0',checkIn:'2099-01-01',checkOut:'2099-01-05',guests:8};
const fixture=()=>({unitTypeId:stay.listingId,checkInDateLocalized:stay.checkIn,checkOutDateLocalized:stay.checkOut,guestsCount:8,expiresAt:new Date(Date.now()+3600000).toISOString(),rates:{ratePlans:[{notApplicable:null,ratePlan:{active:true,name:'Standard',cancellationPolicy:'firm'},money:{money:{currency:'USD',subTotalPrice:1000,totalTaxes:100,hostPayout:99999}}}]}});
test('quote totals add taxes to subtotal, preserve currency and reject mismatched, blocked or expired quotes',()=>{
 const q=fixture(),price=publicQuote(q,stay);assert.equal(price.total,1100);assert.equal(price.nightlyAverage,275);assert.equal(price.currency,'USD');assert.equal(price.hostPayout,undefined);
 assert.equal(publicQuote({...q,guestsCount:2},stay),null);assert.equal(publicQuote({...q,unitTypeId:'private'},stay),null);assert.equal(publicQuote({...q,expiresAt:'2000-01-01'},stay),null);
 q.rates.ratePlans[0].notApplicable={minNights:true};assert.equal(publicQuote(q,stay),null);
});
test('quote requests never bypass calendar or terms and repeat requests reuse a short cache',async()=>{
 let calls=0;const client=new GuestyClient({fetchImpl:async(url,options)=>{calls++;assert.match(url,/\/v1\/quotes\?/);assert.equal(options.method,'POST');const body=JSON.parse(options.body);for(const k of ['ignoreCalendar','ignoreTerms','ignoreBlocks'])assert.equal(body[k],false);assert.equal(body.guestsCount,8);assert.equal(body.source,'manual');assert.equal(body.status,undefined);return Response.json(fixture(),{status:201});}});client.token=async()=> 'test';
 assert.equal((await client.quote(stay)).total,1100);assert.equal((await client.quote(stay)).total,1100);assert.equal(calls,1);
 await assert.rejects(client.quote({...stay,listingId:'private'}),/Invalid quote listing/);assert.equal(calls,1);
});
