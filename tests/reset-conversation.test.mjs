import test from 'node:test';
import assert from 'node:assert/strict';
import {Inbox} from '../lib/inbox.mjs';
import {resetConversation} from '../lib/reset-conversation.mjs';
import {restoreContact} from '../lib/contact-memory.mjs';

test('targeted reset clears memory, prevents old contact resurrection and retains deduplication',()=>{
 const inbox=new Inbox(':memory:'),db=inbox.db;
 inbox.add([{id:'old',sender:'1',timestamp:10,text:'cinema',media:[]},{id:'other',sender:'2',timestamp:20,text:'hi',media:[]}]);
 db.exec(`CREATE TABLE human_requests(id TEXT,sender TEXT,created_at INTEGER,state TEXT,callback_name TEXT,callback_phone TEXT);
 CREATE TABLE human_sms_delivery_targets(request_id TEXT,state TEXT);
 INSERT INTO human_requests VALUES('request','1',15,'pending','Ana Guest','+525555550147');
 INSERT INTO human_sms_delivery_targets VALUES('request','pending');`);
 db.prepare('UPDATE conversations SET history=?,context=? WHERE sender=?').run('[{"role":"user","content":"old"}]',JSON.stringify({contact:{name:'Ana Guest'},search:{amenities:['cinema']}}),'1');
 const other=inbox.conversation('2');
 resetConversation(db,'1',100);
 assert.equal(inbox.conversation('1').history,'[]');
 const context=JSON.parse(inbox.conversation('1').context);
 assert.deepEqual(context,{resetAt:100});assert.deepEqual(restoreContact(context,db,'1').contact,{});
 assert.deepEqual(inbox.conversation('2'),other);
 assert.equal(db.prepare('SELECT state FROM human_requests').get().state,'cancelled');
 assert.equal(db.prepare('SELECT state FROM human_sms_delivery_targets').get().state,'cancelled');
 inbox.add([{id:'old',sender:'1',timestamp:10,text:'duplicate',media:[]},{id:'late',sender:'1',timestamp:50,text:'old delayed',media:[]},{id:'new',sender:'1',timestamp:110,text:'hello',media:[]}]);
 assert.equal(db.prepare("SELECT count(*) n FROM events WHERE id='old'").get().n,1);
 assert.equal(db.prepare("SELECT state FROM events WHERE id='late'").get().state,'reset');
 assert.equal(inbox.previousInboundAt({sender:'1',at:110}),0);
 assert.equal(inbox.next(['2']).id,'new');
 db.prepare('INSERT INTO human_requests VALUES(?,?,?,?,?,?)').run('newrequest','1',120,'notified','New Name','+525555550148');
 assert.equal(restoreContact(context,db,'1').contact.name,'New Name');
 inbox.close();
});

test('reset refuses active processing and rolls back without changing memory',()=>{
 const inbox=new Inbox(':memory:');inbox.add([{id:'a',sender:'1',timestamp:1,text:'hi',media:[]}]);
 inbox.update('a',{state:'generating'});const before=inbox.conversation('1');
 assert.throws(()=>resetConversation(inbox.db,'1'),/active/);assert.deepEqual(inbox.conversation('1'),before);inbox.close();
});
