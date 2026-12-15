const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const compiled=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../utils/plannerBack.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});
assert.equal(compiled.diagnostics.length,0);
const api={};
vm.runInNewContext(compiled.outputText,{exports:api});
test('Android hardware back delegates to the loaded Planner, not the native route',()=>{
    const exits=[],calls=[];
    assert.equal(api.handlePlannerHardwareBack(true,script=>vm.runInNewContext(script,{window:{plannerBack:exit=>{calls.push(exit);return true},ReactNativeWebView:{postMessage:s=>exits.push(s)}}})),true);
    assert.deepEqual(calls,[true]);
    assert.deepEqual(exits,[]);
});
test('Android hardware back falls through to the app with no ready WebView',()=>{
    assert.equal(api.handlePlannerHardwareBack(false,()=>assert.fail('unexpected injection')),false);
    assert.equal(api.handlePlannerHardwareBack(true),false);
});
test('older or not-yet-initialised Planner requests a guarded exit instead of trapping back',()=>{
    for(const plannerBack of [undefined,()=>false]){
        const exits=[];
        assert.equal(api.handlePlannerHardwareBack(true,script=>vm.runInNewContext(script,{window:{plannerBack,ReactNativeWebView:{postMessage:s=>exits.push(JSON.parse(s))}}})),true);
        assert.deepEqual(exits,[{type:'planner-exit'}]);
    }
});
