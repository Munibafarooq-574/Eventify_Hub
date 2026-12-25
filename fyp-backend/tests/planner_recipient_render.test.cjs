// Pure renderer regression: records actual canvas text calls, including PNG/PDF export paths.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
let canvases=[];
function canvas(){
  const draws=[];
  const ctx=new Proxy({
    measureText:t=>({width:String(t).length*12}),
    fillText(text){draws.push({text,font:this.font,color:this.fillStyle,align:this.textAlign});},
  },{get(target,key){return key in target?target[key]:(()=>{});}});
  const c={draws,getContext:()=>ctx,setAttribute(){},toBlob(callback,mime){callback(new Blob(['fixture'],{type:mime}));}};
  canvases.push(c);return c;
}
const window={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/planner-ui/studio-renderer.js'),'utf8'),
  {window,crypto:webcrypto,Intl,document:{createElement:canvas},Blob,TextEncoder});
const R=window.plannerStudioRenderer;
const event={name:'Birthday party',date:'2026-12-30',time:'12:00',venue:'Islamabad'};
function fixture(){
  const design=R.makeDesign('custom');
  const guest=R.textLayer('guest','',.13,.71,.74,.06,25,'#574027','sans');
  const host=R.textLayer('host','Ahmed',.12,.735,.76,.07,36,'#382819','serif');
  const old=R.textLayer('custom','For Ali',.12,.86,.76,.08,38,'#780c60','serif');
  old.bold=true;old.align='center';old.rotation=3;
  design.layers=[guest,host,old];return {design,guest,host,old};
}
test('repair preserves the lower styled name slot and never mutates saved layers',()=>{
  const {design,host,old}=fixture(),before=JSON.stringify(design);
  const fixed=R.normalizeGuestDesign(design);
  assert.equal(fixed.layers.length,2);
  assert.equal(fixed.layers[0],host);
  const name=fixed.layers[1];
  assert.deepEqual(JSON.parse(JSON.stringify(name)),{...JSON.parse(JSON.stringify(old)),binding:'guest',text:''});
  assert.equal(R.layerText(name,fixed,event,'Mama'),'For Mama');
  assert.equal(R.layerText(name,fixed,event,'Noor'),'For Noor');
  assert.equal(JSON.stringify(design),before);
  assert.equal(R.normalizeGuestDesign(fixed),fixed);
});
test('preview, PNG and PDF draw one correct name and preserve host',async()=>{
  const {design}=fixture();
  async function check(render,guest){
    canvases=[];await render();
    const draws=canvases.at(-1).draws;
    assert.equal(draws.filter(x=>x.text.startsWith('For ')).length,1);
    assert.equal(draws.find(x=>x.text.startsWith('For ')).text,'For '+guest);
    assert.equal(draws.find(x=>x.text.startsWith('For ')).color,'#780c60');
    assert.ok(draws.some(x=>x.text==='Hosted by Ahmed'));
  }
  await check(()=>R.render(canvas(),design,event,'Mama'),'Mama');
  await check(()=>R.imageBlob(design,event,'Noor',''),'Noor');
  await check(()=>R.pdfBlob(design,event,'Ali',''),'Ali');
});
test('general preview does not expose the previous guest',async()=>{
  const {design}=fixture(),c=canvas();await R.render(c,design,event,'');
  assert.ok(!c.draws.some(x=>x.text.startsWith('For ')));
});
test('unrelated custom text and standalone manually designed cards are unchanged',()=>{
  const {design,guest,host,old}=fixture();
  for(const text of ['For more information','For More Information','For all our friends','Hosted by Ali','For Ali and family']){
    const candidate={...old,text};const d={...design,layers:[guest,host,candidate]};
    assert.equal(R.normalizeGuestDesign(d),d);
  }
  const standalone={...design,layers:[host,old]};
  assert.equal(R.normalizeGuestDesign(standalone),standalone);
});
test('ambiguous legacy labels are not guessed and multiple bound slots become one',()=>{
  const {design,guest,host,old}=fixture();
  const ambiguous={...design,layers:[guest,host,old,{...old,id:'another',text:'For Noor'}]};
  assert.equal(R.normalizeGuestDesign(ambiguous),ambiguous);
  const recent={...old,binding:'guest',text:'For Ali'};
  const fixed=R.normalizeGuestDesign({...design,layers:[guest,host,recent]});
  assert.equal(fixed.layers.filter(l=>l.binding==='guest').length,1);
  assert.equal(fixed.layers.at(-1).id,recent.id);
});
test('Urdu and bilingual guest binding retain localized recipient text',()=>{
  const {design}=fixture(),fixed=R.normalizeGuestDesign(design),layer=fixed.layers.at(-1);
  assert.equal(R.layerText(layer,{...fixed,language:'ur'},event,'Ali'),'برائے علی');
  assert.equal(R.layerText(layer,{...fixed,language:'both'},event,'Ali'),'For Ali\nبرائے علی');
});
