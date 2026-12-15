(() => {
  'use strict';
  const R=window.plannerStudioRenderer, sessions=new Map();
  const n=(tag,attrs={},...children)=>{
    const el=document.createElement(tag);
    for(const [key,value] of Object.entries(attrs)){
      if(key.startsWith('on')&&typeof value==='function')el.addEventListener(key.slice(2),value);
      else if(key==='class')el.className=value;
      else if(key==='value')el.value=value;
      else if(value!==false&&value!=null)el.setAttribute(key,value===true?'':value);
    }
    for(const child of children.flat(Infinity))if(child!=null&&child!==false)el.append(child instanceof Node?child:document.createTextNode(String(child)));
    return el;
  };
  const btn=(label,fn,attrs={})=>n('button',{type:'button',onclick:fn,...attrs},label);
  // replaceChildren() coerces raw null to text on WebKit and Chromium.
  const replace=(target,...children)=>target.replaceChildren(...children.flat(Infinity).filter(v=>v!=null&&v!==false));
  const icon=(mark)=>n('span',{class:'studio-icon','aria-hidden':'true'},mark);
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
    if(!s){s={mode:'gallery',view:'templates',category:'All',tool:'Text',past:[],future:[],guest:'',dirty:false};sessions.set(planId,s);}
    // Never reuse designs across events, even when switching while an edit is open.
    const root=n('section',{class:'studio panel','aria-label':'Invitation Card Studio'});
    let frame=0,canvas;
    const current=()=>{const studio=api.latest().card?.studio;return studio?{...studio,designs:Array.isArray(studio.designs)?studio.designs:[]}:{version:1,designs:[]};};
    const layer=()=>s.design?.layers.find(l=>l.id===s.selected);
    const guest=()=>api.latest().guests.find(g=>g.id===s.guest);
    const push=previous=>{s.past.push(previous);if(s.past.length>20)s.past.shift();s.future=[];s.dirty=true;};
    function change(fn,refresh=true){push(R.clone(s.design));fn(s.design);if(refresh)draw();else{
      const status=root.querySelector('.studio-edit-status');if(status)status.textContent='Unsaved changes';
      const undo=root.querySelector('[data-studio-undo]');if(undo)undo.disabled=false;
      const redo=root.querySelector('[data-studio-redo]');if(redo)redo.disabled=true;preview();
    }}
    function open(design){s.design=R.clone(design);s.mode='editor';s.tool=design.aspect&&design.background.kind==='image'?'Background':'Text';s.past=[];s.future=[];s.selected=null;s.dirty=!current().designs.some(d=>d.id===design.id);draw();requestAnimationFrame(()=>root.scrollIntoView({block:'start'}));}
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
    function goGallery(){if(s.dirty&&!confirm('Leave this unsaved design?'))return;s.mode='gallery';s.dirty=false;draw();requestAnimationFrame(()=>root.scrollIntoView({block:'start'}));}
    function thumb(design,previewEvent=event){const c=n('canvas',{class:'studio-thumb','aria-hidden':'true'});R.render(c,design,previewEvent,'','',{scale:.5}).catch(()=>{c.classList.add('studio-thumb-error');});return c;}
    function duplicate(d){const copy=R.clone(d);copy.id=R.id();copy.name=d.name.slice(0,65)+' copy';copy.layers.forEach(l=>l.id=R.id());open(copy);}
    async function editExisting(){
      const saved=current(),d=saved.designs.find(item=>item.id===saved.published?.id)||saved.designs[saved.designs.length-1]||saved.published;
      if(d){open(d);return;}
      const source={...(api.latest().card||{})};
      // Legacy cards can contain a larger JPEG. Recompress without mutating the original.
      if(source.photo&&(!/^data:image\/jpeg;base64,/.test(source.photo)||source.photo.length>350000)){
        const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(source.photo);
        if(!match)throw Error('The existing photo cannot be opened. Upload a replacement image.');
        const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
        source.photo=await R.readImage(new File([bytes],'photo',{type:match[1]}));
      }
      open(R.makeDesign('legacy',source));
    }
    function savedTile(d,saved){
      return n('article',{class:'studio-tile'},btn(thumb(d),()=>open(d),{'aria-label':'Edit '+d.name,class:'studio-preview-button'}),
        n('div',{class:'studio-tile-info'},n('strong',{},d.name),n('small',{class:saved.published?.id===d.id?'studio-published':''},saved.published?.id===d.id?'Published':'Draft')),
        n('div',{class:'studio-tile-actions'},btn('Edit',()=>open(d)),btn('Duplicate',()=>duplicate(d)),
          saved.published?.id!==d.id?btn('Delete',()=>api.run(async()=>{if(confirm('Delete this draft?')){const fresh=current();await api.save({...fresh,designs:fresh.designs.filter(item=>item.id!==d.id)});}}),{class:'danger'}):null));
    }
    // Throw Deck interaction adapted from the supplied MIT component by @dorianbaffier.
    // Keep the invitation renderers and editor intact; only the gallery presentation changes.
    function templateDeck(){
      const templates=R.templates.filter(t=>s.category==='All'||s.category===t.category);
      const count=templates.length;
      if(!count)return n('p',{class:'studio-empty'},'No templates in this category.');
      const deck=n('section',{class:'studio-deck','aria-label':'Template deck. Swipe or use the arrow keys to browse.'});
      const stage=n('div',{class:'studio-deck-stage'});
      const counter=n('span',{class:'studio-deck-counter','aria-live':'polite','aria-atomic':'true'});
      const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let index=Math.max(0,templates.findIndex(t=>t.id===s.deckTemplate)),drag=null,busy=false;
      const mod=i=>(i+count)%count;
      const pose=(depth,extra=0)=>'translate3d(0,'+(depth*9-extra)+'px,0) rotate('+([0,-2,1.5,-1][depth]||0)+'deg) scale('+(1-depth*.035)+')';
      const cards=templates.map(t=>{
        const d=R.makeDesign(t.id),sample={name:t.sample,date:'2027-02-14',time:'18:00',venue:'Grand Garden, Islamabad'};
        const card=btn(n('span',{class:'studio-card-content'},thumb(d,sample),n('span',{class:'studio-tile-info'},n('strong',{},t.name),n('small',{},t.style))),e=>{
          if(!busy&&cards[index]===card&&(e.detail===0||!card._suppressClick))open(d);
        },{class:'studio-template studio-deck-card','aria-label':'Use '+t.name});
        card.addEventListener('pointerdown',e=>{
          if(busy||cards[index]!==card||!e.isPrimary||e.button!==0)return;
          card._suppressClick=false;
          drag={id:e.pointerId,card,x:e.clientX,y:e.clientY,start:performance.now(),dx:0,dy:0,moved:false};
          card.setPointerCapture(e.pointerId);
        });
        card.addEventListener('pointermove',e=>{
          if(drag?.id!==e.pointerId||drag.card!==card)return;
          drag.dx=e.clientX-drag.x;drag.dy=e.clientY-drag.y;
          if(Math.hypot(drag.dx,drag.dy)>5)drag.moved=true;
          if(!drag.moved)return;
          card._suppressClick=true;card.dataset.state='drag';
          const w=card.offsetWidth||1;
          card.style.transform='translate3d('+drag.dx+'px,'+drag.dy*.35+'px,0) rotate('+clamp(drag.dx/w*18,-18,18)+'deg)';
          const rise=Math.min(1,Math.abs(drag.dx)/(w*.35))*6;
          for(let depth=1;depth<Math.min(count,4);depth++)cards[mod(index+depth)].style.transform=pose(depth,rise);
        });
        const finish=(e,cancel=false)=>{
          if(drag?.id!==e.pointerId||drag.card!==card)return;
          const {dx,dy,start,moved}=drag;drag=null;
          if(card.hasPointerCapture(e.pointerId))card.releasePointerCapture(e.pointerId);
          if(moved)card._suppressClick=true;
          const w=card.offsetWidth||1,velocity=Math.abs(dx)/Math.max(1,performance.now()-start);
          if(count>1&&!cancel&&Math.abs(dx)>Math.abs(dy)*.7&&(Math.abs(dx)>w*.35||(Math.abs(dx)>18&&velocity>.5))){
            cycle(dx<0?1:-1,dx,dy*.35,false);
          }else{layout();}
        };
        card.addEventListener('pointerup',finish);
        card.addEventListener('pointercancel',e=>finish(e,true));
        card.addEventListener('lostpointercapture',e=>finish(e,true));
        return card;
      });
      function layout(){
        cards.forEach((card,i)=>{
          const depth=mod(i-index),top=depth===0;
          card.hidden=depth>3;card.inert=!top;card.tabIndex=top?0:-1;
          card.setAttribute('aria-hidden',String(!top));
          card.dataset.state='rest';card.style.zIndex=String(4-depth);card.style.transform=pose(Math.min(depth,3));
        });
        s.deckTemplate=templates[index].id;
        counter.textContent=String(index+1).padStart(2,'0')+' / '+String(count).padStart(2,'0');
        counter.setAttribute('aria-label',templates[index].name+', '+(index+1)+' of '+count);
      }
      async function cycle(step,dx=0,dy=0,focus=false){
        if(busy||count<2)return;
        busy=true;
        const departing=cards[index],next=mod(index+step),w=departing.offsetWidth||220;
        const preserveFocus=focus||document.activeElement===departing;
        if(!reduced()&&typeof departing.animate==='function'){
          departing.dataset.state='fly';
          const direction=step>0?-1:1;
          try{await departing.animate([{transform:'translate3d('+dx+'px,'+dy+'px,0) rotate('+clamp(dx/w*18,-18,18)+'deg)'},{transform:'translate3d('+direction*w*1.25+'px,-30px,0) rotate('+direction*18+'deg)',opacity:0}],{duration:200,easing:'cubic-bezier(.2,.7,.3,1)',fill:'forwards'}).finished;}catch{}
          // Remove the animation fill before placing the thrown card behind the stack.
          departing.getAnimations().forEach(a=>a.cancel());
        }
        if(!deck.isConnected){busy=false;return;}
        index=next;layout();busy=false;
        if(preserveFocus)cards[index].focus({preventScroll:true});
      }
      const prev=btn('‹',()=>cycle(-1),{'aria-label':'Previous card',class:'studio-deck-arrow',disabled:count<2});
      const next=btn('›',()=>cycle(1),{'aria-label':'Next card',class:'studio-deck-arrow',disabled:count<2});
      deck.addEventListener('keydown',e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();cycle(e.key==='ArrowRight'?1:-1,0,0,true);}
      });
      stage.append(...cards);deck.append(stage,n('div',{class:'studio-deck-nav'},prev,counter,next));layout();
      return deck;
    }
    function gallery(){
      const saved=current(),categories=['All','Wedding','Celebrations','Milestones'];
      const active=s.view||'templates';
      const tabs=n('div',{class:'studio-tabs',role:'group','aria-label':'Invitation Studio views'},
        [['templates','Templates'],['saved','My designs'],['send','Send']].map(([id,label])=>btn(label,()=>{s.view=id;draw();},{'aria-pressed':String(active===id)})));
      const file=n('input',{type:'file',accept:'image/jpeg,image/png,image/webp','aria-label':'Upload invitation image',onchange:e=>{const f=e.target.files[0];if(f)api.run(async()=>{const data=await R.readImage(f);open(await R.makeUploadedDesign(data));});}});
      const actions=n('div',{class:'studio-entry-actions'},
        btn(n('span',{},icon('+'),n('strong',{},'Create from scratch')),()=>open(R.makeDesign('custom')),{class:'studio-entry'}),
        n('label',{class:'studio-entry studio-upload-entry'},icon('↑'),n('strong',{},'Upload card'),file),
        btn(n('span',{},icon('✎'),n('strong',{},'Edit existing invitation')),()=>api.run(editExisting),{class:'studio-entry'}));
      const selected=saved.designs.find(d=>d.id===saved.published?.id)||saved.designs[saved.designs.length-1];
      let body;
      if(active==='send')body=api.sharing;
      else if(active==='saved')body=n('div',{class:'studio-view'},n('h3',{},'My designs'),saved.designs.length?n('div',{class:'studio-gallery studio-saved-grid'},saved.designs.map(d=>savedTile(d,saved))):n('div',{class:'studio-empty'},n('p',{},'No saved designs yet.'),btn('Explore templates',()=>{s.view='templates';draw();},{class:'primary'}),btn('Edit existing invitation',()=>api.run(editExisting))),actions);
      else body=n('div',{class:'studio-view'},actions,
        selected?n('div',{class:'studio-recent'},btn(thumb(selected),()=>open(selected),{class:'studio-preview-button','aria-label':'Edit '+selected.name}),n('div',{},n('strong',{},selected.name),n('small',{},saved.published?.id===selected.id?'Published':'Saved draft')),btn('My designs',()=>{s.view='saved';draw();})):null,
        n('div',{class:'studio-section-title'},n('h3',{},'Explore templates'),n('small',{},'12 editable designs')),
        n('div',{class:'studio-filters',role:'group','aria-label':'Template category'},categories.map(c=>btn(c,()=>{s.category=c;s.deckTemplate=null;draw();},{'aria-pressed':String(s.category===c)}))),
        templateDeck());
      replace(root,n('div',{class:'studio-heading'},n('h2',{},'Invitation Studio')),tabs,body);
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
      if(s.tool==='Background')return n('div',{},n('div',{class:'studio-swatches'},R.backgrounds.map(bg=>btn(n('span',{class:'studio-swatch',style:'background:linear-gradient(145deg,'+bg.color+','+bg.color2+')'},bg.name),()=>change(d=>{d.background={...bg};delete d.background.name;}),{'aria-label':bg.name}))),upload(d.aspect&&d.background.kind==='image'?'Replace invitation image':'Upload background',async image=>{if(d.aspect&&d.background.kind==='image'){const replacement=await R.makeUploadedDesign(image);change(d=>{d.background=replacement.background;d.aspect=replacement.aspect;d.ratio=replacement.ratio;});}else change(d=>{d.background={...d.background,kind:'image',image,fit:'cover',zoom:1,offsetX:0,offsetY:0};});},api.run),
        select('Background type',[['solid','Solid'],['gradient','Gradient'],['pattern','Pattern'],...(d.background.image?[['image','Photo']]:[])],d.background.kind,v=>change(d=>d.background.kind=v)),
        select('Pattern',[...['none','floral','arch','ornate','confetti','geometry','stars','dots','waves','leaves'].map(v=>[v,v]),...R.templates.map(t=>[t.pattern,t.name])],d.background.pattern,v=>change(d=>{d.background.pattern=v;d.background.kind='pattern';})),d.background.kind==='image'?n('div',{},select('Image fit',[['contain','Show entire image'],['cover','Crop to fill']],d.background.fit||'cover',v=>change(d=>d.background.fit=v)),
          input('Zoom (%)',Math.round((d.background.zoom||1)*100),v=>change(d=>d.background.zoom=clamp(Number(v)||100,100,300)/100),{type:'number',min:100,max:300,step:10}),
          n('div',{class:'studio-dimensions'},input('Horizontal crop (%)',Math.round((d.background.offsetX||0)*100),v=>change(d=>d.background.offsetX=clamp(Number(v)||0,-100,100)/100),{type:'number',min:-100,max:100,step:10}),input('Vertical crop (%)',Math.round((d.background.offsetY||0)*100),v=>change(d=>d.background.offsetY=clamp(Number(v)||0,-100,100)/100),{type:'number',min:-100,max:100,step:10})),
          btn('Reset crop',()=>change(d=>{d.background.fit='contain';d.background.zoom=1;d.background.offsetX=0;d.background.offsetY=0;}))):null);
      if(s.tool==='Photos')return upload('Add photo',image=>add(R.photoLayer(image)),api.run);
      if(s.tool==='Elements')return group(['flower','leaf','heart','star','border','line','ornament','frame'].map(v=>btn('+ '+v,()=>add(R.elementLayer(v,ink)))),btn('+ RSVP QR',()=>add(R.qrLayer())));
      if(s.tool==='Colors')return group(input('Background',d.background.color,v=>change(d=>d.background.color=v),{type:'color'}),input('Secondary color',d.background.color2,v=>change(d=>d.background.color2=v),{type:'color'}),l?.color?input('Selected layer color',l.color,v=>setLayer({color:v}),{type:'color'}):null);
      if(s.tool==='Resize')return select('Card size',[...(d.aspect?[['original','Original image proportions']]:[]),['portrait','Portrait 3:4'],['square','Square 1:1'],['landscape','Landscape 3:2']],d.aspect?'original':d.ratio,v=>change(d=>{if(v!=='original'){d.ratio=v;delete d.aspect;}}));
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
      c.addEventListener('pointerdown',e=>{const [x,y]=point(e),[w,h]=R.ratioSize(s.design);
        const hit=[...s.design.layers].reverse().find(l=>{const a=-l.rotation*Math.PI/180,dx=(x-l.x-l.w/2)*w,dy=(y-l.y-l.h/2)*h;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=l.w*w/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=l.h*h/2;});
        if(!hit)return;e.preventDefault();s.selected=hit.id;drag={x,y,l:hit,original:R.clone(s.design),sx:hit.x,sy:hit.y,moved:false};c.setPointerCapture(e.pointerId);preview();});
      c.addEventListener('pointermove',e=>{if(!drag)return;const [x,y]=point(e);if(Math.abs(x-drag.x)+Math.abs(y-drag.y)>.004)drag.moved=true;if(!drag.moved)return;drag.l.x=clamp(drag.sx+x-drag.x,0,1-drag.l.w);drag.l.y=clamp(drag.sy+y-drag.y,0,1-drag.l.h);preview();});
      const end=()=>{if(!drag)return;if(drag.moved)push(drag.original);drag=null;draw();};
      c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
    }
    function editor(){
      const d=s.design;canvas=n('canvas',{class:'studio-canvas',role:'img','aria-label':'Invitation editing canvas'});pointerEvents(canvas);
      replace(root,n('div',{class:'studio-editor-heading'},btn('Templates',goGallery),n('span',{class:'muted studio-edit-status',role:'status'},s.dirty?'Unsaved changes':current().published?.id===d.id?'Saved · published version available':'Saved')),
        input('Design name',d.name,v=>change(d=>d.name=v,false),{maxlength:80}),
        group(btn('Undo',()=>{if(s.past.length){s.future.push(R.clone(d));s.design=s.past.pop();s.dirty=true;draw();}},{disabled:!s.past.length,'data-studio-undo':''}),btn('Redo',()=>{if(s.future.length){s.past.push(R.clone(d));s.design=s.future.pop();s.dirty=true;draw();}},{disabled:!s.future.length,'data-studio-redo':''})),
        n('div',{class:'studio-workspace'},n('div',{class:'studio-stage'},canvas,select('Preview for',[['','General invitation'],...guests.map(g=>[g.id,g.name])],s.guest,v=>{s.guest=v;draw();}),
          d.background.kind==='image'&&!d.layers.length?n('p',{class:'studio-upload-note'},'Your image is preserved. Add a guest name or RSVP QR if needed.'):null,
          n('div',{class:'studio-save-actions'},btn('Save draft',()=>api.run(()=>persist(false))),btn('Save & publish',()=>api.run(()=>persist(true)),{class:'primary'}))),
          n('div',{class:'studio-edit-controls'},group(tools.map(t=>btn(t,()=>{s.tool=t;draw();},{'aria-pressed':t===s.tool}))),select('Language',[['en','English'],['ur','Urdu'],['both','Bilingual']],d.language,v=>change(d=>d.language=v)),toolsPanel(),properties())),
        d.layers.some(l=>l.kind==='qr')?n('p',{class:'muted'},'RSVP QR appears on guest-specific cards after their link is generated.'):null,
        n('h3',{},'Download design'),group(btn('PNG',()=>api.run(()=>exportCard('png'))),btn('JPG',()=>api.run(()=>exportCard('jpg'))),btn('PDF',()=>api.run(()=>exportCard('pdf'))),btn('Share image',()=>api.run(()=>exportCard('png',true)))));
      preview();
    }
    function draw(){if(s.mode==='editor'&&s.design)editor();else gallery();}
    draw();return root;
  }
  window.plannerStudioEditor={mount};
})();
