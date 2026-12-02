import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {validatePolicies,loadPolicies,propertyPolicies} from '../lib/property-policies.mjs';import {Catalog} from '../lib/catalog.mjs';import {ConciergeTools} from '../lib/concierge-tools.mjs';
const id='aaaaaaaaaaaaaaaaaaaaaaa1',other='aaaaaaaaaaaaaaaaaaaaaaa2';const row={listing_id:id,description_json:JSON.stringify({space:'HOUSE RULES: NO PARTIES ALLOWED',notes:'Request pool heating 48 hours before arrival.'}),amenities_json:'["Garage"]'};
const approved=(listingId,facts)=>({listingId,facts,approved:true,approvedBy:'Test reviewer',approvedAt:'2026-01-01T00:00:00Z',source:'Synthetic approved document'});
test('public no-parties is known while cars music and quiet hours stay unknown',()=>{
 const p=propertyPolicies(row,{version:1,entries:[]});assert.equal(p.facts.partiesAllowed,false);assert.equal(p.facts.parkingMaxCars,null);assert.equal(p.facts.outdoorSpeakersAllowed,null);assert.equal(p.facts.quietHours,null);assert.match(p.publicNotes,/48 hours/);
});
test('approved rules override public text, remain scoped per villa and pending values never activate',()=>{
 const data=validatePolicies({version:1,entries:[approved('global',{partiesAllowed:false,quietHours:{start:'22:00',end:'08:00'}}),approved(id,{parkingMaxCars:4,outdoorSpeakersAllowed:false,quietHours:null}),{listingId:other,approved:false,facts:{parkingMaxCars:9}}]});
 const a=propertyPolicies(row,data);assert.equal(a.facts.parkingMaxCars,4);assert.equal(a.facts.outdoorSpeakersAllowed,false);assert.equal(a.facts.quietHours,null);
 assert.equal(propertyPolicies({...row,listing_id:other},data).facts.parkingMaxCars,null);
 assert.equal(propertyPolicies(row,validatePolicies({version:1,entries:[approved(id,{partiesAllowed:true})]})).facts.partiesAllowed,true);
});
test('policy importer rejects untraceable approvals invalid facts duplicate properties and malformed hours',()=>{
 for(const entry of [{...approved(id,{parkingMaxCars:4}),source:''},approved(id,{parkingMaxCars:2.5}),approved(id,{outdoorSpeakersAllowed:'yes'}),approved(id,{quietHours:{start:'25:00',end:'08:00'}})])assert.throws(()=>validatePolicies({version:1,entries:[entry]}));
 assert.throws(()=>validatePolicies({version:1,entries:[approved(id,{}),approved(id,{})]}));
 const dir=mkdtempSync(join(tmpdir(),'gh-policies-'));try{const file=join(dir,'rules.json');writeFileSync(file,'bad');assert.deepEqual(loadPolicies(file).entries,[]);}finally{rmSync(dir,{recursive:true,force:true});}
});
test('policy tool reads newly approved file without restart and never exposes private access data',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gh-policies-'));const c=new Catalog();try{
  c.importPublicAudit({count:1,verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com',rows:[{title:'Solara',url:'https://theglamhomes.guestybookings.com/en/properties/'+id}]});
  c.syncGuesty([{_id:id,title:'Solara',publicDescription:{houseRules:'No parties allowed',notes:'Pool heating on request',access:'SECRET ACCESS',interactionWithGuests:'PRIVATE'}}]);
  const core=new ConciergeTools({catalog:c,guesty:{},policiesPath:join(dir,'rules.json')});
  const p=await core.execute('property_policies',{listingId:id});assert.equal(p.facts.partiesAllowed,false);assert.ok(!JSON.stringify(p).includes('SECRET'));assert.equal(JSON.parse(c.get(id).description_json).notes,'Pool heating on request');
  writeFileSync(join(dir,'rules.json'),JSON.stringify({version:1,entries:[approved(id,{parkingMaxCars:3})]}));
  assert.equal((await core.execute('property_policies',{listingId:id})).facts.parkingMaxCars,3);await assert.rejects(core.execute('property_policies',{listingId:other}),/público/);
 }finally{c.close();rmSync(dir,{recursive:true,force:true});}
});
