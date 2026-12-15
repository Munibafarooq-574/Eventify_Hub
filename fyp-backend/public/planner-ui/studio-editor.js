(() => {
  'use strict';
  const R=window.plannerStudioRenderer, sessions=new Map();
  const n=(tag,attrs={},...children)=>{
    const el=document.createElement(tag);
    for(const [key,value] of Object.entries(attrs)){
      if(key.startsWith('on'))el.addEventListener(key.slice(2),value);
      else if(key==='class')el.className=value;
      else if(key==='value')el.value=value;
      else if(value!==false&&value!=null)el.setAttribute(key,value===true?'':value);
    }
    for(const child of children.flat(Infinity))if(child!=null&&child!==false)el.append(child instanceof Node?child:document.createTextNode(String(child)));
    return el;
  };
  const btn=(label,fn,attrs={})=>n('button',{type:'button',onclick:fn,...attrs},label);
  const group=(...children)=>n('div',{class:'studio-controls'},children);
  const field=(label,control)=>{control.setAttribute('aria-label',label);return n('label',{class:'studio-field'},n('span',{},label),control);};
  const select=(label,options,value,fn)=>{
    const s=n('select',{},options.map(([v,l])=>n('option',{value:v},l)));s.value=value;s.addEventListener('change',()=>fn(s.value));return field(label,s);
  };
  const input=(label,value,fn,attrs={})=>field(label,n('input',{value,...attrs,onchange:e=>fn(e.target.value)}));
  const upload=(label,fn,run)=>field(label,n('input',{type:'file',accept:'image/*',onchange:e=>{const f=e.target.files[0];if(f)run(async()=>fn(await R.readImage(f)));}}));
  const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
  const bindings=[['custom','Custom text'],['event','Event name'],['date','Event date'],['time','Event time'],['venue','Venue'],['guest','Guest name'],['host','Host'],['heading','Invitation heading'],['message','Message']];
  const tools=['Text','Background','Photos','Elements','Colors','Layers','Resize'];
  function mount(api){
    const {event,card,guests,planId}=api;
    let s=sessions.get(planId);
    if(!s){s={mode:'gallery',category:'All',tool:'Text',past:[],future:[],guest:'',dirty:false};sessions.set(planId,s);}
    // Never reuse designs across events, even when switching while an edit is open.
    const root=n('section',{class:'studio panel','aria-label':'Invitation Card Studio'});
    let frame=0,canvas;
    const current=()=>api.latest().card.studio||{version:1,designs:[]};
    const layer=()=>s.design?.layers.find(l=>l.id===s.selected);
    const guest=()=>api.latest().guests.find(g=>g.id===s.guest);
    const push=previous=>{s.past.push(previous);if(s.past.length>20)s.past.shift();s.future=[];s.dirty=true;};
    function change(fn,refresh=true){push(R.clone(s.design));fn(s.design);if(refresh)draw();else{
      const status=root.querySelector('.studio-edit-status');if(status)status.textContent='Unsaved changes';
      const undo=root.querySelector('[data-studio-undo]');if(undo)undo.disabled=false;
      const redo=root.querySelector('[data-studio-redo]');if(redo)redo.disabled=true;preview();
    }}
    function open(design){s.design=R.clone(design);s.mode='editor';s.past=[];s.future=[];s.selected=null;s.dirty=!current().designs.some(d=>d.id===design.id);draw();}
    function add(l){if(s.design.layers.length>=30){api.run(()=>{throw Error('A design supports up to 30 layers.');});return;}change(d=>{d.layers.push(l);s.selected=l.id;});}
    function setLayer(values,refresh=true){if(layer())change(()=>Object.assign(layer(),values),refresh);}
    function preview(){
      if(!canvas||!s.design)return;
      const target=canvas,version=++frame,temp=document.createElement('canvas'),g=guest();
      R.render(temp,R.clone(s.design),event,g?.name,g?.invite?api.link(g):'',{editing:true,selected:s.selected}).then(()=>{
        if(version!==frame||target!==canvas)return;
        target.width=temp.width;target.height=temp.height;target.getContext('2d').drawImage(temp,0,0);target.setAttribute('aria-label',temp.getAttribute('aria-label'));
      }).catch(error=>{if(version===frame)api.run(()=>{throw error;});});
    }
    function goGallery(){if(s.dirty&&!confirm('Leave this unsaved design?'))return;s.mode='gallery';s.dirty=false;draw();}
    function thumb(design){const c=n('canvas',{class:'studio-thumb','aria-hidden':'true'});R.render(c,design,event,'','',{scale:.35}).catch(()=>{});return c;}
    function gallery(){
      const saved=current();
      const categories=['All','Wedding','Celebrations','Milestones'];
      root.replaceChildren(n('div',{class:'studio-heading'},n('h2',{},'Invitation Card Studio'),btn('Create from scratch',()=>open(R.makeDesign('custom')),{class:'primary'})),
        n('p',{class:'muted'},'Choose a template or create your own invitation.'),
        saved.designs.length?n('h3',{},'Saved designs'):null,
        saved.designs.length?n('div',{class:'studio-gallery'},saved.designs.map(d=>n('div',{class:'studio-tile'},btn(thumb(d),()=>open(d),{'aria-label':'Edit '+d.name,class:'studio-preview-button'}),n('strong',{},d.name),n('small',{},saved.published?.id===d.id?'Published invitation':'Draft'),group(btn('Edit',()=>open(d)),btn('Duplicate',()=>{const copy=R.clone(d);copy.id=R.id();copy.name=(d.name.slice(0,65)+' copy');copy.layers.forEach(l=>l.id=R.id());open(copy);}),saved.published?.id!==d.id?btn('Delete',()=>api.run(async()=>{if(confirm('Delete this draft?')){const fresh=current();await api.save({...fresh,designs:fresh.designs.filter(item=>item.id!==d.id)});}})):null)))):null,
        !saved.published?btn('Edit existing invitation',()=>api.run(async()=>{const source={...card};if(source.photo?.length>350000){const bytes=Uint8Array.from(atob(source.photo.split(',')[1]),c=>c.charCodeAt(0));source.photo=await R.readImage(new File([bytes],'photo.jpg',{type:'image/jpeg'}));}open(R.makeDesign('legacy',source));})):null,
        n('h3',{},'Templates'),group(categories.map(c=>btn(c,()=>{s.category=c;draw();},{'aria-pressed':s.category===c}))),
        n('div',{class:'studio-gallery'},R.templates.filter(t=>s.category==='All'||s.category===t.category).map(t=>{
          const d=R.makeDesign(t.id);return btn(n('div',{},thumb(d),n('strong',{},t.name)),()=>open(d),{class:'studio-template','aria-label':'Use '+t.name});
        })));
    }
    async function persist(publish){
      const design=R.clone(s.design),previous=current();
      design.name=design.name.trim();if(!design.name)throw Error('Enter a design name.');
      const designs=previous.designs.filter(d=>d.id!==design.id);designs.push(design);
      if(designs.length>8)throw Error('Save up to eight designs per event. Delete an unused draft first.');
      const studio={version:1,designs,...(publish?{published:design}:previous.published?{published:previous.published}:{})};
      if(new TextEncoder().encode(JSON.stringify(studio)).length>2500000)throw Error('Saved designs exceed 2.5 MB. Remove photos or unused drafts.');
      const old=s.dirty;s.design=design;s.dirty=false;
      try{await api.save(studio,publish?'Invitation published.':'Draft saved.');}catch(error){s.dirty=old;draw();throw error;}
    }
    async function exportCard(format,share=false){
      const design=R.clone(s.design),g=guest();
      const linked=g&&design.layers.some(l=>l.kind==='qr')?await api.ensure(g.id):g;
      const url=linked?.invite?api.link(linked):'';
      const blob=format==='pdf'?await R.pdfBlob(design,event,g?.name,url):await R.imageBlob(design,event,g?.name,url,format==='jpg'?'image/jpeg':'image/png');
      await api.download(blob,'invitation.'+format,share);
    }
    function toolsPanel(){
      const d=s.design,l=layer(), ink='#780c60';
      if(s.tool==='Text')return n('div',{},group(bindings.map(([key,label])=>btn('+ '+label,()=>add(R.textLayer(key,key==='custom'?'Your text':key==='host'?'Host name':'',.12,.40,.76,.14,38,ink))))));
      if(s.tool==='Background')return n('div',{},n('div',{class:'studio-swatches'},R.backgrounds.map(bg=>btn(n('span',{class:'studio-swatch',style:'background:linear-gradient(145deg,'+bg.color+','+bg.color2+')'},bg.name),()=>change(d=>{d.background={...bg};delete d.background.name;}),{'aria-label':bg.name}))),upload('Upload background',image=>change(d=>{d.background={...d.background,kind:'image',image};}),api.run),
        select('Background type',[['solid','Solid'],['gradient','Gradient'],['pattern','Pattern'],...(d.background.image?[['image','Photo']]:[])],d.background.kind,v=>change(d=>d.background.kind=v)),
        select('Pattern',['none','floral','arch','ornate','confetti','geometry','stars','dots','waves','leaves'].map(v=>[v,v]),d.background.pattern,v=>change(d=>{d.background.pattern=v;d.background.kind='pattern';})));
      if(s.tool==='Photos')return upload('Add photo',image=>add(R.photoLayer(image)),api.run);
      if(s.tool==='Elements')return group(['flower','leaf','heart','star','border','line','ornament','frame'].map(v=>btn('+ '+v,()=>add(R.elementLayer(v,ink)))),btn('+ RSVP QR',()=>add(R.qrLayer())));
      if(s.tool==='Colors')return group(input('Background',d.background.color,v=>change(d=>d.background.color=v),{type:'color'}),input('Secondary color',d.background.color2,v=>change(d=>d.background.color2=v),{type:'color'}),l?.color?input('Selected layer color',l.color,v=>setLayer({color:v}),{type:'color'}):null);
      if(s.tool==='Resize')return select('Card size',[['portrait','Portrait 3:4'],['square','Square 1:1'],['landscape','Landscape 3:2']],d.ratio,v=>change(d=>d.ratio=v));
      return n('div',{class:'studio-layers'},[...d.layers].reverse().map(item=>btn(item.kind==='text'?(item.binding==='custom'?item.text.slice(0,36):item.binding):item.element||item.kind,()=>{s.selected=item.id;draw();},{'aria-pressed':s.selected===item.id})));
    }
    function properties(){
      const l=layer();if(!l)return n('p',{class:'muted'},'Tap a layer on the card or choose it from Layers.');
      const number=(name,key,min,max,step=1,mult=1)=>input(name,Math.round(l[key]*mult*100)/100,v=>{let num=Number(v)/mult;if(!Number.isFinite(num))return;num=clamp(num,min,max);const changes={[key]:num};if(key==='w')changes.x=Math.min(l.x,1-num);if(key==='h')changes.y=Math.min(l.y,1-num);setLayer(changes,false);},{type:'number',min:min*mult,max:max*mult,step});
      const reorder=direction=>change(d=>{const i=d.layers.indexOf(l),j=clamp(i+direction,0,d.layers.length-1);[d.layers[i],d.layers[j]]=[d.layers[j],d.layers[i]];});
      return n('div',{class:'studio-properties'},n('h3',{},'Selected layer'),
        l.kind==='text'?n('div',{},select('Text content',bindings,l.binding,v=>setLayer({binding:v})),
          ['custom','host','message'].includes(l.binding)?field('Text',n('textarea',{maxlength:500,onchange:e=>setLayer({text:e.target.value},false)},l.text)):null,
          select('Font',[['serif','Elegant serif'],['sans','Modern'],['calligraphy','Calligraphy'],['urdu','Urdu Nastaliq']],l.font,v=>setLayer({font:v})),
          group(number('Font size','size',12,144),select('Alignment',[['left','Left'],['center','Center'],['right','Right']],l.align,v=>setLayer({align:v})),btn(l.bold?'Regular':'Bold',()=>setLayer({bold:!l.bold}))),input('Text color',l.color,v=>setLayer({color:v}),{type:'color'})):null,
        n('div',{class:'studio-dimensions'},number('X (%)','x',0,1-l.w,1,100),number('Y (%)','y',0,1-l.h,1,100),number('Width (%)','w',.03,1,1,100),number('Height (%)','h',.03,1,1,100),number('Rotation (°)','rotation',-180,180)),
        group(btn('Backward',()=>reorder(-1)),btn('Forward',()=>reorder(1)),btn('Duplicate layer',()=>add({...R.clone(l),id:R.id(),x:Math.min(1-l.w,l.x+.025),y:Math.min(1-l.h,l.y+.025)})),btn('Remove layer',()=>change(d=>{d.layers=d.layers.filter(item=>item.id!==l.id);s.selected=null;}),{class:'danger'})));
    }
    function pointerEvents(c){
      let drag=null;
      function point(e){const b=c.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];}
      c.addEventListener('pointerdown',e=>{const [x,y]=point(e),[w,h]=R.ratioSize(s.design.ratio);
        const hit=[...s.design.layers].reverse().find(l=>{const a=-l.rotation*Math.PI/180,dx=(x-l.x-l.w/2)*w,dy=(y-l.y-l.h/2)*h;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=l.w*w/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=l.h*h/2;});
        if(!hit)return;e.preventDefault();s.selected=hit.id;drag={x,y,l:hit,original:R.clone(s.design),sx:hit.x,sy:hit.y,moved:false};c.setPointerCapture(e.pointerId);preview();});
      c.addEventListener('pointermove',e=>{if(!drag)return;const [x,y]=point(e);if(Math.abs(x-drag.x)+Math.abs(y-drag.y)>.004)drag.moved=true;if(!drag.moved)return;drag.l.x=clamp(drag.sx+x-drag.x,0,1-drag.l.w);drag.l.y=clamp(drag.sy+y-drag.y,0,1-drag.l.h);preview();});
      const end=()=>{if(!drag)return;if(drag.moved)push(drag.original);drag=null;draw();};
      c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
    }
    function editor(){
      const d=s.design;canvas=n('canvas',{class:'studio-canvas',role:'img','aria-label':'Invitation editing canvas'});pointerEvents(canvas);
      root.replaceChildren(group(btn('Templates',goGallery),n('span',{class:'muted studio-edit-status',role:'status'},s.dirty?'Unsaved changes':current().published?.id===d.id?'Saved · published version available':'Saved')),
        input('Design name',d.name,v=>change(d=>d.name=v,false),{maxlength:80}),
        group(btn('Undo',()=>{if(s.past.length){s.future.push(R.clone(d));s.design=s.past.pop();s.dirty=true;draw();}},{disabled:!s.past.length,'data-studio-undo':''}),btn('Redo',()=>{if(s.future.length){s.past.push(R.clone(d));s.design=s.future.pop();s.dirty=true;draw();}},{disabled:!s.future.length,'data-studio-redo':''})),
        n('div',{class:'studio-workspace'},n('div',{class:'studio-stage'},canvas,select('Preview for',[['','General invitation'],...guests.map(g=>[g.id,g.name])],s.guest,v=>{s.guest=v;draw();})),
          n('div',{class:'studio-edit-controls'},group(tools.map(t=>btn(t,()=>{s.tool=t;draw();},{'aria-pressed':s.tool===t}))),select('Language',[['en','English'],['ur','Urdu'],['both','Bilingual']],d.language,v=>change(d=>d.language=v)),toolsPanel(),properties())),
        d.layers.some(l=>l.kind==='qr')?n('p',{class:'muted'},'RSVP QR appears on guest-specific cards after their link is generated.'):null,
        group(btn('Save draft',()=>api.run(()=>persist(false))),btn('Save & publish',()=>api.run(()=>persist(true)),{class:'primary'})),
        n('h3',{},'Download design'),group(btn('PNG',()=>api.run(()=>exportCard('png'))),btn('JPG',()=>api.run(()=>exportCard('jpg'))),btn('PDF',()=>api.run(()=>exportCard('pdf'))),btn('Share image',()=>api.run(()=>exportCard('png',true)))));
      preview();
    }
    function draw(){if(s.mode==='editor'&&s.design)editor();else gallery();}
    draw();return root;
  }
  window.plannerStudioEditor={mount};
})();
