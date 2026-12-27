const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const result=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../utils/plannerShareLink.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});
assert.equal(result.diagnostics.length,0);
const api={};
vm.runInNewContext(result.outputText,{exports:api,URL,URLSearchParams});
const origin='https://example.invalid', id='a'.repeat(24), key='B'.repeat(32);
test('accepts same-origin short and legacy guest-list links',()=>{
  assert.equal(api.isPlannerGuestShareLink(origin+'/p/v#'+id+'.'+key,origin,'viewer'),true);
  assert.equal(api.isPlannerGuestShareLink(origin+'/p/e#'+id+'.'+key,origin,'editor'),true);
  for(const role of ['viewer','editor']) assert.equal(api.isPlannerGuestShareLink(origin+'/public/planner-ui/index.html#list='+id+'&key='+key,origin,role),true);
});
test('rejects malformed, cross-origin, query-key and mismatched-role links',()=>{
  for(const value of [null,origin+'/p/e#'+id+'.'+key,origin+'/p/i#'+key,origin+'/p/v#'+id+'.short',origin+'/p/v?key='+key+'#'+id+'.'+key,'https://evil.invalid/p/v#'+id+'.'+key,origin+'/p/v#'+id+'.'+key+'%0a',origin+'/public/planner-ui/index.html#list='+id+'&key='+key+'&key='+key]){
    assert.equal(api.isPlannerGuestShareLink(value,origin,'viewer'),false);
  }
});

test('invitation bridge accepts only same-origin private RSVP capabilities',()=>{
  for(const address of [origin+'/p/i#'+key,origin+'/public/planner-ui/index.html#invite='+key]){
    assert.equal(api.isPlannerInvitationLink(address,origin),true);
    assert.equal(api.isPlannerInvitationShareText('Birthday · Mama\n'+address,origin),true);
  }
  for(const address of [origin+'/p/v#'+id+'.'+key,origin+'/p/i?secret='+key+'#'+key,
    origin+'/p/i#short','https://evil.invalid/p/i#'+key,origin+'/public/planner-ui/index.html#invite='+key+'&invite='+key]){
    assert.equal(api.isPlannerInvitationLink(address,origin),false);
    assert.equal(api.isPlannerInvitationShareText('Birthday\n'+address,origin),false);
  }
});
test('WhatsApp opens its native scheme and falls back to HTTPS if unavailable',async()=>{
  const text='Birthday · Mama\n'+origin+'/p/i#'+key, calls=[];
  await api.openPlannerWhatsApp(text,async url=>calls.push(url));
  assert.deepEqual(calls,['whatsapp://send?text='+encodeURIComponent(text)]);
  calls.length=0;
  await api.openPlannerWhatsApp(text,async url=>{calls.push(url);if(url.startsWith('whatsapp:'))throw Error('Not installed')});
  assert.deepEqual(calls,['whatsapp://send?text='+encodeURIComponent(text),'https://wa.me/?text='+encodeURIComponent(text)]);
  await assert.rejects(api.openPlannerWhatsApp(text,async()=>{throw Error('No handler')}));
});

test('invitation validation works even when native URL parsing is unavailable',()=>{
  const native={};
  vm.runInNewContext(result.outputText,{exports:native,URL:class {constructor(){throw Error('URL unavailable')}},URLSearchParams:class {constructor(){throw Error('URLSearchParams unavailable')}}});
  assert.equal(native.isPlannerInvitationShareText('Invitation\n'+origin+'/p/i#'+key,origin),true);
  assert.equal(native.isPlannerInvitationLink(origin+'/public/planner-ui/index.html#invite='+key,origin),true);
  for(const addr of [origin+'/p/i#'+key+'\n',origin+'/p/i#'+key+'?other=1',origin+'/p/i#'+key+'%00',
    origin+'.evil.invalid/p/i#'+key,origin+'/p/i?x=1#'+key,'https://example.invalid@evil.invalid/p/i#'+key]){
    assert.equal(native.isPlannerInvitationLink(addr,origin),false);
  }
});
test('selected guest phone is included in both WhatsApp routes',async()=>{
  const text='Birthday · Guest\n'+origin+'/p/i#'+key;
  for(const phone of ['+923005551235','+14155550123']){
    const calls=[];
    await api.openPlannerWhatsApp(text,async url=>{calls.push(url);if(calls.length===1)throw Error('No native app')},phone);
    const digits=phone.slice(1);
    assert.deepEqual(calls,[
      'whatsapp://send?phone='+digits+'&text='+encodeURIComponent(text),
      'https://wa.me/'+digits+'?text='+encodeURIComponent(text)
    ]);
  }
  for(const phone of ['+923005551235&text=wrong','+923005551235\n','03005551235','+447700900123',null]){
    let opened=false;
    await assert.rejects(api.openPlannerWhatsApp(text,async()=>{opened=true},phone),/Invalid guest contact/);
    assert.equal(opened,false);
  }
});

test('Android source-origin messages are accepted only after the trusted Planner page loads',()=>{
  const page=origin+'/public/planner-ui/index.html';
  assert.equal(api.isPlannerMessageSource(page,page,origin,false,false),true);
  for(const source of [origin,origin+'/']){
    assert.equal(api.isPlannerMessageSource(source,page,origin,true,true),true);
    assert.equal(api.isPlannerMessageSource(source,page,origin,true,false),false);
    assert.equal(api.isPlannerMessageSource(source,page,origin,false,true),false);
  }
  for(const source of [undefined,'https://evil.invalid',origin+'.evil.invalid',origin+'/p/i',page+'?x=1']){
    assert.equal(api.isPlannerMessageSource(source,page,origin,true,true),false);
  }
});
