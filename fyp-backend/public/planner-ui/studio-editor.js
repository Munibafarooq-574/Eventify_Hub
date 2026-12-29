(() => {
  'use strict';
  const R=window.plannerStudioRenderer, sessions=new Map();
  if(document.documentElement.classList.contains('planner-owned')){
    for(const event of ['gesturestart','gesturechange'])document.addEventListener(event,e=>e.preventDefault(),{passive:false});
  }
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
  // Use one monochrome SVG icon set instead of platform-dependent emoji glyphs.
  const outlinePaths={
    edit:['M12 20H4v-4L16 4l4 4-12 12','M14 6l4 4'],
    copy:['M8 8h12v12H8z','M16 8V4H4v12h4'],
    delete:['M3 6h18','M9 6V3h6v3','M5 6l1 15h12l1-15','M10 10v7','M14 10v7'],
    text:['M4 6h16','M12 6v14','M8 20h8','M4 6v3','M20 6v3'],
    photo:['M3 3h18v18H3z','M3 18l6-6 4 4 3-3 5 5','M16 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0'],
    background:['M3 3h18v18H3z','M3 15 15 3','M9 21 21 9'],
    elements:['M12 3l9 9-9 9-9-9z','M12 8v8','M8 12h8'],
    layers:['m12 3 9 5-9 5-9-5z','m3 12 9 5 9-5','m3 16 9 5 9-5'],
    download:['M12 3v12','m7 10 5 5 5-5','M4 16v5h16v-5'],
    share:['M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6','M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6','M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6','m8.6 10.5 6.8-4','m8.6 13.5 6.8 4'],
    back:['m15 18-6-6 6-6'],
    next:['m9 18 6-6-6-6'],
    undo:['M4 11V5','M4 11h6','M4 11c3-5 9-6 13-3 3 2 4 5 3 9'],
    redo:['M20 11V5','M20 11h-6','M20 11c-3-5-9-6-13-3-3 2-4 5-3 9'],
    check:['m4 12 5 5L20 6'],
    close:['m6 6 12 12','M18 6 6 18'],
    plus:['M12 5v14','M5 12h14'],
    minus:['M5 12h14'],
    upload:['M12 16V4','m7 9 5-5 5 5','M4 16v5h16v-5'],
    color:['M12 3c-3 4-7 8-7 12a7 7 0 0 0 14 0c0-4-4-8-7-12Z'],
    resize:['M4 4h6','M4 4v6','M20 20h-6','M20 20v-6','M4 4l6 6','m14 14 6 6'],
    rotate:['M3 11a9 9 0 1 1 3 8','M3 4v7h7'],
    fit:['M3 3h18v18H3z','M7 7h10v10H7z']
  };
  function outlineIcon(kind){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    const attrs={class:'studio-outline-icon',viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round'};
    for(const [key,value] of Object.entries(attrs))svg.setAttribute(key,value);
    for(const d of outlinePaths[kind]){const path=document.createElementNS(ns,'path');path.setAttribute('d',d);svg.append(path);}
    return svg;
  }
  const icon=(kind)=>n('span',{class:'studio-icon','aria-hidden':'true'},outlineIcon(kind));
  const labeledIcon=(kind,label,style)=>n('span',{class:style},outlineIcon(kind),label);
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
    function open(design){const repaired=R.normalizeGuestDesign(design);s.design=R.clone(repaired);s.mode='editor';s.canvasZoom=1;s.canvasScroll={left:0,top:0};s.tool=design.aspect&&design.background.kind==='image'?'Background':'Text';s.past=[];s.future=[];s.selected=null;s.toolsCollapsed=true;s.propertyTab=null;s.textDraft='';s.textStyle='38';s.textBinding='';s.dirty=repaired!==design||!current().designs.some(d=>d.id===design.id);draw();requestAnimationFrame(()=>root.scrollIntoView({block:'start'}));}
    function add(l){if(l.kind==='text'&&l.binding==='guest'){const existing=s.design.layers.find(item=>item.kind==='text'&&item.binding==='guest');if(existing){s.selected=existing.id;s.toolsCollapsed=false;s.tool='Selected';draw();return;}}if(s.design.layers.length>=30){api.run(()=>{throw Error('A design supports up to 30 layers.');});return;}change(d=>{d.layers.push(l);s.selected=l.id;s.toolsCollapsed=false;s.tool='Selected';});}
    function setLayer(values,refresh=true){if(layer())change(d=>{const selected=layer();if(values.binding==='guest')d.layers=d.layers.filter(item=>item===selected||item.kind!=='text'||item.binding!=='guest');Object.assign(selected,values);},refresh);}
    function preview(){
      if(!canvas||!s.design)return;
      const target=canvas,version=++frame,temp=document.createElement('canvas'),g=guest();
      R.render(temp,R.clone(s.design),event,g?.name,g?.invite?api.link(g):'',{editing:true,selected:s.selected}).then(()=>{
        if(version!==frame||target!==canvas)return;
        target.width=temp.width;target.height=temp.height;target.getContext('2d').drawImage(temp,0,0);target.setAttribute('aria-label',temp.getAttribute('aria-label'));
      }).catch(error=>{if(version===frame)api.run(()=>{throw error;});});
    }
    function finishGallery(){s.mode='gallery';s.dirty=false;draw();requestAnimationFrame(()=>root.scrollIntoView({block:'start'}));}
    function goGallery(){
      if(!s.dirty){finishGallery();return;}
      // Use an in-page modal, not the WebView's URL-bearing JavaScript confirm.
      const existing=root.querySelector('.studio-discard-dialog');
      if(existing?.open)return;
      existing?.remove();
      const previous=document.activeElement;
      let discarded=false;
      const keep=btn('Keep editing',()=>dialog.close(),{class:'studio-discard-keep',autofocus:true});
      const discard=btn('Discard changes',()=>{
        discarded=true;
        dialog.close();
        dialog.remove();
        finishGallery();
      },{class:'primary studio-discard-confirm'});
      const warning=document.createElementNS('http://www.w3.org/2000/svg','svg');
      for(const [attr,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))warning.setAttribute(attr,value);
      for(const shape of ['M10.3 3.9 2.1 18.2A2 2 0 0 0 3.8 21h16.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z','M12 9v4','M12 17h.01']){
        const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',shape);warning.append(path);
      }
      const dialog=n('dialog',{class:'studio-discard-dialog','aria-labelledby':'studio-discard-title','aria-describedby':'studio-discard-description'},
        n('div',{class:'studio-discard-mark','aria-hidden':'true'},warning),
        n('h2',{id:'studio-discard-title'},'Unsaved changes'),
        n('p',{id:'studio-discard-description'},'You have unsaved changes. Are you sure you want to leave this design?'),
        n('div',{class:'studio-discard-actions'},keep,discard));
      dialog.addEventListener('close',()=>{
        dialog.remove();
        if(discarded||!root.isConnected||root.querySelector('.studio-discard-dialog[open]'))return;
        const restore=previous instanceof HTMLElement&&root.contains(previous)?previous:root.querySelector('[aria-label="Back to templates"]');
        restore?.focus({preventScroll:true});
      },{once:true});
      root.append(dialog);
      dialog.showModal();
      keep.focus({preventScroll:true});
    }
    root.plannerBack=()=>{if(s.mode==='editor'){const focused=document.activeElement;if(root.contains(focused)&&focused instanceof HTMLElement)focused.blur();goGallery();return true;}if(s.view!=='templates'){s.view='templates';draw();requestAnimationFrame(()=>root.scrollIntoView({block:'start'}));return true;}return false;};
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
        n('div',{class:'studio-tile-info'},n('strong',{},d.name),n('small',{class:saved.published?.id===d.id?'studio-published':''},saved.published?.id===d.id?'Event default':'Saved design')),
        n('div',{class:'studio-tile-actions studio-icon-actions'},
          btn(outlineIcon('edit'),()=>open(d),{'aria-label':'Edit '+d.name,title:'Edit'}),
          btn(outlineIcon('copy'),()=>duplicate(d),{'aria-label':'Duplicate '+d.name,title:'Duplicate'}),
          btn(outlineIcon('delete'),()=>api.run(async()=>{const fresh=current(),published=fresh.published?.id===d.id;
            if(!confirm(published?'Delete published design? Existing guest links will retain their assigned cards. New links will use the basic invitation unless another design is selected.':'Delete this draft?'))return;
            const next={...fresh,designs:fresh.designs.filter(item=>item.id!==d.id)};
            if(published)delete next.published;
            await api.save(next,'Design deleted.');
          }),{class:'danger','aria-label':'Delete '+d.name,title:'Delete'})));

    }
    /*
     * Throw Deck v2.0.0 physics adapted from @dorianbaffier (Kokonut UI).
     * https://kokonutui.com/docs/cards/card-stack — MIT License
     *
     * Permission is hereby granted, free of charge, to any person obtaining a
     * copy of this software and associated documentation files (the "Software"),
     * to deal in the Software without restriction, including without limitation
     * the rights to use, copy, modify, merge, publish, distribute, sublicense,
     * and/or sell copies of the Software, and to permit persons to whom the
     * Software is furnished to do so, subject to the following conditions:
     *
     * The above copyright notice and this permission notice shall be included in
     * all copies or substantial portions of the Software.
     *
     * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
     * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
     * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
     * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
     * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
     * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
     * THE SOFTWARE.
     *
     * Keep the existing invitation artwork, selection, categories and editor.
     */
    function templateDeck(){
      const templates=R.templates.filter(t=>s.category==='All'||s.category===t.category);
      const count=templates.length;
      if(!count)return n('p',{class:'studio-empty'},'No templates in this category.');
      const deck=n('section',{class:'studio-deck','aria-label':'Template deck. Swipe or use the arrow keys to browse.','data-busy':'false'});
      const stage=n('div',{class:'studio-deck-stage'});
      const counter=n('span',{class:'studio-deck-counter','aria-live':'polite','aria-atomic':'true'});
      const motionPreference=window.matchMedia('(prefers-reduced-motion: reduce)');
      const reduced=()=>motionPreference.matches;

      // The four resting slots and three springs use the reference values.
      const tilts=[0,-2,1.5,-1],axes=['x','y','r','scale'];
      const HOME={k:420,c:30},FLIGHT={k:150,c:15},RETURN={k:240,c:26};
      const slot=depth=>{const d=Math.min(depth,3);return {x:0,y:d*9,r:tilts[d],scale:1-d*.035};};
      const zero=()=>({x:0,y:0,r:0,scale:0});
      const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,r:a.r+(b.r-a.r)*t,scale:a.scale+(b.scale-a.scale)*t});
      const body=(depth)=>({p:slot(depth),v:zero(),phase:'rest',out:slot(depth),ux:1,uy:0,z:null,apex:null});
      const first=Math.max(0,templates.findIndex(t=>t.id===s.deckTemplate));
      let order=Array.from({length:count},(_,i)=>(first+i)%count);
      const bodies=Array(count);order.forEach((i,depth)=>{bodies[i]=body(depth);});
      let drag=null,progress=0,raf=0,last=0,serial=0,suppressClick=false;
      const rendered=new Set(),previews=[];
      const cards=templates.map((t,i)=>{
        const d=R.makeDesign(t.id),sample={name:t.sample,date:'2027-02-14',time:'18:00',venue:'Grand Garden, Islamabad'};
        const previewCanvas=n('canvas',{class:'studio-thumb','aria-hidden':'true'});
        previews.push(()=>R.render(previewCanvas,d,sample,'','',{scale:.5}).catch(()=>previewCanvas.classList.add('studio-thumb-error')));
        const card=btn(n('span',{class:'studio-card-content'},previewCanvas,n('span',{class:'studio-tile-info'},n('strong',{},t.name),n('small',{},t.style))),e=>{
          if(e.detail!==0&&suppressClick){suppressClick=false;return;}
          if(order[0]===i)open(d);
        },{class:'studio-template studio-deck-card','aria-label':'Use '+t.name});
        card.addEventListener('pointerdown',e=>{
          if(drag||order[0]!==i||!e.isPrimary||e.button!==0)return;
          suppressClick=false;
          const b=bodies[i],rect=card.getBoundingClientRect();
          drag={id:e.pointerId,i,startX:e.clientX,startY:e.clientY,baseX:b.p.x,baseY:b.p.y,
            width:card.offsetWidth||256,lever:e.clientY-rect.top<rect.height/2?1:-1,moved:false,
            samples:[{t:e.timeStamp,x:e.clientX,y:e.clientY}]};
          card.setPointerCapture(e.pointerId);
        });
        card.addEventListener('pointermove',e=>{
          if(drag?.id!==e.pointerId||drag.i!==i)return;
          const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
          if(!drag.moved){
            if(Math.hypot(dx,dy)<5)return;
            // Preserve native page scrolling: a mostly vertical touch is not a card throw.
            if(e.pointerType!=='mouse'&&Math.abs(dy)>Math.abs(dx)){
              drag=null;suppressClick=true;
              if(card.hasPointerCapture(e.pointerId))card.releasePointerCapture(e.pointerId);
              return;
            }
          }
          const b=bodies[i];drag.moved=true;suppressClick=true;
          drag.samples.push({t:e.timeStamp,x:e.clientX,y:e.clientY});
          if(drag.samples.length>24)drag.samples.shift();
          if(b.phase!=='drag')b.z=1000+(++serial)*2;
          b.phase='drag';b.p.x=drag.baseX+dx;b.p.y=drag.baseY+dy;b.p.scale=1;
          b.p.r=clamp(b.p.x/drag.width,-1,1)*18*drag.lever;
          b.v=zero();
          progress=Math.min(1,Math.hypot(b.p.x,b.p.y)/(drag.width*.35));
          kick();
        });
        const finish=(e,cancel=false)=>{
          if(drag?.id!==e.pointerId||drag.i!==i)return;
          const current=drag;drag=null;progress=0;
          if(card.hasPointerCapture(e.pointerId))card.releasePointerCapture(e.pointerId);
          if(!current.moved){kick();return;}
          suppressClick=true;
          const b=bodies[i];b.phase='rest';
          if(cancel){b.v=zero();kick();return;}
          // Recent samples, not total gesture duration, determine release momentum.
          current.samples.push({t:e.timeStamp,x:e.clientX,y:e.clientY});
          const end=current.samples.at(-1),start=current.samples.find(v=>end.t-v.t<=90);
          const duration=end.t-start.t;
          const vx=duration>=8?(end.x-start.x)/duration:0,vy=duration>=8?(end.y-start.y)/duration:0;
          const distance=Math.hypot(b.p.x,b.p.y),speed=Math.hypot(vx,vy);
          const heading=distance?(vx*b.p.x+vy*b.p.y)/distance:0;
          if(count>1&&((speed>.5&&heading>-.2)||(distance>current.width*.35&&heading>-.3))){
            launch(false,vx,vy,b.p.x,b.p.y);return;
          }
          // Carry a cancelled/interrupted flick's momentum into the home spring.
          b.v={x:vx*1000,y:vy*1000,r:vx*1000/current.width*18*current.lever,scale:0};
          kick();
        };
        card.addEventListener('pointerup',finish);
        card.addEventListener('pointercancel',e=>finish(e,true));
        card.addEventListener('lostpointercapture',e=>finish(e,true));
        return card;
      });
      function ensurePreview(i){if(!rendered.has(i)){rendered.add(i);void previews[i]();}}
      function write(i,depth){
        const card=cards[i],b=bodies[i],p=b.p;
        const visible=depth<=3||b.phase!=='rest'||b.z!==null;
        if(visible)ensurePreview(i);
        if(card.hidden===visible)card.hidden=!visible;
        if(!visible)return;
        const transform='translate3d('+p.x.toFixed(2)+'px,'+p.y.toFixed(2)+'px,0) rotate('+p.r.toFixed(3)+'deg) scale('+p.scale.toFixed(4)+')';
        const z=String(b.z??(count-depth));
        if(card.style.transform!==transform)card.style.transform=transform;
        if(card.style.zIndex!==z)card.style.zIndex=z;
        const state=b.phase==='drag'?'drag':b.phase==='rest'?'rest':'fly';
        if(card.dataset.state!==state)card.dataset.state=state;
      }
      function syncOrder(focus=false){
        // Only render visible, incoming and previous previews, not 24 canvases at once.
        order.slice(0,Math.min(count,5)).forEach(ensurePreview);
        ensurePreview(order.at(-1));
        order.forEach((i,depth)=>{
          const card=cards[i],top=depth===0;
          card.inert=!top;card.tabIndex=top?0:-1;card.setAttribute('aria-hidden',String(!top));
          write(i,depth);
        });
        const top=order[0];s.deckTemplate=templates[top].id;
        counter.textContent=String(top+1).padStart(2,'0')+' / '+String(count).padStart(2,'0');
        counter.setAttribute('aria-label',templates[top].name+', '+(top+1)+' of '+count);
        if(focus)cards[top].focus({preventScroll:true});
      }
      function settled(b,target){
        return Math.abs(b.p.x-target.x)<.1&&Math.abs(b.p.y-target.y)<.1&&Math.abs(b.p.r-target.r)<.02&&Math.abs(b.p.scale-target.scale)<.0005
          &&Math.abs(b.v.x)+Math.abs(b.v.y)<2&&Math.abs(b.v.r)<1&&Math.abs(b.v.scale)<.01;
      }
      function advance(i,depth,dt){
        const b=bodies[i];
        if(b.phase==='drag'){write(i,depth);return true;}
        if(reduced()){
          b.p=slot(depth);b.v=zero();b.phase='rest';b.z=null;b.apex=null;write(i,depth);return false;
        }
        const rest=slot(depth),target=b.phase==='out'?b.out:depth>0&&progress>0?mix(rest,slot(depth-1),progress*.6):rest;
        const spring=b.phase==='out'?FLIGHT:b.phase==='return'?RETURN:HOME;
        // Stable substeps even when a mobile frame is late (240 Hz integrator).
        const steps=Math.max(1,Math.ceil(dt*240)),h=dt/steps;
        for(let step=0;step<steps;step++)for(const axis of axes){
          b.v[axis]+=(-spring.k*(b.p[axis]-target[axis])-spring.c*b.v[axis])*h;
          b.p[axis]+=b.v[axis]*h;
        }
        // At the apex, swap z-order while the card is clear of the stack.
        if(b.phase==='out'&&b.v.x*b.ux+b.v.y*b.uy<=0){
          b.phase='return';b.z=b.apex;write(i,depth);return true;
        }
        if(b.phase!=='out'&&settled(b,target)){
          b.p=target;b.v=zero();b.phase='rest';b.z=null;b.apex=null;write(i,depth);return false;
        }
        write(i,depth);return true;
      }
      function tick(now){
        if(!deck.isConnected){raf=0;return;}
        const dt=Math.min(1/30,Math.max(0,(now-last)/1000));last=now;
        let active=false;order.forEach((i,depth)=>{if(advance(i,depth,dt))active=true;});
        if(deck.dataset.busy!==String(active))deck.dataset.busy=String(active);
        raf=active?requestAnimationFrame(tick):0;
      }
      function kick(){
        if(raf)return;
        if(reduced()){
          order.forEach((i,depth)=>advance(i,depth,0));deck.dataset.busy='false';return;
        }
        deck.dataset.busy='true';last=performance.now();raf=requestAnimationFrame(tick);
      }
      function launch(previous,vx,vy,fx,fy,focus=false){
        if(count<2||drag)return;
        const i=previous?order.at(-1):order[0],b=bodies[i];
        const preserveFocus=focus||document.activeElement===cards[order[0]];
        const speed=Math.hypot(vx,vy),rx=previous?-.97:speed>.05?vx:fx,ry=previous?-.24:speed>.05?vy:fy;
        const norm=Math.hypot(rx,ry)||1,ux=rx/norm,uy=ry/norm;
        const w=stage.offsetWidth||256,h=stage.offsetHeight||384;
        const distance=Math.min(ux===0?Infinity:w/Math.abs(ux),uy===0?Infinity:h/Math.abs(uy))+24+(previous?20:Math.min(speed*50,90));
        const momentum=previous?1100:Math.max(speed,.9)*1000,topZ=1000+(++serial)*2;
        progress=0;b.ux=ux;b.uy=uy;b.phase='out';
        b.out={x:ux*distance,y:uy*distance,r:previous?-16:clamp(b.p.r+ux*26,-40,40),scale:1};
        b.v={x:ux*momentum,y:uy*momentum,r:b.v.r+ux*momentum*.05,scale:0};
        b.z=previous?0:topZ;b.apex=previous?topZ-1:null;
        // The order changes immediately; each body continues its own flight.
        // No busy/queued lock: another swipe or arrow press can advance the next card.
        order=previous?[i,...order.slice(0,-1)]:[...order.slice(1),i];
        syncOrder(preserveFocus);kick();
      }
      function cycle(direction,focus=false){
        if(direction===1)launch(false,1.3,-.35,1,0,focus);
        else launch(true,0,0,-.97,-.24,focus);
      }
      const prev=btn(outlineIcon('back'),()=>cycle(-1),{'aria-label':'Previous card',class:'studio-deck-arrow',disabled:count<2});
      const next=btn(outlineIcon('next'),()=>cycle(1),{'aria-label':'Next card',class:'studio-deck-arrow',disabled:count<2});
      deck.addEventListener('keydown',e=>{
        suppressClick=false;
        if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault();cycle(e.key==='ArrowRight'||e.key==='ArrowDown'?1:-1,true);
        }
      });
      stage.append(...cards);deck.append(stage,n('div',{class:'studio-deck-nav'},prev,counter,next));syncOrder();
      return deck;
    }
    function gallery(){
      const saved=current(),categories=['All','Wedding','Celebrations','Milestones'];
      const active=s.view||'templates';
      const tabs=n('div',{class:'studio-tabs',role:'group','aria-label':'Invitation Studio views'},
        [['templates','Templates'],['saved','My designs'],['send','Send']].map(([id,label])=>btn(label,()=>{s.view=id;draw();},{'aria-pressed':String(active===id)})));
      let body;
      if(active==='send')body=api.sharing;
      else if(active==='saved'){
        const file=n('input',{type:'file',accept:'image/jpeg,image/png,image/webp','aria-label':'Upload invitation image',onchange:e=>{const f=e.target.files[0];if(f)api.run(async()=>{const data=await R.readImage(f);open(await R.makeUploadedDesign(data));});}});
        const actions=n('div',{class:'studio-create-actions'},
          btn(labeledIcon('plus','Create design','studio-footer-label'),()=>open(R.makeDesign('custom')),{class:'primary studio-create-design'}),
          n('label',{class:'studio-upload-entry studio-create-upload'},labeledIcon('upload','Upload card','studio-footer-label'),file));
        // Older event cards predate Studio drafts. Keep that card accessible
        // as a regular tile only until the user saves a Studio design.
        const legacy=!saved.designs.length?R.makeDesign('legacy',api.latest().card||{}):null;
        const legacyTile=legacy?n('article',{class:'studio-tile studio-legacy-tile'},
          btn(thumb(legacy),()=>api.run(editExisting),{'aria-label':'Edit existing invitation',class:'studio-preview-button'}),
          n('div',{class:'studio-tile-info'},n('strong',{},'Existing invitation'),n('small',{},'Event card')),
          n('div',{class:'studio-tile-actions studio-icon-actions'},btn(outlineIcon('edit'),()=>api.run(editExisting),{'aria-label':'Edit event card',title:'Edit'}))):null;
        body=n('div',{class:'studio-view'},actions,
          n('div',{class:'studio-section-title'},n('h3',{},'My designs'),n('small',{},saved.designs.length?saved.designs.length+' saved':'No saved designs')),
          n('div',{class:'studio-gallery studio-saved-grid'},saved.designs.length?saved.designs.map(d=>savedTile(d,saved)):legacyTile));
      }else body=n('div',{class:'studio-view'},
        n('div',{class:'studio-section-title'},n('h3',{},'Explore templates'),n('small',{},R.templates.length+' editable designs')),
        n('div',{class:'studio-filters',role:'group','aria-label':'Template category'},categories.map(c=>btn(c,()=>{s.category=c;s.deckTemplate=null;draw();},{'aria-pressed':String(s.category===c)}))),
        templateDeck());
      replace(root,n('div',{class:'studio-heading'},n('h2',{},'Invitation Studio')),tabs,body);
    }
    async function persist(publish){
      const design=R.clone(R.normalizeGuestDesign(s.design)),previous=current();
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
      if(share&&g){
        const check=await R.guestLayoutCheck(design,event,g.name);
        if(check.overlap||check.clipped)throw Error('Guest name may overlap or be cut off. Adjust its position or size before sharing the image.');
      }
      let linked=g;
      if(g&&design.layers.some(l=>l.kind==='qr')){
        if(s.dirty||!current().designs.some(d=>d.id===design.id))throw Error('Save the design before exporting an RSVP QR.');
        if(g.invite&&!confirm('Use this design on the guest’s existing RSVP link? Their response will stay unchanged.'))return;
        linked=await api.ensure(g.id,design.id);
      }
      const url=linked?.invite?api.link(linked):'';
      const blob=format==='pdf'?await R.pdfBlob(design,event,g?.name,url):await R.imageBlob(design,event,g?.name,url,format==='jpg'?'image/jpeg':'image/png');
      await api.download(blob,'invitation.'+format,share);
    }
    function insertText(binding,text,size=38){
      const l=R.textLayer(binding,text,.12,.4,.76,binding==='guest'?.075:.14,size,'#780c60',s.design.language==='ur'?'urdu':'serif');
      // Start new text in a free horizontal band when one exists, then let
      // the designer drag/resize it. Decorative backgrounds are not obstacles.
      const occupied=s.design.layers.filter(item=>['text','qr'].includes(item.kind));
      const candidates=binding==='guest'?[.76,.68,.84,.6,.52,.44,.36,.28,.2,.12]:[.4,.55,.7,.18,.8,.26,.08];
      const clear=y=>occupied.every(item=>item.x+item.w<=l.x||l.x+l.w<=item.x||item.y+item.h+.015<=y||y+l.h+.015<=item.y);
      l.y=candidates.find(y=>y+l.h<=.94&&clear(y))??(binding==='guest'?.76:.4);
      add(l);
    }
    function textPanel(){
      const draft=n('textarea',{class:'studio-direct-text studio-new-text',maxlength:500,dir:'auto',placeholder:'Type anything here…','aria-label':'New text'},s.textDraft||'');
      const addText=btn(labeledIcon('plus','Add text','studio-footer-label'),()=>{
        const value=draft.value.trim();if(!value)return;
        s.textDraft='';insertText('custom',value,Number(s.textStyle)||38);
      },{class:'primary studio-add-text',disabled:!draft.value.trim()});
      draft.addEventListener('input',()=>{s.textDraft=draft.value;addText.disabled=!draft.value.trim();});
      const hasGuest=s.design.layers.some(l=>l.kind==='text'&&l.binding==='guest');
      if(hasGuest&&s.textBinding==='guest')s.textBinding='';
      const addField=btn('Add field',()=>{
        const key=s.textBinding;if(!key)return;
        s.textBinding='';insertText(key,key==='host'?'Host name':'',key==='guest'?25:38);
      },{disabled:!s.textBinding});
      return n('div',{class:'studio-text-panel'},draft,
        select('Text style',[['38','Regular text'],['64','Heading'],['44','Subheading'],['30','Paragraph']],s.textStyle||'38',v=>s.textStyle=v),
        addText,
        n('details',{class:'studio-linked-fields',open:!!s.textBinding},n('summary',{},'Automatic event details'),
          select('Event field',[['','Select event detail'],...bindings.filter(([key])=>key!=='custom'&&(!hasGuest||key!=='guest'))],s.textBinding||'',v=>{s.textBinding=v;addField.disabled=!v;}),
          addField));
    }
    function toolsPanel(){
      const d=s.design,l=layer(), ink='#780c60';
      if(s.tool==='Text')return textPanel();
      if(s.tool==='Background')return n('div',{},n('div',{class:'studio-swatches'},R.backgrounds.map(bg=>btn(n('span',{class:'studio-swatch',style:'background:linear-gradient(145deg,'+bg.color+','+bg.color2+')'},bg.name),()=>change(d=>{d.background={...bg};delete d.background.name;}),{'aria-label':bg.name}))),upload(d.aspect&&d.background.kind==='image'?'Replace invitation image':'Upload background',async image=>{if(d.aspect&&d.background.kind==='image'){const replacement=await R.makeUploadedDesign(image);change(d=>{d.background=replacement.background;d.aspect=replacement.aspect;d.ratio=replacement.ratio;});}else change(d=>{d.background={...d.background,kind:'image',image,fit:'cover',zoom:1,offsetX:0,offsetY:0};});},api.run),
        select('Background type',[['solid','Solid'],['gradient','Gradient'],['pattern','Pattern'],...(d.background.image?[['image','Photo']]:[])],d.background.kind,v=>change(d=>d.background.kind=v)),
        select('Pattern',[...['none','floral','arch','ornate','confetti','geometry','stars','dots','waves','leaves'].map(v=>[v,v]),...R.templates.map(t=>[t.pattern,t.name])],d.background.pattern,v=>change(d=>{d.background.pattern=v;d.background.kind='pattern';})),d.background.kind==='image'?n('div',{},select('Image fit',[['contain','Show entire image'],['cover','Crop to fill']],d.background.fit||'cover',v=>change(d=>d.background.fit=v)),
          input('Zoom (%)',Math.round((d.background.zoom||1)*100),v=>change(d=>d.background.zoom=clamp(Number(v)||100,100,300)/100),{type:'number',min:100,max:300,step:10}),
          n('div',{class:'studio-dimensions'},input('Horizontal crop (%)',Math.round((d.background.offsetX||0)*100),v=>change(d=>d.background.offsetX=clamp(Number(v)||0,-100,100)/100),{type:'number',min:-100,max:100,step:10}),input('Vertical crop (%)',Math.round((d.background.offsetY||0)*100),v=>change(d=>d.background.offsetY=clamp(Number(v)||0,-100,100)/100),{type:'number',min:-100,max:100,step:10})),
          input('Opacity (%)',Math.round((d.background.opacity??1)*100),v=>change(d=>d.background.opacity=clamp(Number(v)||0,0,100)/100),{type:'number',min:0,max:100}),input('Rotation (°)',d.background.rotation||0,v=>change(d=>d.background.rotation=clamp(Number(v)||0,-180,180)),{type:'number',min:-180,max:180}),btn('Reset crop',()=>change(d=>{d.background.fit='contain';d.background.zoom=1;d.background.offsetX=0;d.background.offsetY=0;d.background.opacity=1;d.background.rotation=0;}))):null);
      if(s.tool==='Photos')return upload('Add photo',image=>add(R.photoLayer(image)),api.run);
      if(s.tool==='Elements')return group(['flower','leaf','heart','star','border','line','ornament','frame'].map(v=>btn('+ '+v,()=>add(R.elementLayer(v,ink)))),btn('+ RSVP QR',()=>add(R.qrLayer())));
      if(s.tool==='Colors')return group(input('Background',d.background.color,v=>change(d=>d.background.color=v),{type:'color'}),input('Secondary color',d.background.color2,v=>change(d=>d.background.color2=v),{type:'color'}),l?.color?input('Selected layer color',l.color,v=>setLayer({color:v}),{type:'color'}):null);
      if(s.tool==='Resize')return select('Card size',[...(d.aspect?[['original','Original image proportions']]:[]),['portrait','Portrait 3:4'],['square','Square 1:1'],['landscape','Landscape 3:2']],d.aspect?'original':d.ratio,v=>change(d=>{if(v!=='original'){d.ratio=v;delete d.aspect;}}));
      return n('div',{class:'studio-layers'},[...d.layers].reverse().map(item=>btn(item.kind==='text'?(item.binding==='custom'?item.text.slice(0,36):item.binding):item.element||item.kind,()=>{s.selected=item.id;s.tool='Selected';s.propertyTab='Layers';draw();},{'aria-pressed':s.selected===item.id})));
    }
    function properties(){
      const l=layer();if(!l)return null;
      const number=(name,key,min,max)=>input(name,l[key],v=>setLayer({[key]:clamp(Number(v)||0,min,max)},false),{type:'number',min,max});
      const reorder=direction=>change(d=>{const i=d.layers.indexOf(l),j=clamp(i+direction,0,d.layers.length-1);[d.layers[i],d.layers[j]]=[d.layers[j],d.layers[i]];});
      const remove=()=>change(d=>{d.layers=d.layers.filter(item=>item.id!==l.id);s.selected=null;s.toolsCollapsed=true;});
      const action=(kind,label,fn)=>btn(labeledIcon(kind,label,'studio-action-label'),fn,{'aria-label':label});
      const tab=(mark,label)=>action(mark,label,()=>{s.propertyTab=s.propertyTab===label?null:label;draw();});
      let detail=null;
      if(s.propertyTab==='Font')detail=group(select('Font',[['serif','Elegant serif'],['sans','Modern'],['calligraphy','Calligraphy'],['urdu','Urdu Nastaliq']],l.font,v=>setLayer({font:v})),select('Alignment',[['left','Left'],['center','Center'],['right','Right']],l.align,v=>setLayer({align:v})),btn(l.bold?'Regular':'Bold',()=>setLayer({bold:!l.bold})));
      if(s.propertyTab==='Color'&&l.color)detail=input('Color',l.color,v=>setLayer({color:v}),{type:'color'});
      if(s.propertyTab==='Size')detail=l.kind==='text'?number('Font size','size',12,144):group(input('Width (%)',Math.round(l.w*100),v=>{const w=clamp(Number(v)/100,.03,1);setLayer({w,x:Math.min(l.x,1-w)});},{type:'number',min:3,max:100}),input('Height (%)',Math.round(l.h*100),v=>{const h=clamp(Number(v)/100,.03,1);setLayer({h,y:Math.min(l.y,1-h)});},{type:'number',min:3,max:100}));
      if(s.propertyTab==='Rotate')detail=number('Rotation','rotation',-180,180);
      if(s.propertyTab==='Fit')detail=group(select('Image fit',[['cover','Fill / crop'],['contain','Fit entire image']],l.fit||'cover',v=>setLayer({fit:v})),input('Opacity (%)',Math.round((l.opacity??1)*100),v=>setLayer({opacity:clamp(Number(v)||0,0,100)/100},false),{type:'range',min:0,max:100}));
      if(s.propertyTab==='Layers')detail=group(btn('Backward',()=>reorder(-1)),btn('Forward',()=>reorder(1)),btn(l.locked?'Unlock':'Lock',()=>setLayer({locked:!l.locked})),btn('Duplicate',()=>add({...R.clone(l),id:R.id()})));
      return n('div',{class:'studio-properties'},n('div',{class:'studio-editor-heading'},n('strong',{},l.kind==='text'?'Edit selected text':'Edit selected '+l.kind),btn(outlineIcon('close'),()=>{s.selected=null;s.toolsCollapsed=true;draw();},{'aria-label':'Close editing'})),
        l.kind==='text'?(l.binding==='guest'?n('div',{},n('p',{class:'muted'},'Guest name updates automatically for each recipient.'),
          select('Preview guest',[['','General invitation'],...api.latest().guests.map(g=>[g.id,g.name])],s.guest,v=>{s.guest=v;draw();}),
          btn('Use custom text instead',()=>setLayer({binding:'custom',text:'Your text'}))):
          n('div',{},n('textarea',{class:'studio-direct-text',maxlength:500,dir:'auto','aria-label':'Edit selected text',oninput:e=>{setLayer({binding:'custom',text:e.target.value},false);}},R.layerText(l,s.design,event,guest()?.name||'')),
            l.binding==='custom'?btn('Use guest name',()=>setLayer({binding:'guest',text:''})):null)):null,
        n('div',{class:'studio-iconbar'},l.kind==='text'?tab('text','Font'):null,l.color?tab('color','Color'):null,l.kind==='image'?tab('fit','Fit'):null,tab('resize','Size'),tab('rotate','Rotate'),tab('layers','Layers'),action('delete','Delete',remove)),detail);
    }
    // Canvas zoom is editor-only view state: never change design coordinates or export size.
    function canvasWorkspace(c){
      const [w,h]=R.ratioSize(s.design),view=n('div',{class:'studio-canvas-viewport','aria-label':'Invitation canvas viewport'});
      view.style.aspectRatio=w+' / '+h;
      const meter=n('output',{class:'studio-zoom-value','aria-live':'polite'});
      let zoom=clamp(s.canvasZoom||1,1,3),drag=null,pinch=null,ignoreUntilRelease=false;
      const pointers=new Map();
      const minus=btn(outlineIcon('minus'),()=>setZoom(zoom-.25),{'aria-label':'Zoom out canvas'});
      const plus=btn(outlineIcon('plus'),()=>setZoom(zoom+.25),{'aria-label':'Zoom in canvas'});
      const reset=btn('Fit',()=>setZoom(1),{'aria-label':'Fit canvas'});
      const remember=()=>{if(view.isConnected)s.canvasScroll={left:view.scrollLeft,top:view.scrollTop};};
      function update(){
        c.style.width=(zoom*100)+'%';
        meter.value=Math.round(zoom*100)+'%';meter.textContent=meter.value;
        minus.disabled=zoom<=1;plus.disabled=zoom>=3;reset.disabled=zoom<=1;
      }
      function setZoom(value,center=null){
        const next=clamp(value,1,3),b=view.getBoundingClientRect();
        const x=center?center.x-b.left:view.clientWidth/2,y=center?center.y-b.top:view.clientHeight/2;
        const left=(view.scrollLeft+x)*next/zoom-x,top=(view.scrollTop+y)*next/zoom-y;
        zoom=next;s.canvasZoom=next;update();
        view.scrollLeft=next===1?0:left;view.scrollTop=next===1?0:top;remember();
      }
      function point(e){const b=c.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];}
      function pair(){
        const [a,b]=pointers.values();return {distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      }
      view.addEventListener('pointerdown',e=>{
        if(e.pointerType==='mouse'&&e.button!==0)return;
        e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});view.setPointerCapture(e.pointerId);
        if(pointers.size===2){
          if(drag?.layer){if(drag.moved)s.design=drag.original;s.selected=drag.previousSelected;preview();}
          drag=null;pinch={...pair(),zoom};ignoreUntilRelease=true;return;
        }
        if(ignoreUntilRelease||pointers.size!==1)return;
        const [x,y]=point(e);
        const selected=layer();let corner=null;if(selected&&!selected.locked){const a=selected.rotation*Math.PI/180;for(const [cx,cy] of [[-1,-1],[1,-1],[-1,1],[1,1]]){const dx=cx*selected.w*w/2,dy=cy*selected.h*h/2;const px=selected.x+selected.w/2+(dx*Math.cos(a)-dy*Math.sin(a))/w,py=selected.y+selected.h/2+(dx*Math.sin(a)+dy*Math.cos(a))/h;if(Math.hypot((x-px)*c.clientWidth,(y-py)*c.clientHeight)<20){corner=[cx,cy];break;}}}
        const hit=corner?selected:[...s.design.layers].reverse().find(l=>{const a=-l.rotation*Math.PI/180,dx=(x-l.x-l.w/2)*w,dy=(y-l.y-l.h/2)*h;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=l.w*w/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=l.h*h/2;});
        if(hit){const previousSelected=s.selected;s.selected=hit.id;drag={id:e.pointerId,x,y,layer:hit,previousSelected,original:R.clone(s.design),sx:hit.x,sy:hit.y,sw:hit.w,sh:hit.h,corner,moved:false};preview();}
        else if(zoom>1)drag={id:e.pointerId,pan:true,x:e.clientX,y:e.clientY,left:view.scrollLeft,top:view.scrollTop};
      });
      view.addEventListener('pointermove',e=>{
        if(!pointers.has(e.pointerId))return;
        pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(pinch&&pointers.size===2){
          const current=pair();setZoom(pinch.zoom*current.distance/pinch.distance,current);
          view.scrollLeft+=pinch.x-current.x;view.scrollTop+=pinch.y-current.y;remember();
          pinch={...current,zoom};return;
        }
        if(ignoreUntilRelease||drag?.id!==e.pointerId)return;
        if(drag.pan){view.scrollLeft=drag.left+drag.x-e.clientX;view.scrollTop=drag.top+drag.y-e.clientY;remember();return;}
        const [x,y]=point(e);
        if(!drag.layer.locked&&Math.abs(x-drag.x)+Math.abs(y-drag.y)>.004)drag.moved=true;
        if(!drag.moved||drag.layer.locked)return;
        const l=drag.layer;if(drag.corner){const [cx,cy]=drag.corner,a=-l.rotation*Math.PI/180,dx=(x-drag.x)*w,dy=(y-drag.y)*h;const dw=(dx*Math.cos(a)-dy*Math.sin(a))/w*cx,dh=(dx*Math.sin(a)+dy*Math.cos(a))/h*cy;l.w=clamp(drag.sw+dw,.03,1);l.h=clamp(drag.sh+dh,.03,1);l.x=clamp(drag.sx+(cx<0?drag.sw-l.w:0),0,1-l.w);l.y=clamp(drag.sy+(cy<0?drag.sh-l.h:0),0,1-l.h);preview();return;}l.x=clamp(drag.sx+x-drag.x,0,1-l.w);l.y=clamp(drag.sy+y-drag.y,0,1-l.h);preview();
      });
      function end(e){
        if(!pointers.has(e.pointerId))return;
        pointers.delete(e.pointerId);
        if(pinch){pinch=null;remember();}
        if(ignoreUntilRelease){if(!pointers.size)ignoreUntilRelease=false;return;}
        if(drag?.id!==e.pointerId)return;
        const finished=drag;drag=null;remember();
        if(finished.layer){if(finished.moved)push(finished.original);s.tool='Selected';s.propertyTab=null;s.toolsCollapsed=false;draw();}
      }
      view.addEventListener('pointerup',end);view.addEventListener('pointercancel',end);view.addEventListener('lostpointercapture',end);
      view.addEventListener('scroll',remember,{passive:true});
      view.append(c);update();
      const saved=s.canvasScroll;
      if(saved)requestAnimationFrame(()=>{if(view.isConnected){view.scrollLeft=saved.left;view.scrollTop=saved.top;}});
      return n('div',{class:'studio-canvas-workspace'},view);
    }
    function editor(){
      const d=s.design;canvas=n('canvas',{class:'studio-canvas',role:'img','aria-label':'Invitation editing canvas'});const workspace=canvasWorkspace(canvas);
      const action=(kind,label,fn)=>btn(labeledIcon(kind,label,'studio-action-label'),fn,{'aria-label':label});
      const tool=(mark,label,key)=>action(mark,label,()=>{s.tool=key;s.toolsCollapsed=false;s.propertyTab=null;draw();});
      replace(root,n('div',{class:'studio-compact-editor'},
        n('div',{class:'studio-compact-header'},btn(outlineIcon('back'),goGallery,{'aria-label':'Back to templates'}),n('strong',{},'Invitation Editor'),n('span',{class:'studio-edit-status','aria-live':'polite'},s.dirty?'Unsaved':'Saved'),btn(outlineIcon('undo'),()=>{if(s.past.length){s.future.push(R.clone(d));s.design=s.past.pop();s.dirty=true;draw();}},{disabled:!s.past.length,'data-studio-undo':'','aria-label':'Undo'}),btn(outlineIcon('redo'),()=>{if(s.future.length){s.past.push(R.clone(d));s.design=s.future.pop();s.dirty=true;draw();}},{disabled:!s.future.length,'data-studio-redo':'','aria-label':'Redo'}),btn(outlineIcon('check'),()=>api.run(()=>persist(false)),{'aria-label':'Save draft'})),
        n('div',{class:'studio-compact-stage'},workspace,n('small',{},'Tap any text or image to edit'),
          d.layers.some(l=>l.kind==='text'&&l.binding==='guest')?n('div',{class:'studio-recipient-preview'},select('Preview for',[['','Guest name placeholder'],...guests.map(g=>[g.id,g.name])],s.guest,v=>{s.guest=v;preview();})):null),
        !s.toolsCollapsed?n('div',{class:'studio-compact-panel'},s.tool==='Selected'?properties():n('div',{},n('div',{class:'studio-editor-heading'},n('strong',{},s.tool),btn(outlineIcon('close'),()=>{s.toolsCollapsed=true;draw();},{'aria-label':'Close tools'})),s.tool==='Download'?group(btn('PNG',()=>api.run(()=>exportCard('png'))),btn('JPG',()=>api.run(()=>exportCard('jpg'))),btn('PDF',()=>api.run(()=>exportCard('pdf'))),btn('Share image',()=>api.run(()=>exportCard('png',true)))):toolsPanel())):null,
        n('div',{class:'studio-iconbar studio-main-tools'},tool('text','Text','Text'),tool('photo','Photo','Photos'),tool('background','Background','Background'),tool('elements','Elements','Elements'),tool('layers','Layers','Layers')),
        n('div',{class:'studio-compact-footer'},btn(labeledIcon('download','Download','studio-footer-label'),()=>{s.tool='Download';s.toolsCollapsed=false;draw();}),btn(labeledIcon('share','Share Link','studio-footer-label'),()=>api.run(async()=>{await persist(true);s.mode='gallery';s.view='send';api.showPublishedSend();}),{class:'primary'})),
        n('details',{class:'studio-extra'},n('summary',{},'Design settings'),input('Design name',d.name,v=>change(d=>d.name=v,false),{maxlength:80}),group(tool('resize','Card size','Resize'),tool('color','Colors','Colors')))));
      preview();
    }
    function draw(){if(s.mode==='editor'&&s.design)editor();else gallery();}
    draw();return root;
  }
  window.plannerStudioEditor={mount};
})();
