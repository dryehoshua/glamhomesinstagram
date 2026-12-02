import test from 'node:test';
import assert from 'node:assert/strict';
import {sendHandoffSms,smsReady,fetchSmsStatus} from '../lib/handoff-sms.mjs';

const env={TWILIO_ACCOUNT_SID:'AC'+'1'.repeat(32),TWILIO_API_KEY_SID:'SK'+'2'.repeat(32),TWILIO_API_KEY_SECRET:'test-only',TWILIO_MESSAGING_SERVICE_SID:'MG'+'3'.repeat(32)};
const config={mode:'live',sms:{enabled:true,to:'+525555550147'}};
const messageSid='SM'+'4'.repeat(32);

test('SMS requires explicit live mode, enabled channel, staff destination and credentials',async()=>{
  assert.equal(smsReady(config,env),true);
  assert.equal(smsReady(config,{}),false);
  for(const c of [{...config,mode:'demo'},{...config,mode:undefined},{...config,sms:{enabled:false,to:config.sms.to}},{...config,sms:{enabled:true,to:'2025550147'}}]){
    const result=await sendHandoffSms(c,{id:'a'},{env,fetchImpl:()=>assert.fail('Must not send')});
    assert.equal(result.disabled,true);
  }
});

test('SMS sends callback contact to staff without raw conversation; queued is not delivered',async()=>{
  const result=await sendHandoffSms(config,{id:'private-id',callback_name:'Private Name',callback_phone:'+525555555555',text:'private conversation'},
    {env,fetchImpl:async(url,options)=>{
      assert.equal(url,'https://api.twilio.com/2010-04-01/Accounts/'+env.TWILIO_ACCOUNT_SID+'/Messages.json');
      assert.equal(options.redirect,'error');
      const body=new URLSearchParams(options.body);
      assert.equal(body.get('To'),config.sms.to);
      assert.equal(body.get('MessagingServiceSid'),env.TWILIO_MESSAGING_SERVICE_SID);
      assert.equal(body.has('From'),false);
      assert.match(body.get('Body'),/Private Name/);
      assert.match(body.get('Body'),/\+525555555555/);
      assert.doesNotMatch(body.get('Body'),/private conversation|private-id/);
      return Response.json({sid:messageSid,status:'queued',body:'Do not return private body'});
    }});
  assert.deepEqual(result,{accepted:true,delivered:false,messageSid,status:'queued'});
});

test('SMS accepts a configured Twilio number and account auth token',async()=>{
  const accountEnv={TWILIO_ACCOUNT_SID:env.TWILIO_ACCOUNT_SID,TWILIO_AUTH_TOKEN:'test-only',TWILIO_FROM:'+12025550148'};
  const result=await sendHandoffSms(config,{id:'a'},{env:accountEnv,fetchImpl:async(_,options)=>{
    const body=new URLSearchParams(options.body);assert.equal(body.get('From'),accountEnv.TWILIO_FROM);
    return Response.json({sid:messageSid,status:'accepted'});
  }});assert.equal(result.accepted,true);
});

test('SMS separates safe throttling from uncertain sends and explicit rejection',async()=>{
  for(const [status,expected] of [[429,{accepted:false,retryable:true}],[500,{accepted:false,uncertain:true,httpStatus:500}],[400,{accepted:false,uncertain:false,httpStatus:400}]]){
    let calls=0;const result=await sendHandoffSms(config,{id:'a'},{env,fetchImpl:async()=>{calls++;return new Response('',{status});}});
    assert.deepEqual(result,expected);assert.equal(calls,1);
  }
  assert.deepEqual(await sendHandoffSms(config,{id:'a'},{env,fetchImpl:async()=>{throw Error('secret must not leak');}}),{accepted:false,uncertain:true});
  assert.deepEqual(await sendHandoffSms(config,{id:'a'},{env,fetchImpl:async()=>Response.json({status:'queued'})}),{accepted:false,uncertain:true});
});

test('SMS delivery lookup verifies the message and never sends another message',async()=>{
  const result=await fetchSmsStatus(messageSid,{env,fetchImpl:async(_,options)=>{
    assert.equal(options.method,'GET');return Response.json({sid:messageSid,status:'delivered'});
  }});assert.equal(result.delivered,true);
  assert.deepEqual(await fetchSmsStatus('../anything',{env,fetchImpl:()=>assert.fail('Invalid SID')}),{unavailable:true});
  assert.deepEqual(await fetchSmsStatus(messageSid,{env,fetchImpl:async()=>Response.json({sid:'SM'+'9'.repeat(32),status:'delivered'})}),{unavailable:true});
});

test('Twilio geographic rejection preserves the diagnostic code without leaking provider text',async()=>{
 const r=await sendHandoffSms(config,{id:'a'},{env,fetchImpl:async()=>Response.json({code:21408,message:'Private provider response'},{status:400})});
 assert.deepEqual(r,{accepted:false,uncertain:false,httpStatus:400,errorCode:21408});
 const failed=await sendHandoffSms(config,{id:'a'},{env,fetchImpl:async()=>Response.json({sid:messageSid,status:'failed',error_code:21408})});
 assert.equal(failed.accepted,false);assert.equal(failed.messageSid,messageSid);assert.equal(failed.errorCode,21408);
});

test('Mexico-only policy blocks US destinations locally without changing the US sender',async()=>{
 const r=await sendHandoffSms({...config,sms:{enabled:true,to:'+12025550149'}},{id:'blocked'},{env,fetchImpl:()=>assert.fail('US recipient must not reach Twilio')});
 assert.equal(r.disabled,true);
 assert.equal(smsReady({...config,sms:{enabled:true,to:'+525555550149'}},env),true);
});
