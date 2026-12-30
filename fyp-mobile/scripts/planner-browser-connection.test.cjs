const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const fs=require('node:fs');
const Module=require('node:module');
const filename=require('node:path').join(__dirname,'../utils/plannerBrowserConnection.ts');
const m=new Module(filename,module);
m._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,filename);
const {createPlannerBrowserConnection}=m.exports;
const origin='https://eventify-hub.onrender.com', key='a'.repeat(32), ticket='b'.repeat(43);
test('sends JWT only to authenticated API, opens private ticket without PIN or JWT in URL',async()=>{
    const result=await createPlannerBrowserConnection(origin,'jwt',key,async(url,opts)=>{
        assert.equal(url,origin+'/event-planner/invitation/browser-session');
        assert.equal(opts.headers.Authorization,'Bearer jwt');
        assert.deepEqual(JSON.parse(opts.body),{key});
        return {ok:true,json:async()=>({ticket,pin:'012345'})};
    });
    assert.deepEqual(result,{url:origin+'/p/connect#'+ticket,pin:'012345'});
});
test('rejects foreign sites, malformed invitation, malformed replies and unauthorized API',async()=>{
    const fail=async()=>{throw Error('should not fetch')};
    await assert.rejects(createPlannerBrowserConnection('https://other.example','jwt',key,fail),/Select/);
    await assert.rejects(createPlannerBrowserConnection(origin,'jwt','bad',fail),/Select/);
    await assert.rejects(createPlannerBrowserConnection(origin,'jwt',key,async()=>({ok:true,json:async()=>({ticket:'https://attacker.example',pin:'012345'})})),/Invalid/);
    await assert.rejects(createPlannerBrowserConnection(origin,'jwt',key,async()=>({ok:false,status:401})),/Could not/);
});
