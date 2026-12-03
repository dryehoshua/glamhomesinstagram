import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {personalAddress,restoreContact,isContactCardCompanion} from '../lib/contact-memory.mjs';
import {callbackFlow} from '../lib/callback-flow.mjs';import {generateReply} from '../lib/respond.mjs';
import {InstagramClient} from '../lib/instagram.mjs';

test('known contact bypasses repeated collection on the second request; partial contact asks only what is missing',()=>{
 const context={contact:{name:'Carlos López',phone:'+525555550147'},serviceRecovery:{stage:'assisting',humanRequests:1,attempts:1}};
 const r=callbackFlow('Quiero hablar con una persona',context,'es');assert.equal(r.escalation,true);assert.deepEqual(r.callback,context.contact);assert.equal(r.state.stage,'ready');
 const name=callbackFlow('Quiero hablar con una persona',{...context,contact:{name:'Carlos López'}},'es');assert.match(name.reply,/Gracias, Carlos/);assert.match(name.reply,/teléfono/);assert.doesNotMatch(name.reply,/su nombre/);
 const phone=callbackFlow('Quiero hablar con una persona',{...context,contact:{phone:context.contact.phone}},'es');assert.match(phone.reply,/nombre/);assert.doesNotMatch(phone.reply,/clave de país/);
});

test('profile handle is a courtesy label, never a fabricated real name',()=>{
 assert.equal(personalAddress({identity:{username:'guest_example'}}),'@guest_example');
 assert.equal(personalAddress({contact:{name:'Carlos López'},identity:{username:'guest_example'}}),'Carlos');
 const r=callbackFlow('Quiero hablar con una persona',{identity:{username:'guest_example'},serviceRecovery:{attempts:1,stage:'assisting'}},'es');assert.equal(r.callback,undefined);assert.match(r.reply,/@guest_example/);assert.match(r.reply,/su nombre/);
});

test('legacy contact hydration stays within the sender and preserves newer remembered values',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE human_requests(sender TEXT,callback_name TEXT,callback_phone TEXT,created_at INTEGER)');db.prepare('INSERT INTO human_requests VALUES(?,?,?,?)').run('123','Ana López','+525555550147',1);db.prepare('INSERT INTO human_requests VALUES(?,?,?,?)').run('456','Other Guest','+525555550150',2);
 assert.equal(restoreContact({},db,'123').contact.name,'Ana López');assert.deepEqual(restoreContact({},db,'789').contact,{});
 const current={contact:{name:'Ana María López',phone:'+525555550151'}};assert.deepEqual(restoreContact(current,db,'123').contact,current.contact);db.close();
});

test('only the immediate automatic template after phone collection is suppressed',async()=>{
 const now=Date.now(),context={language:'es',contact:{phone:'+525555550147'},lastContactPhoneAt:now,serviceRecovery:{stage:'collecting',attempts:2,phone:'+525555550147',name:null}};
 const event={text:'',media:'["template"]',at:now+621};assert.equal(isContactCardCompanion(event,context),true);
 const r=await generateReply({event,context,history:[],core:{definitions:[]},fetchImpl:()=>assert.fail('No duplicate response')});assert.deepEqual(r.output,[]);assert.equal(r.context.contact.phone,context.contact.phone);
 for(const other of [{...event,media:'["image"]'},{...event,text:'Mi nombre es Ana'},{...event,at:now+4000}])assert.equal(isContactCardCompanion(other,context),false);
 assert.equal(isContactCardCompanion(event,{...context,serviceRecovery:{stage:'idle'}}),true);
});

test('collected name/phone survive a later visit and personalize the menu',async()=>{
 const r=await generateReply({event:{text:'Ana López +52 55 5555 0147',at:Date.now()},context:{language:'es',serviceRecovery:{stage:'collecting',attempts:2}},core:{definitions:[]},fetchImpl:()=>assert.fail('Collection is local')});
 assert.deepEqual(r.context.contact,{name:'Ana López',phone:'+525555550147'});
 const hello=await generateReply({event:{text:'Hola',at:Date.now()+3600000},context:{...r.context,serviceRecovery:{stage:'idle'}},history:r.history,core:{definitions:[]},fetchImpl:()=>assert.fail('Menu is local')});
 assert.match(hello.output[0].text,/de vuelta, Ana.*Glam Homes/);assert.deepEqual(hello.context.contact,r.context.contact);
});

test('Instagram profile lookup returns only a validated handle and degrades gracefully',async()=>{
 const c=new InstagramClient({token:'test',accountId:'123',fetchImpl:async(url)=>{assert.match(url,/\/456\?fields=username$/);return Response.json({username:'guest.name',email:'do-not-return@example.com'});}});
 assert.deepEqual(await c.userProfile('456'),{username:'guest.name'});
 c.fetchImpl=async()=>{throw Error('network');};assert.equal(await c.userProfile('456'),null);
});
