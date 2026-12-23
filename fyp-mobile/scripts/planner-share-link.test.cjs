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
