import {readFileSync} from 'node:fs';
export const POLICY_PATH=new URL('../data/approved-property-policies.json',import.meta.url);
const keys=['parkingMaxCars','outdoorSpeakersAllowed','quietHours','partiesAllowed','smokingAllowed'];
export function validatePolicies(data){
 if(data?.version!==1||!Array.isArray(data.entries))throw Error('Policy file must have version 1 and entries');
 const seen=new Set();
 for(const e of data.entries){
  if(!e||!/^([a-f0-9]{24}|global)$/.test(e.listingId||'')||seen.has(e.listingId))throw Error('Invalid or duplicate property policy');seen.add(e.listingId);
  if(typeof e.approved!=='boolean'||!e.facts||typeof e.facts!=='object'||Array.isArray(e.facts)||Object.keys(e.facts).some(k=>!keys.includes(k)))throw Error('Invalid policy fields');
  if(e.approved&&(!e.approvedBy?.trim()||!e.source?.trim()||!Number.isFinite(Date.parse(e.approvedAt))||Date.parse(e.approvedAt)>Date.now()))throw Error('Approved policies require source, reviewer and approval date');
  const f=e.facts;
  if(f.parkingMaxCars!=null&&(!Number.isInteger(f.parkingMaxCars)||f.parkingMaxCars<0||f.parkingMaxCars>100))throw Error('Invalid car limit');
  for(const k of ['outdoorSpeakersAllowed','partiesAllowed','smokingAllowed'])if(f[k]!=null&&typeof f[k]!=='boolean')throw Error('Policy permissions must be booleans');
  if(f.quietHours!=null&&(!f.quietHours||!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.quietHours.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.quietHours.end)||f.quietHours.start===f.quietHours.end))throw Error('Invalid local quiet hours');
 }
 return data;
}
export function loadPolicies(path=POLICY_PATH){
 try{return validatePolicies(JSON.parse(readFileSync(path,'utf8')));}catch{return {version:1,entries:[]};} // Fail closed: never serve an invalid or unapproved rule.
}
export function propertyPolicies(property,data=loadPolicies(),safeFacts={}){
 const facts=Object.fromEntries(keys.map(k=>[k,null])),sources={};
 const description=JSON.parse(property.description_json||'{}');
 const text=[description.houseRules,description.space,description.notes].filter(Boolean).join('\n');
 if(/\bno parties allowed\b/i.test(text)){facts.partiesAllowed=false;sources.partiesAllowed='Guesty public description';}
 for(const key of keys)if(Object.hasOwn(safeFacts,key)){facts[key]=safeFacts[key];sources[key]='Verified house instructions, safely extracted';}
 for(const id of ['global',property.listing_id]){
  const entry=data.entries.find(e=>e.listingId===id&&e.approved);
  if(entry)for(const key of keys)if(Object.hasOwn(entry.facts,key)){
   // An explicit null on a property overrides a global value with unknown.
   facts[key]=entry.facts[key];sources[key]=entry.facts[key]==null?null:'Approved company policy';
  }
 }
 facts.partiesAllowed=false;sources.partiesAllowed='Company communication guide approved December 2026; no party/event exceptions';
 return {facts,sources,companyRules:{eventsAllowed:false,djsAllowed:false,pets:'Fee applies; property acceptance and amount require confirmation'},unknown:keys.filter(k=>facts[k]==null),publicHouseRules:description.houseRules||null,publicNotes:description.notes||null,
  instruction:'Answer only the question using confirmed facts or explicit public rules. Approved company facts override older public text. Missing is unknown, never permission or prohibition. A garage is not a car limit; no parties does not establish an outdoor-speaker rule. Do not invent noise hours or fees. Give a short direct answer without automatically referring routine questions to staff; if the precise rule is missing, state exactly what is unconfirmed and offer to ask the team to confirm it. Never claim a request was sent to staff without delivery confirmation.'};
}
