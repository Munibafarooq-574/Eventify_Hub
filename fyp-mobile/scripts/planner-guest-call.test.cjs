const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../utils/plannerGuestCall.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});
assert.equal(compiled.diagnostics.length,0);
const api={};
vm.runInNewContext(compiled.outputText,{exports:api});
test('opens exactly one native tel URL for canonical PK and US numbers',async()=>{
  const calls=[];
  for(const phone of ['+923001234567','+14155550123']) assert.equal(await api.openPlannerGuestDialer(phone,async url=>calls.push(url)),true);
  assert.deepEqual(calls,['tel:+923001234567','tel:+14155550123']);
});
test('rejects invalid and untrusted WebView phone messages without opening anything',async()=>{
  for(const phone of [undefined,null,42,'03001234567','+11235550123','+92300','tel:+14155550123','https://example.com','+14155550123;123','+14155550123#','+14155550123\n','+923001234567,1']) {
    assert.equal(await api.openPlannerGuestDialer(phone,async()=>assert.fail('unexpected URL')),false);
  }
});
test('propagates native failure so screen can show its dialer error',async()=>{
  await assert.rejects(api.openPlannerGuestDialer('+14155550123',async()=>{throw Error('unavailable')}),/unavailable/);
});
