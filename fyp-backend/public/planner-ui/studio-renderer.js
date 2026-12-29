(() => {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2,'0')).join('');
  const templates = [
    ['royal-wedding','Royal Wedding','Wedding','#fffaf0','#b39262','#574027','royal','Ayesha & Ahmed','Botanical gold'],
    ['mehndi','Mehndi Celebration','Wedding','#fff0c5','#b27821','#284a30','mehndi','Ayesha’s Mehndi','Marigold festive'],
    ['nikah','Elegant Nikah','Wedding','#fff5f2','#bd8591','#713e54','nikah','Ayesha & Ahmed','Blush garden'],
    ['barat','Royal Barat','Wedding','#681d36','#e2b96f','#fff1cd','barat','Ayesha & Ahmed','Regal arch'],
    ['walima','Royal Walima','Wedding','#133e35','#d9b779','#fff7e5','walima','Ahmed & Ayesha','Emerald foliage'],
    ['engagement','Engagement','Celebrations','#f9f4ef','#b48d76','#704d42','engagement','Sana & Ali','Modern romance'],
    ['birthday','Birthday Party','Celebrations','#fff3e7','#e57f79','#594286','birthday','Sara turns 5!','Playful balloons'],
    ['anniversary','Anniversary','Celebrations','#fef0e8','#ca7b87','#793b54','anniversary','25 Years Together','Rose romance'],
    ['baby-shower','Baby Shower','Celebrations','#f1f7f4','#a9c6bc','#315b61','baby','Welcome little one','Dreamy sky'],
    ['graduation','Graduation','Milestones','#f3eee1','#c2a15d','#203c57','graduation','Class of 2026','Academic editorial'],
    ['corporate','Corporate Event','Milestones','#f3f6f6','#468c91','#122f3c','corporate','Design Summit','Modern geometry'],
    ['celebration','Other Celebrations','Celebrations','#fdf4df','#d6944d','#79452c','celebration','Let’s celebrate!','Festive confetti'],
    ['royal-emerald','Royal Emerald','Wedding','#102f2a','#d9ba78','#f5e4bb','royal-emerald','Zoya & Hamza','Gilded emerald arch'],
    ['minimal-ivory','Minimal Ivory','Wedding','#fbf8f1','#b5a38b','#453a32','minimal-ivory','Maryam & Ali','Quiet editorial'],
    ['floral-luxury','Floral Luxury','Wedding','#fcf1ed','#c68a8e','#653e49','floral-luxury','Hina & Omar','Watercolor garden'],
    ['marigold-mehndi','Marigold Mehndi','Wedding','#fff5d7','#b65a25','#544021','marigold-mehndi','Sana’s Mehndi','Traditional festivities'],
    ['pearl-nikah','Pearl Nikah','Wedding','#f8f7f2','#b8aa8c','#59584a','pearl-nikah','Fatima & Hassan','Pearl and olive'],
    ['art-deco','Art Deco Wedding','Wedding','#25213a','#dbb66d','#f7e7c8','art-deco','Areeba & Bilal','Art deco elegance'],
    ['velvet-anniversary','Velvet Anniversary','Celebrations','#542638','#d1a287','#f7e3d8','velvet-anniversary','A lifetime of love','Velvet romance'],
    ['garden-birthday','Garden Birthday','Celebrations','#f5f7eb','#8ba46c','#42593e','garden-birthday','Hania turns 8!','Garden party'],
    ['starlight-baby','Starlight Baby Shower','Celebrations','#eff3fc','#9facd8','#464b76','starlight-baby','Welcome baby','Moon and stars'],
    ['graduation-gala','Graduation Gala','Milestones','#172a45','#d6b978','#fff1cf','graduation-gala','Class of 2027','Academic prestige'],
    ['corporate-elite','Corporate Elite','Milestones','#181d24','#bb995d','#f3e6d1','corporate-elite','Leadership Forum','Black and brass'],
    ['evening-soiree','Evening Soirée','Celebrations','#f7eee4','#ad785a','#55413a','evening-soiree','An evening together','Warm artful elegance'],
  ].map(([id,name,category,color,color2,ink,art,sample,style])=>({id,name,category,color,color2,ink,pattern:'art-'+art,sample,style}));
  // Original premium artwork, drawn locally on canvas (no network assets).
  const premiumCatalog=[
    ["silk-ivory","Ivory Silk","Wedding","#fbf7ef","#a58957","#463a30","#dfd2bb","Ayesha & Ahmed","Engraved ivory stationery","engraving","center","calligraphy"],
    ["olive-vellum","Olive Vellum","Wedding","#f3f3e8","#747e59","#394b38","#d0d5b9","Maryam & Ali","Olive botanical engraving","engraving","left","serif"],
    ["rose-champagne","Rose Champagne","Wedding","#f9efea","#bd8b82","#693c47","#e2c3b6","Sana & Hamza","Fine rose and champagne","floral","center","calligraphy"],
    ["orchid-noir","Orchid Noir","Wedding","#312338","#d8adab","#fff0e7","#79516f","Zoya & Bilal","Moody orchid bouquet","floral","center","serif"],
    ["midnight-gatsby","Midnight Gatsby","Wedding","#172128","#c9a260","#f9e7c5","#34444a","Hina & Omar","Gilded fan and steps","deco","center","serif"],
    ["champagne-deco","Champagne Deco","Celebrations","#fff6e5","#ac8b56","#4a4035","#e9d8b5","An evening together","Champagne art deco","deco","left","serif"],
    ["mughal-jade","Mughal Jade","Wedding","#183e39","#d5b16c","#fff2d5","#315c52","Fatima & Hassan","Jade jali and pointed arch","mughal","center","calligraphy"],
    ["sapphire-nikah","Sapphire Nikah","Wedding","#182c4e","#d8c298","#f9f0da","#405776","Zainab & Usman","Sapphire architectural arch","mughal","center","serif"],
    ["saffron-paisley","Saffron Paisley","Wedding","#fff1d3","#a8582d","#594328","#dcb56c","Sana’s Mehndi","Hand-printed paisley","paisley","center","serif"],
    ["indigo-blockprint","Indigo Blockprint","Wedding","#e9eef0","#315c80","#233c52","#a7bac8","Ayesha’s Dholki","Indigo textile border","paisley","left","serif"],
    ["modern-monogram","Modern Monogram","Wedding","#f8f7f4","#81766b","#342f2f","#e5e0d9","Areeba & Bilal","Minimal editorial rulework","editorial","left","serif"],
    ["linen-celebration","Linen Celebration","Celebrations","#f4eee5","#8f8275","#473c35","#ded4c6","A special celebration","Warm contemporary editorial","editorial","left","sans"],
    ["satin-rose","Satin Rose","Celebrations","#fff4f2","#b77b88","#683f51","#e6c1c9","Happy Anniversary","Layered satin ribbon","ribbon","center","calligraphy"],
    ["emerald-satin","Emerald Satin","Celebrations","#183a33","#b9c8a7","#f4f7ec","#496b5e","An anniversary dinner","Emerald folded satin","ribbon","center","serif"],
    ["lunar-pearl","Lunar Pearl","Celebrations","#f5f0e8","#bba577","#55506b","#d9cee3","Welcome baby","Pearl moon and orbit","celestial","center","serif"],
    ["midnight-orbit","Midnight Orbit","Celebrations","#222a46","#d6b879","#f4ebd7","#4f587c","Birthday under the stars","Midnight constellation","celestial","center","sans"],
    ["terracotta-birthday","Terracotta Birthday","Celebrations","#f9efe4","#ae694e","#513a36","#dcb6a4","A birthday gathering","Architectural color blocks","abstract","aside","serif"],
    ["coastal-brunch","Coastal Brunch","Celebrations","#e8f0ef","#527e82","#314d54","#b2c9c6","Sunday brunch","Coastal modern forms","abstract","aside","sans"],
    ["laurel-honours","Laurel Honours","Milestones","#f7f3e6","#947344","#3a4740","#d6c9a7","Class of 2027","Engraved laurel crest","laurel","center","serif"],
    ["navy-commencement","Navy Commencement","Milestones","#172c45","#c8b27f","#fff0d3","#405975","Graduation ceremony","Formal commencement crest","laurel","center","serif"],
    ["graphite-forum","Graphite Forum","Milestones","#21272b","#c3a36b","#f7efdc","#465158","Leadership Forum","Graphic grid and foil lines","grid","left","sans"],
    ["white-studio","White Studio","Milestones","#f7f7f4","#546d68","#273e3b","#c6d9d3","Design Summit","Swiss-inspired typography","grid","left","sans"],
    ["bistro-evening","Bistro Evening","Celebrations","#f8e9db","#967053","#4e3832","#dec0a7","An evening of celebration","Editorial dinner stationery","dinner","center","serif"],
    ["burgundy-reserve","Burgundy Reserve","Celebrations","#4c2231","#d6b19a","#f9e9d6","#835165","Anniversary dinner","Fine dining ornamental border","dinner","center","calligraphy"]
  ].map(([id,name,category,color,color2,ink,soft,sample,style,family,layout,font])=>({id,name,category,color,color2,ink,soft,sample,style,family,layout,font,pattern:'art-'+id}));
  const premiumById=new Map(premiumCatalog.map(t=>[t.id,t]));
  templates.push(...premiumCatalog);
  const backgrounds = [
    ['Ivory','#fff9ee','#e5d2ad','solid','none'],['Rose','#fff0f3','#f0c4d2','gradient','none'],
    ['Emerald','#103f36','#2e7560','gradient','none'],['Midnight','#112136','#3a577d','gradient','none'],
    ['Gold arch','#fff0c8','#dca54a','pattern','arch'],['Blush flowers','#fff8f5','#d9a7b6','pattern','floral'],
    ['Ivory ornament','#fff9ed','#c4a270','pattern','ornate'],['Sage leaves','#eaf1df','#9bb696','pattern','leaves'],
    ['Lilac party','#f4e8ff','#bba4df','pattern','confetti'],['Ocean waves','#e4f6fa','#76b8ca','pattern','waves'],
    ['Night sky','#172b4d','#deb86c','pattern','stars'],['Modern geometry','#152c40','#608ba3','pattern','geometry'],
    ['Cream dots','#fff5dc','#d6bd8a','pattern','dots'],['Berry','#521c3d','#aa5577','gradient','none'],
    ['Soft peach','#fff0e4','#eab99c','gradient','none'],['Classic white','#ffffff','#eae4df','solid','none'],
  ].map(([name,color,color2,kind,pattern])=>({name,color,color2,kind,pattern,image:''}));
  const ratioSize = value => {
    const ratio=typeof value==='string'?value:value.ratio;
    if(typeof value==='object'&&Number.isFinite(value.aspect)&&value.aspect>=.25&&value.aspect<=4){
      return value.aspect>=1?[960,Math.round(960/value.aspect)]:[Math.round(960*value.aspect),960];
    }
    return ratio==='square'?[720,720]:ratio==='landscape'?[900,600]:[720,960];
  };
  const baseLayer = (kind,x=.12,y=.25,w=.76,h=.12) => ({id:id(),kind,x,y,w,h,rotation:0});
  const textLayer = (binding,text,x,y,w,h,size,color,font='serif') => ({...baseLayer('text',x,y,w,h),binding,text,size,color,font,align:'center',bold:false});
  const elementLayer = (element,color,x=.35,y=.1,w=.3,h=.11) => ({...baseLayer('element',x,y,w,h),element,color});
  const photoLayer = image => ({...baseLayer('image',.26,.28,.48,.30),image});
  const qrLayer = () => baseLayer('qr',.39,.81,.22,.15);
  function makeDesign(key, card={}) {
    const t=templates.find(item=>item.id===key);
    const color=t?.color||'#fff9ef', ink=t?.ink||card.color||'#780c60';
    const design={id:id(),name:t?.name||(key==='legacy'?'Existing invitation':'Untitled design'),template:t?.id||(key==='legacy'?'legacy':'custom'),ratio:'portrait',
      language:card.language==='ur'?'ur':'en',background:{kind:t?'pattern':'solid',color,color2:t?.color2||color,pattern:t?.pattern||'none',image:''},layers:[]};
    if (key==='custom') return design;
    const isLegacy=key==='legacy';
    const premium=premiumById.get(key);
    if(premium){
      const side=premium.layout==='aside',left=premium.layout==='left'||side;
      const x=side?.24:.14,width=side?.65:.72,align=left?'left':'center';
      const item=(binding,y,h,size,font='sans')=>({...textLayer(binding,'',x,y,width,h,size,ink,font),align});
      const title=item('event',.315,.19,premium.font==='sans'?74:82,premium.font);
      title.bold=premium.font==='sans';
      design.layers=[item('heading',.23,.06,30),title,item('date',.535,.065,35,'serif'),item('time',.605,.055,26),item('venue',.67,.065,28),item('guest',.75,.06,27)];
      // Host and message, when present, have dedicated space in new layouts.
      if(card.host)design.layers.push({...item('host',.815,.045,23,'serif'),text:card.host});
      if(card.message)design.layers.push({...item('message',.865,.055,23,'serif'),text:card.message});
      if(card.photo)design.layers.push({...photoLayer(card.photo),x:.43,y:.105,w:.14,h:.105});
      return design;
    }
    if(isLegacy){
      design.background.color='#fff9ef';
      design.layers=[
        elementLayer('border',ink,.035,.027,.93,.946),
        textLayer('heading','',.12,.15,.76,.075,32,ink,card.font==='sans-serif'?'sans':'calligraphy'),
        textLayer('event','',.08,.255,.84,.20,68,ink,'calligraphy'),
        elementLayer('ornament',ink,.37,.47,.26,.045),
        textLayer('date','',.12,.53,.76,.075,34,ink),
        textLayer('time','',.12,.61,.76,.06,26,ink,'sans'),
        textLayer('venue','',.12,.67,.76,.075,30,ink),
        textLayer('guest','',.12,.75,.76,.055,24,ink,'sans'),
      ];
    }else{
      const layouts={
        'royal-wedding':[.27,.34,.52,.59,.65,.71,'calligraphy',82],
        mehndi:[.24,.32,.51,.59,.65,.71,'serif',76],
        nikah:[.23,.31,.50,.58,.64,.70,'calligraphy',84],
        barat:[.25,.33,.52,.59,.65,.71,'serif',76],
        walima:[.23,.30,.50,.57,.63,.70,'calligraphy',82],
        engagement:[.24,.32,.52,.60,.66,.72,'calligraphy',80],
        birthday:[.25,.32,.53,.61,.67,.73,'sans',76],
        anniversary:[.22,.30,.49,.57,.63,.69,'calligraphy',79],
        'baby-shower':[.27,.34,.53,.61,.67,.73,'serif',70],
        graduation:[.28,.35,.54,.61,.67,.73,'serif',78],
        corporate:[.25,.33,.53,.60,.66,.72,'sans',76],
        celebration:[.24,.32,.51,.59,.65,.71,'sans',75],
        'royal-emerald':[.26,.34,.53,.60,.66,.73,'calligraphy',82],
        'minimal-ivory':[.23,.31,.53,.61,.67,.73,'serif',80],
        'floral-luxury':[.27,.34,.54,.61,.67,.73,'calligraphy',80],
        'marigold-mehndi':[.25,.33,.53,.60,.66,.73,'serif',76],
        'pearl-nikah':[.24,.32,.51,.59,.65,.71,'calligraphy',82],
        'art-deco':[.26,.34,.54,.61,.67,.73,'serif',76],
        'velvet-anniversary':[.24,.32,.52,.60,.66,.73,'calligraphy',76],
        'garden-birthday':[.26,.34,.54,.61,.67,.73,'sans',73],
        'starlight-baby':[.26,.34,.54,.61,.67,.73,'serif',76],
        'graduation-gala':[.25,.33,.53,.60,.66,.73,'serif',79],
        'corporate-elite':[.24,.32,.53,.60,.66,.73,'sans',77],
        'evening-soiree':[.25,.33,.53,.60,.66,.73,'serif',76],
      };
      const [heading,name,date,time,venue,guest,font,size]=layouts[key]||layouts['royal-wedding'];
      const nameLayer=textLayer('event','',.14,name,.72,.18,size,ink,font);
      nameLayer.bold=font==='sans';
      if(key==='corporate')nameLayer.align='left';
      design.layers=[
        textLayer('heading','',.17,heading,.66,.07,34,ink,'sans'),
        nameLayer,
        textLayer('date','',.14,date,.72,.07,37,ink,'serif'),
        textLayer('time','',.14,time,.72,.06,27,ink,'sans'),
        textLayer('venue','',.14,venue,.72,.06,30,ink,'sans'),
        textLayer('guest','',.13,guest,.74,.06,25,ink,'sans'),
      ];
    }
    if (card.host) design.layers.push(textLayer('host',card.host,.1,.075,.8,.06,22,ink));
    if (card.message) design.layers.push(textLayer('message',card.message,.12,.865,.76,.08,22,ink));
    if (card.photo) {
      design.layers.push({...photoLayer(card.photo),x:.38,y:.035,w:.24,h:.10});
    }
    return design;
  }
  const formattedDate = event => {
    const date = new Date((event.date||'')+'T00:00:00Z');
    return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'UTC'}).format(date) : event.date||'';
  };
  const formattedTime = event => {
    const m=/^(\d{1,2}):(\d{2})$/.exec(event.time||'');
    return m ? (Number(m[1])%12||12)+':'+m[2]+' '+(Number(m[1])>=12?'PM':'AM') : event.time||'';
  };
  // Earlier editor versions let a manually styled "For Ali" layer coexist
  // with the default dynamic guest slot. Recover only a clear legacy duplicate:
  // one standalone, name-like label added below the dynamic slot. Never infer
  // guest names from arbitrary messages, uploaded photos or unrelated headings.
  function normalizeGuestDesign(design) {
    const bound=design.layers.filter(l=>l.kind==='text'&&l.binding==='guest');
    if(!bound.length)return design;
    const last=bound[bound.length-1];
    let primary=last;
    if(bound.length===1){
      const idx=design.layers.indexOf(last);
      const candidates=design.layers.filter((l,i)=>{
        if(i<=idx||l.kind!=='text'||l.binding!=='custom'||l.y<.55||l.y<last.y+.03||typeof l.text!=='string')return false;
        const value=l.text.trim();
        // Avoid common instructions and headings, even if title-cased.
        if(/^For (?:More|Details|Information|RSVP|Everyone|Guests|All|Your|Our|The)\b/i.test(value))return false;
        return /^[Ff]or \p{Lu}[\p{L}\p{M}'’.-]*(?: +\p{Lu}[\p{L}\p{M}'’.-]*){0,3}$/u.test(value);
      });
      if(candidates.length===1)primary=candidates[0];
    }
    if(bound.length===1&&primary===last)return design;
    return {...design,layers:design.layers.flatMap(l=>{
      if(l===primary)return [{...l,binding:'guest',text:''}];
      if(l.kind==='text'&&l.binding==='guest')return [];
      return [l];
    })};
  }
  function layerText(layer,design,event,guest) {
    const ur=design.language==='ur', both=design.language==='both';
    const pair=(en,urdu)=>ur?urdu:both?en+'\n'+urdu:en;
    const digits=v=>String(v).replace(/\d/g,n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)]);
    const local=v=>String(v||'').replace(/\bMy event\b/gi,'میری تقریب').replace(/\bBlock\s+C\b/gi,'بلاک سی').replace(/\bMuniba\b/gi,'منیبہ').replace(/\bAli\b/gi,'علی');
    const date=new Date((event.date||'')+'T00:00:00Z');
    const ud=Number.isFinite(date.valueOf())?digits(new Intl.DateTimeFormat('ur-PK',{dateStyle:'long',timeZone:'UTC'}).format(date)):local(event.date);
    const ut=digits(formattedTime(event).replace('AM','صبح').replace('PM','بعد دوپہر'));
    if(layer.text && !['host','custom','message','guest'].includes(layer.binding))return layer.text;
    switch(layer.binding) {
      case 'event':return pair(event.name||'',local(event.name));
      case 'date':return pair(formattedDate(event),ud);
      case 'time':return pair(formattedTime(event),ut);
      case 'venue':return pair(event.venue||'',local(event.venue));
      case 'guest':return guest?pair('For '+guest,'برائے '+local(guest)):'';
      case 'host':return layer.text?pair('Hosted by '+layer.text,'میزبان: '+local(layer.text)):'';
      case 'heading':return pair('You’re invited','آپ مدعو ہیں');
      default:return layer.text||'';
    }
  }
  const fonts={serif:'Georgia, "Studio Urdu", serif',sans:'Arial, "Studio Urdu", sans-serif',calligraphy:'"Studio Calligraphy", "Studio Urdu", Georgia, serif',urdu:'"Studio Urdu", Georgia, serif'};
  let fontsPromise;
  function readyFonts(){
    if(!fontsPromise)fontsPromise=document.fonts ? Promise.allSettled([document.fonts.load('32px "Studio Urdu"','آپ مدعو ہیں'),document.fonts.load('32px "Studio Calligraphy"','Invitation')]) : Promise.resolve();
    return fontsPromise;
  }
  const images=new Map();
  async function image(src) {
    if(!src)return null;
    if(!images.has(src)) {
      const promise=(async()=>{const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('This image could not be opened. Choose JPG, PNG or WebP.'));img.src=src;});return img;})();
      if(images.size>=24)images.delete(images.keys().next().value);
      images.set(src,promise);
    }
    return images.get(src);
  }
  function cover(ctx,img,x,y,w,h){
    const scale=Math.max(w/img.width,h/img.height), sw=w/scale,sh=h/scale;
    ctx.drawImage(img,(img.width-sw)/2,(img.height-sh)/2,sw,sh,x,y,w,h);
  }
  function backgroundImage(ctx,img,w,h,bg){
    const base=(bg.fit==='contain'?Math.min:Math.max)(w/img.width,h/img.height);
    const zoom=Number.isFinite(bg.zoom)?bg.zoom:1,iw=img.width*base*zoom,ih=img.height*base*zoom;
    const dx=(w-iw)/2+Math.max(0,iw-w)/2*(bg.offsetX||0);
    const dy=(h-ih)/2+Math.max(0,ih-h)/2*(bg.offsetY||0);
    ctx.save();ctx.globalAlpha=bg.opacity??1;ctx.translate(w/2,h/2);ctx.rotate((bg.rotation||0)*Math.PI/180);ctx.drawImage(img,dx-w/2,dy-h/2,iw,ih);ctx.restore();
  }
  async function makeUploadedDesign(data){
    const img=await image(data),d=makeDesign('custom');
    d.name='Uploaded invitation';d.aspect=Math.max(.25,Math.min(4,img.width/img.height));
    d.ratio=d.aspect>=1.15?'landscape':d.aspect>=.9?'square':'portrait';
    d.background={kind:'image',color:'#ffffff',color2:'#ffffff',pattern:'none',image:data,fit:'contain'};
    return d;
  }
  function flower(ctx,x,y,r,color,filled=false) {
    ctx.save();ctx.translate(x,y);ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=Math.max(1,r*.05);
    for(let i=0;i<6;i++){ctx.save();ctx.rotate(i*Math.PI/3);ctx.beginPath();ctx.ellipse(0,-r*.56,r*.30,r*.52,0,0,Math.PI*2);filled?ctx.fill():ctx.stroke();ctx.restore();}
    ctx.beginPath();ctx.arc(0,0,r*.18,0,Math.PI*2);ctx.fill();ctx.restore();
  }
  function leaf(ctx,x,y,r,color,angle){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.strokeStyle=color;ctx.lineWidth=Math.max(1,r*.04);ctx.beginPath();
    ctx.moveTo(0,0);ctx.bezierCurveTo(-r*.7,-r*.4,-r*.6,-r*.9,0,-r);ctx.bezierCurveTo(r*.6,-r*.9,r*.7,-r*.4,0,0);ctx.stroke();
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-r);ctx.stroke();ctx.restore();
  }
  function star(ctx,x,y,r,color){
    ctx.save();ctx.fillStyle=color;ctx.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4-Math.PI/2,rr=i%2?r*.24:r;ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}ctx.closePath();ctx.fill();ctx.restore();
  }
  function pattern(ctx,kind,w,h,color) {
    const u=Math.min(w,h)/720;
    ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2*u;
    if(kind==='floral'||kind==='leaves'||kind==='ornate'){
      for(const [x,y,angle] of [[0,0,0],[w,0,Math.PI/2],[w,h,Math.PI],[0,h,-Math.PI/2]]){
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        ctx.beginPath();ctx.moveTo(12*u,230*u);ctx.bezierCurveTo(65*u,52*u,90*u,100*u,240*u,18*u);ctx.stroke();
        for(let i=0;i<4;i++){leaf(ctx,(28+i*38)*u,(170-i*43)*u,60*u,color,.9-i*.3);}
        if(kind!=='leaves'){flower(ctx,72*u,70*u,43*u,color);flower(ctx,135*u,28*u,24*u,color);flower(ctx,24*u,143*u,24*u,color);}
        if(kind==='ornate'){ctx.strokeRect(24*u,24*u,145*u,145*u);}
        ctx.restore();
      }
      if(kind==='ornate') {ctx.strokeRect(48*u,48*u,w-96*u,h-96*u);ctx.strokeRect(57*u,57*u,w-114*u,h-114*u);}
    }else if(kind==='arch'){
      for(const offset of [25,42,60]){ctx.beginPath();ctx.moveTo(offset*u,h-offset*u);ctx.lineTo(offset*u, h*.28);ctx.quadraticCurveTo(w/2,-90*u,w-offset*u,h*.28);ctx.lineTo(w-offset*u,h-offset*u);ctx.closePath();ctx.stroke();}
      for(let i=0;i<6;i++){flower(ctx,(75+i*114)*u,44*u,20*u,color,true);}
    }else if(kind==='confetti'||kind==='stars'||kind==='dots'){
      for(let i=0;i<58;i++){const x=((i*137+29)%720)/720*w,y=((i*191+17)%960)/960*h;if(x>w*.15&&x<w*.85&&y>h*.15&&y<h*.85)continue;
        if(kind==='stars')star(ctx,x,y,(5+i%8)*u,color);
        else if(kind==='dots'){ctx.beginPath();ctx.arc(x,y,(3+i%4)*u,0,Math.PI*2);ctx.fill();}
        else{ctx.save();ctx.translate(x,y);ctx.rotate(i*.7);ctx.fillRect(-4*u,-9*u,8*u,18*u);ctx.restore();}
      }
    }else if(kind==='geometry'){
      for(let i=0;i<5;i++){ctx.beginPath();ctx.moveTo(0,(i*25+20)*u);ctx.lineTo((i*25+120)*u,0);ctx.stroke();ctx.beginPath();ctx.moveTo(w,h-(i*25+20)*u);ctx.lineTo(w-(i*25+120)*u,h);ctx.stroke();}
    }else if(kind==='waves'){
      for(let i=0;i<6;i++){ctx.beginPath();ctx.moveTo(0,(i*14+30)*u);ctx.bezierCurveTo(w*.3,(i*14-30)*u,w*.7,(i*14+90)*u,w,(i*14+30)*u);ctx.stroke();ctx.beginPath();ctx.moveTo(0,h-(i*14+30)*u);ctx.bezierCurveTo(w*.3,h-(i*14-30)*u,w*.7,h-(i*14+90)*u,w,h-(i*14+30)*u);ctx.stroke();}
    }
    ctx.restore();
  }
  // Original decorative illustrations, drawn at export resolution rather than thumbnails.
  function artwork(ctx,kind,w,h,accent){
    ctx.save();ctx.scale(w/720,h/960);
    const W=720,H=960;
    const path=(points,fill,stroke,width=2)=>{ctx.beginPath();points(ctx);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}};
    function ellipse(x,y,rx,ry,color,angle=0){ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,Math.PI*2);ctx.fill();}
    function petalBloom(x,y,r,colors){
      ctx.save();ctx.translate(x,y);
      for(let ring=0;ring<3;ring++){const count=ring===0?9:7,rad=r*(1-ring*.25);
        for(let i=0;i<count;i++){ctx.save();ctx.rotate(i*2*Math.PI/count+ring*.26);const g=ctx.createRadialGradient(0,-rad*.35,1,0,-rad*.55,rad*.75);g.addColorStop(0,colors[0]);g.addColorStop(1,colors[1]);ellipse(0,-rad*.43,rad*.35,rad*.53,g,.17);ctx.restore();}}
      ellipse(0,0,r*.18,r*.18,colors[2]);for(let i=0;i<9;i++)ellipse(Math.cos(i*2.4)*r*.16,Math.sin(i*2.4)*r*.16,2.1,2.1,'#f7d98e');ctx.restore();
    }
    function sprig(x,y,len,rot,color){
      ctx.save();ctx.translate(x,y);ctx.rotate(rot);
      path(c=>{c.moveTo(0,0);c.quadraticCurveTo(15,-len*.5,0,-len);},null,color,2.4);
      for(let i=1;i<=6;i++){let yy=-len*i/7;for(const side of [-1,1]){ctx.save();ctx.translate(3,yy);ctx.rotate(side*.85);ellipse(0,-len*.095,len*.045,len*.13,color);ctx.restore();}}
      ctx.restore();
    }
    function bouquet(x,y,angle,palette,scale=1){
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
      for(const [dx,dy,l,r] of [[15,15,150,-1.2],[-12,20,150,-.6],[35,22,170,.35],[65,30,120,1.05],[-50,15,120,-1.6]])sprig(dx,dy,l,r,palette[3]);
      petalBloom(-45,-34,42,palette);petalBloom(25,-56,53,palette);petalBloom(73,-12,30,palette);petalBloom(-8,1,35,palette);
      ctx.restore();
    }
    function arch(x,y,width,bottom,color,line=3){
      path(c=>{c.moveTo(x,bottom);c.lineTo(x,y+100);c.bezierCurveTo(x,y+10,x+width*.3,y+12,x+width/2,y-50);c.bezierCurveTo(x+width*.7,y+12,x+width,y+10,x+width,y+100);c.lineTo(x+width,bottom);},null,color,line);
    }
    function dots(color,x,y,rx,ry,count=25){
      for(let i=0;i<count;i++){const a=i*2.39996;ellipse(x+Math.cos(a)*rx*(.4+(i%7)/11),y+Math.sin(a)*ry*(.25+(i%5)/8),2+i%3,2+i%3,color);}
    }
    const premium=premiumById.get(kind);
    if(premium){
      const soft=premium.soft,ink=premium.ink,base=premium.color;
      const line=(x1,y1,x2,y2,color=accent,width=1.2)=>path(c=>{c.moveTo(x1,y1);c.lineTo(x2,y2);},null,color,width);
      const frame=(inset=32,color=accent,width=1.5)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.strokeRect(inset,inset,W-inset*2,H-inset*2);};
      const gleam=ctx.createLinearGradient(0,0,W,H);
      gleam.addColorStop(0,accent);gleam.addColorStop(.24,soft);gleam.addColorStop(.50,accent);gleam.addColorStop(.76,soft);gleam.addColorStop(1,accent);
      const lozenge=(x,y,r)=>path(c=>{c.moveTo(x,y-r);c.lineTo(x+r,y);c.lineTo(x,y+r);c.lineTo(x-r,y);c.closePath();},null,accent,1.4);
      const ornament=(y)=>{line(271,y,345,y,accent,1);line(375,y,449,y,accent,1);lozenge(360,y,7);};
      // Fine paper shading is intentionally subdued, preserving text contrast.
      const paper=ctx.createRadialGradient(350,430,80,350,430,640);
      paper.addColorStop(0,base+'00');paper.addColorStop(1,soft+'38');ctx.fillStyle=paper;ctx.fillRect(0,0,W,H);
      function engravedBranch(x,y,angle,len){
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        path(c=>{c.moveTo(0,0);c.bezierCurveTo(-26,-len*.30,24,-len*.68,0,-len);},null,accent,1.75);
        for(let i=0;i<7;i++){
          const yy=-len*(.18+i*.1);
          for(const side of [-1,1]){
            const ex=side*(28+Math.sin(i)*8);
            path(c=>{c.moveTo(0,yy);c.quadraticCurveTo(ex,yy+5,ex*1.33,yy-33);c.quadraticCurveTo(ex*.25,yy-30,0,yy);},soft+'66',accent,.9);
            line(0,yy,ex*1.33,yy-33,accent,.55);
          }
        }
        ctx.restore();
      }
      function fan(x,y,angle,r){
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        for(let i=0;i<13;i++){const a=Math.PI+i*Math.PI/12,c=Math.cos(a),v=Math.sin(a);line(c*22,v*22,c*r,v*r,gleam,1.5);}
        for(const rr of [r,r-9,23])path(c=>c.arc(0,0,rr,Math.PI,2*Math.PI),null,accent,1.2);
        ctx.restore();
      }
      switch(premium.family){
        case 'engraving':
          frame(35,gleam,2);frame(44,soft,.8);
          for(const [x,y,a,l] of [[65,190,-.75,155],[655,180,.75,132],[65,925,-2.2,122],[655,925,2.2,160]])engravedBranch(x,y,a,l);
          engravedBranch(360,158,-.67,72);engravedBranch(360,158,.67,72);ornament(191);
          break;
        case 'floral':{
          frame(38,gleam,1.8);frame(48,soft,.7);
          const palette=[soft,accent,ink, premium.color==='#312338'?'#738574':'#819785'];
          bouquet(39,119,-.65,palette,1.05);bouquet(681,122,.73,palette,.76);
          bouquet(45,925,2.3,palette,.68);bouquet(682,922,-2.32,palette,1.15);
          ornament(174);
          break;
        }
        case 'deco':
          frame(28,gleam,3);frame(40,accent,.9);
          for(const [x,y,dx,dy] of [[40,40,1,1],[680,40,-1,1],[40,920,1,-1],[680,920,-1,-1]]) {
            for(let i=0;i<5;i++){const d=14+i*10;path(c=>{c.moveTo(x,y+dy*(96+d));c.lineTo(x+dx*d,y+dy*(96+d));c.lineTo(x+dx*d,y+dy*d);c.lineTo(x+dx*(96+d),y+dy*d);c.lineTo(x+dx*(96+d),y);},null,gleam,1.15);}
          }
          fan(360,156,0,78);fan(360,921,Math.PI,44);
          line(95,192,625,192,accent,.8);break;
        case 'mughal':
          frame(24,gleam,2);arch(54,105,612,920,gleam,2.5);arch(70,120,580,906,accent,1);
          for(const x of [35,685])for(let y=82;y<920;y+=30){lozenge(x,y,9);ellipse(x,y,2,2,accent);}
          for(let i=0;i<7;i++){const x=216+i*48;path(c=>{c.moveTo(x-20,145);c.quadraticCurveTo(x-19,122,x,105);c.quadraticCurveTo(x+19,122,x+20,145);c.closePath();},soft+'55',accent,1.1);}
          ornament(180);break;
        case 'paisley':
          ctx.fillStyle=soft+'77';ctx.fillRect(0,0,W,68);ctx.fillRect(0,892,W,68);
          for(const y of [39,923])for(let x=22;x<W;x+=45){
            ctx.save();ctx.translate(x,y);ctx.rotate((x%2?1:-1)*.3);
            path(c=>{c.moveTo(0,18);c.bezierCurveTo(-20,0,-9,-22,8,-19);c.bezierCurveTo(-1,-3,23,-1,12,13);c.quadraticCurveTo(7,20,0,18);},accent+'99',ink,1);
            ellipse(1,4,3,4,soft);ctx.restore();
          }
          for(const x of [24,696]){line(x,69,x,892,accent,2);for(let y=90;y<892;y+=25)lozenge(x,y,6);}
          frame(54,accent,.8);ornament(150);break;
        case 'editorial':
          frame(44,accent,.8);line(74,176,646,176,accent,1.25);line(74,902,646,902,accent,1.25);
          ctx.fillStyle=soft+'77';ctx.fillRect(75,76,84,72);
          line(82,85,151,139,accent,.8);line(151,85,82,139,accent,.8);
          line(180,99,646,99,soft,1.1);line(180,121,496,121,soft,1.1);
          for(const x of [78,642])ellipse(x,191,3,3,accent);
          break;
        case 'ribbon':{
          frame(35,gleam,1.3);
          const silk=ctx.createLinearGradient(0,0,720,145);silk.addColorStop(0,soft);silk.addColorStop(.32,accent);silk.addColorStop(.58,soft);silk.addColorStop(1,accent);
          for(const y of [24,927])path(c=>{c.moveTo(0,y);c.bezierCurveTo(250,y+80,470,y-65,720,y+8);c.lineTo(720,y+24);c.bezierCurveTo(470,y-42,250,y+105,0,y+16);c.closePath();},silk);
          path(c=>{c.moveTo(360,124);c.bezierCurveTo(260,50,246,143,360,124);c.bezierCurveTo(474,143,460,50,360,124);},null,gleam,3);
          path(c=>{c.moveTo(360,125);c.bezierCurveTo(337,142,327,157,318,181);c.moveTo(360,125);c.bezierCurveTo(384,142,397,162,406,181);},null,accent,2);
          break;}
        case 'celestial':{
          frame(32,soft,.9);const moon=ctx.createRadialGradient(350,106,2,360,123,47);moon.addColorStop(0,soft);moon.addColorStop(1,accent);
          ellipse(360,124,43,43,moon);ellipse(377,108,40,40,base);
          for(const a of [-.28,.28]){ctx.save();ctx.translate(360,124);ctx.rotate(a);ctx.strokeStyle=gleam;ctx.lineWidth=.8;ctx.beginPath();ctx.ellipse(0,0,99,36,0,0,2*Math.PI);ctx.stroke();ctx.restore();}
          for(let i=0;i<35;i++){const x=38+(i*137)%644,y=35+(i*131)%890;if(x>105&&x<615&&y>195&&y<900)continue;star(ctx,x,y,2.5+i%4,i%2?soft:accent);}
          break;}
        case 'abstract':
          path(c=>{c.moveTo(0,0);c.lineTo(153,0);c.lineTo(153,590);c.bezierCurveTo(153,736,69,851,0,934);c.closePath();},soft);
          path(c=>{c.moveTo(0,0);c.lineTo(115,0);c.lineTo(115,348);c.bezierCurveTo(115,470,38,519,0,525);c.closePath();},accent+'b3');
          path(c=>{c.moveTo(525,0);c.lineTo(720,0);c.lineTo(720,177);c.bezierCurveTo(623,173,525,100,525,0);c.closePath();},soft);
          path(c=>{c.moveTo(550,960);c.bezierCurveTo(559,911,627,882,720,874);c.lineTo(720,960);c.closePath();},accent+'99');
          line(178,191,657,191,accent,.9);line(178,902,516,902,accent,.9);break;
        case 'laurel':
          frame(30,gleam,2);frame(42,accent,.8);
          engravedBranch(353,168,-.95,82);engravedBranch(367,168,.95,82);lozenge(360,107,15);
          line(338,147,382,147,accent,1.5);for(const [x,a] of [[64,-.65],[656,.65]])engravedBranch(x,920,a,148);
          ornament(192);break;
        case 'grid':
          frame(34,accent,1);
          ctx.fillStyle=soft+'77';ctx.fillRect(35,35,650,147);
          for(let i=0;i<=12;i++){const x=35+i*54.16;line(x,35,x,182,accent,.65);}
          for(let i=1;i<4;i++)line(35,35+i*36.75,685,35+i*36.75,accent,.65);
          ctx.fillStyle=accent;ctx.fillRect(90,88,12,51);ctx.fillRect(108,72,12,67);ctx.fillRect(126,101,12,38);
          line(35,900,685,900,gleam,2);break;
        case 'dinner':
          frame(36,gleam,1.7);frame(45,accent,.8);
          for(const [x,y,dx,dy] of [[48,48,1,1],[672,48,-1,1],[48,912,1,-1],[672,912,-1,-1]]){
            ctx.save();ctx.translate(x,y);ctx.scale(dx,dy);
            path(c=>{c.moveTo(0,86);c.bezierCurveTo(18,37,37,30,86,0);c.moveTo(0,66);c.bezierCurveTo(24,20,35,14,64,0);},null,gleam,1.5);
            ellipse(20,20,7,7,accent);ctx.restore();
          }
          for(let i=0;i<5;i++)lozenge(304+i*28,124,i===2?10:5);
          ornament(180);break;
      }
      ctx.restore();return;
    }
    if(kind==='royal-emerald'){
      // Layered pointed arches and small gilded botanical details.
      for(const [x,y,width,bottom,line] of [[31,92,658,922,3],[45,110,630,908,1.4],[72,144,576,873,1.8]])arch(x,y,width,bottom,accent,line);
      for(const x of [69,651]){for(let y=110;y<880;y+=74)star(ctx,x,y,6,accent);}
      bouquet(77,146,-.55,['#f8e5b6','#b68d4d','#cba66a','#789481'],.73);
      bouquet(644,869,2.58,['#f8e5b6','#b68d4d','#cba66a','#789481'],.73);arcDecor();
    }else if(kind==='minimal-ivory'){
      ctx.strokeStyle=accent;ctx.lineWidth=1.4;ctx.strokeRect(42,42,636,876);
      for(const y of [112,845]){path(c=>{c.moveTo(254,y);c.lineTo(466,y);},null,accent,1);ellipse(360,y,3,3,accent);}
      sprig(360,160,83,.52,'#a59580');sprig(360,160,70,-.58,'#b6a78f');
      path(c=>{c.moveTo(75,66);c.lineTo(645,66);c.moveTo(75,894);c.lineTo(645,894);},null,'#e3dacd',1);
    }else if(kind==='floral-luxury'){
      // Framing with layered rose blooms, soft petals and greenery.
      for(const [x,y,a,scale] of [[55,118,-.6,1.25],[670,105,.75,1.05],[50,884,2.6,1],[670,881,-2.6,1.26]])
        bouquet(x,y,a,['#ffe7e5','#ce8499','#a15d71','#8ca18b'],scale);
      ctx.strokeStyle=accent;ctx.lineWidth=1.5;ctx.strokeRect(47,50,626,860);
      for(let i=0;i<5;i++){ellipse(164+i*98,115+8*Math.sin(i),3,3,'#d8a3a7');ellipse(164+i*98,835-8*Math.sin(i),3,3,'#d8a3a7');}
    }else if(kind==='marigold-mehndi'){
      // Fabric-inspired orange and teal border with hanging lanterns.
      ctx.fillStyle='#386b62';ctx.fillRect(0,0,W,26);ctx.fillRect(0,934,W,26);
      for(let x=28;x<W;x+=55){petalBloom(x,31,18,['#ffd981','#e68b29','#ad5725']);petalBloom(x,930,18,['#ffd981','#e68b29','#ad5725']);}
      for(const [x,y] of [[92,103],[194,71],[526,71],[628,103]]){
        path(c=>{c.moveTo(x,27);c.lineTo(x,y);},null,accent,2);
        path(c=>{c.moveTo(x,y);c.lineTo(x-15,y+12);c.lineTo(x-15,y+39);c.lineTo(x,y+50);c.lineTo(x+15,y+39);c.lineTo(x+15,y+12);c.closePath();},'#d08739','#946028',2);
        ellipse(x,y+24,5,10,'#fff0b2');}
      arch(67,159,586,860,accent,2.4);arch(87,180,546,842,'#729084',1.5);
      for(const x of [72,648])sprig(x,892,105,x===72?-.55:.55,'#42796c');
    }else if(kind==='pearl-nikah'){
      arch(66,135,588,866,accent,2);arch(81,150,558,851,'#dcd4c2',1.2);
      for(const [x,y,a] of [[77,158,-.68],[642,158,.68],[70,865,2.63],[650,865,-2.63]])sprig(x,y,145,a,'#8b9c82');
      for(let i=0;i<12;i++){const x=98+i*47;ellipse(x,86+12*Math.sin(i*.7),5,5,'#e8dfcb');ellipse(x,883-12*Math.sin(i*.7),5,5,'#e8dfcb');}
      star(ctx,360,122,14,accent);arcDecor();
    }else if(kind==='art-deco'){
      // Symmetrical stepped brass lines and a geometric sunburst.
      ctx.strokeStyle=accent;ctx.lineWidth=3;ctx.strokeRect(30,30,660,900);ctx.lineWidth=1.25;ctx.strokeRect(43,43,634,874);
      for(const [x,y,sx,sy] of [[30,30,1,1],[690,30,-1,1],[30,930,1,-1],[690,930,-1,-1]]){
        for(let i=0;i<4;i++)path(c=>{c.moveTo(x,y+sy*(100+i*13));c.lineTo(x+sx*(36+i*12),y+sy*(100+i*13));c.lineTo(x+sx*(36+i*12),y+sy*(35+i*12));c.lineTo(x+sx*(100+i*13),y+sy*(35+i*12));c.lineTo(x+sx*(100+i*13),y);},null,accent,1.4);}
      for(let i=0;i<13;i++){const a=Math.PI+i*Math.PI/12;path(c=>{c.moveTo(360+Math.cos(a)*29,152+Math.sin(a)*29);c.lineTo(360+Math.cos(a)*84,152+Math.sin(a)*84);},null,accent,1.8);}
      ellipse(360,152,22,22,accent);arcDecor();
    }else if(kind==='velvet-anniversary'){
      // Velvet-colored field, rose-toned ornamental corners.
      const g=ctx.createRadialGradient(360,470,30,360,470,570);g.addColorStop(0,'#69394c');g.addColorStop(1,'#401c30');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
      ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(42,42,636,876);
      for(const [x,y,a] of [[75,135,-.5],[645,865,2.6]])bouquet(x,y,a,['#f2d6ce','#a76079','#d6a18f','#9a9c86'],.95);
      path(c=>{c.moveTo(360,171);c.bezierCurveTo(290,127,325,90,360,122);c.bezierCurveTo(395,90,430,127,360,171);},null,accent,2.2);arcDecor();
    }else if(kind==='garden-birthday'){
      const colors=['#c6d5a9','#e8bd96','#d5a8af','#9bb9a1'];
      for(let i=0;i<10;i++){const x=35+i*73,y=42+44*Math.sin(i*Math.PI/9);path(c=>{c.moveTo(x-25,y);c.lineTo(x+25,y);c.lineTo(x,y+36);c.closePath();},colors[i%4]);}
      path(c=>{c.moveTo(0,30);c.quadraticCurveTo(360,120,720,30);},null,'#8da77d',2);
      for(const x of [55,665]){sprig(x,910,168,x===55?-.55:.55,'#779667');petalBloom(x,860,34,['#f7e2ba','#d7a48c','#b99162']);}
      for(let i=0;i<16;i++){const x=(i*131+23)%720,y=(i*157+17)%960;if(x>115&&x<605&&y>160&&y<810)continue;star(ctx,x,y,5+i%4,colors[i%4]);}
    }else if(kind==='starlight-baby'){
      ellipse(360,106,51,51,'#d9ba81');ellipse(380,89,50,50,'#eff3fc');
      for(let i=0;i<30;i++){const x=(i*137+26)%720,y=(i*181+18)%960;if(x>120&&x<600&&y>170&&y<795)continue;star(ctx,x,y,5+i%9,i%2?'#a6b6e3':'#d4ba88');}
      for(const [x,y,s] of [[120,880,1],[600,870,1.2]])for(const [dx,dy,r] of [[-35,5,28],[-5,-12,40],[35,5,28]])ellipse(x+dx*s,y+dy*s,r*s,r*.7*s,'#d8e2f4');
      ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(37,37,646,886);
    }else if(kind==='graduation-gala'){
      ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(35,35,650,890);ctx.strokeRect(45,45,630,870);
      path(c=>{c.moveTo(266,121);c.lineTo(360,80);c.lineTo(454,121);c.lineTo(360,165);c.closePath();},accent);
      path(c=>{c.moveTo(317,145);c.lineTo(317,173);c.quadraticCurveTo(360,197,403,173);c.lineTo(403,145);},'#ab8b55');
      path(c=>{c.moveTo(450,125);c.lineTo(450,175);},null,accent,3);ellipse(450,180,5,10,accent);
      for(const [x,y,a] of [[82,893,-.57],[638,893,.57]])sprig(x,y,155,a,accent);
      arcDecor();
    }else if(kind==='corporate-elite'){
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,94);c.lineTo(0,185);c.closePath();},'#303641');
      path(c=>{c.moveTo(0,960);c.lineTo(0,880);c.lineTo(720,779);c.lineTo(720,960);c.closePath();},'#303641');
      for(let i=0;i<4;i++){path(c=>{c.moveTo(0,160+i*12);c.lineTo(720,68+i*12);},null,i===0?accent:'#544936',i===0?3:1.3);path(c=>{c.moveTo(0,899+i*12);c.lineTo(720,799+i*12);},null,i===0?accent:'#544936',i===0?3:1.3);}
      path(c=>{c.moveTo(320,114);c.lineTo(360,91);c.lineTo(400,114);c.lineTo(360,137);c.closePath();},null,accent,2.5);arcDecor();
    }else if(kind==='evening-soiree'){
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,109);c.bezierCurveTo(490,35,230,168,0,110);c.closePath();},'#dec6b3');
      path(c=>{c.moveTo(0,960);c.lineTo(720,960);c.lineTo(720,869);c.bezierCurveTo(450,930,280,799,0,892);c.closePath();},'#dec6b3');
      for(const x of [50,670]){sprig(x,158,116,x===50?-.65:.65,'#a49b7e');sprig(x,905,110,x===50?-.65:.65,'#a49b7e');}
      for(let i=0;i<5;i++)ellipse(320+i*20,130,3,3,accent);
      path(c=>{c.moveTo(285,820);c.lineTo(435,820);},null,accent,2);
    }else if(kind==='royal'||kind==='nikah'||kind==='anniversary'||kind==='walima'){
      const p=kind==='royal'?['#fff2cf','#bfa07b','#94724a','#789174']:kind==='nikah'?['#fbe3df','#c47a92','#a45a71','#88a48a']:kind==='anniversary'?['#ffe1c9','#c94f75','#9b3f5c','#71917a']:['#f4dfaa','#b68e47','#e7c97e','#709c83'];
      const corners=kind==='anniversary'?[[45,95,-.5,1.1],[675,860,2.65,1.1]]:kind==='walima'?[[20,140,-.7,1.25],[700,140,.7,1.25],[45,910,2.5,.95],[675,910,-2.5,.95]]:[[50,135,-.6,1.2],[665,865,2.6,1.2]];
      for(const [x,y,a,s] of corners)bouquet(x,y,a,p,s);
      if(kind==='royal'){ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(35,35,650,890);ctx.strokeRect(44,44,632,872);arcDecor();}
      else if(kind==='nikah'){arch(85,165,550,790,accent,2);arch(98,179,524,785,'#e0b5be',1.5);}
      else if(kind==='walima'){ctx.strokeStyle=accent;ctx.lineWidth=1.5;ctx.strokeRect(48,47,624,866);arcDecor();}
      else {path(c=>{c.moveTo(110,130);c.lineTo(610,130);c.moveTo(110,825);c.lineTo(610,825);},null,accent,2);}
    }else if(kind==='mehndi'){
      // Festive fabric, marigold garlands and a scalloped arch.
      path(c=>{c.moveTo(0,0);c.lineTo(W,0);c.lineTo(W,95);c.quadraticCurveTo(540,185,360,75);c.quadraticCurveTo(180,185,0,95);c.closePath();},'#285b45');
      for(let i=0;i<12;i++){const x=28+i*60,y=83+40*Math.sin(i*Math.PI/5);path(c=>{c.moveTo(x,0);c.lineTo(x,y);},null,'#c58622',2);for(let j=0;j<3;j++)petalBloom(x,y+j*21,15,['#ffe269','#e48b22','#ad5d16']);}
      arch(55,180,610,850,'#b77723',4);arch(73,196,574,848,'#737a32',2);
      for(let i=0;i<12;i++)petalBloom(20+i*62,933,25,['#fddb59','#e78920','#a95d22']);
      for(const x of [72,648]){sprig(x,896,130,x<300?-.4:.4,'#477450');}
    }else if(kind==='barat'){
      // Mughal-inspired ornamental field and double pointed arch.
      ctx.fillStyle='#8e3650';for(let y=25;y<960;y+=65)for(let x=20;x<720;x+=65){if(x>125&&x<595&&y>175&&y<840)continue;star(ctx,x,y,11,'#a45060');}
      arch(65,140,590,855,accent,5);arch(83,156,554,847,'#c48a57',2);
      for(const [x,y] of [[90,100],[630,100],[87,875],[633,875]]){petalBloom(x,y,42,['#f9d9a0','#aa683c','#e8b960']);dots('#eccd92',x,y,55,58,15);}
      arcDecor();
    }else if(kind==='engagement'){
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,120);c.bezierCurveTo(430,180,40,35,0,200);c.closePath();},'#e4cbbf');
      path(c=>{c.moveTo(0,960);c.lineTo(720,960);c.lineTo(720,812);c.bezierCurveTo(410,885,260,795,0,890);c.closePath();},'#e9d4c8');
      ctx.strokeStyle=accent;ctx.lineWidth=4;for(const x of [343,378]){ctx.beginPath();ctx.arc(x,165,25,0,Math.PI*2);ctx.stroke();}star(ctx,379,135,13,accent);
      sprig(55,875,150,-.7,'#a88e79');sprig(670,840,120,.5,'#a88e79');arcDecor();
    }else if(kind==='birthday'){
      const colors=['#ef8b8e','#82b9b2','#d6b7ef','#f6bf70','#a7c9e5'];
      for(let i=0;i<7;i++){const left=i<4,x=left?37+i*36:680-(i-4)*37,y=32+(i%3)*55;const col=colors[i%5];ellipse(x,y+15,29,39,col,-.18);ellipse(x-10,y-2,6,12,'#ffffff88',-.22);path(c=>{c.moveTo(x,y+54);c.quadraticCurveTo(x+18,y+92,x-5,y+130);},null,'#9b8595',1.4);}
      for(let i=0;i<36;i++){const x=(i*131+15)%W,y=(i*173+35)%H;if(x>125&&x<595&&y>200&&y<795)continue;ctx.fillStyle=colors[i%5];ctx.save();ctx.translate(x,y);ctx.rotate(i*.89);ctx.fillRect(0,0,5,13);ctx.restore();}
      path(c=>{c.moveTo(285,893);c.lineTo(435,893);c.lineTo(420,938);c.lineTo(300,938);c.closePath();},'#d7a3b1');
      ellipse(360,885,75,23,'#f5c8a0');for(let i=0;i<5;i++)ellipse(305+i*27,873,15,18,'#f0a0af');
      for(let i=0;i<3;i++){ctx.fillStyle=colors[i];ctx.fillRect(330+i*28,839,6,28);ellipse(333+i*28,832,4,8,'#e5ab4c');}
    }else if(kind==='baby'){
      ellipse(530,108,49,49,'#e5c282');ellipse(550,91,47,47,'#f1f7f4');
      function cloud(x,y,s){for(const [dx,dy,r] of [[-42,4,27],[-13,-12,38],[24,-5,30],[49,10,22]])ellipse(x+dx*s,y+dy*s,r*s,r*.72*s,'#d1e5e2');}
      cloud(120,130,1.2);cloud(610,860,1.4);cloud(62,890,1.2);
      for(let i=0;i<24;i++){const x=(i*127+30)%720,y=(i*83+40)%960;if(x>140&&x<580&&y>200&&y<790)continue;star(ctx,x,y,5+i%8,'#d8b773');}
      path(c=>{c.moveTo(0,945);c.quadraticCurveTo(180,865,360,945);c.quadraticCurveTo(540,865,720,945);c.lineTo(720,960);c.lineTo(0,960);c.closePath();},accent);
    }else if(kind==='graduation'){
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,178);c.lineTo(0,240);c.closePath();},'#233d57');
      path(c=>{c.moveTo(278,119);c.lineTo(360,85);c.lineTo(442,119);c.lineTo(360,155);c.closePath();},'#e5c473');
      path(c=>{c.moveTo(320,142);c.lineTo(320,162);c.quadraticCurveTo(360,185,400,162);c.lineTo(400,142);},'#c9a65a');
      path(c=>{c.moveTo(435,122);c.lineTo(435,170);},null,'#e5c473',3);ellipse(435,175,5,9,'#e5c473');
      for(const x of [70,650])sprig(x,900,160,x===70?-.6:.6,'#bd9f65');
      ctx.fillStyle='#233d57';ctx.fillRect(0,930,720,30);arcDecor();
    }else if(kind==='corporate'){
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,120);c.lineTo(0,215);c.closePath();},'#153947');
      path(c=>{c.moveTo(425,0);c.lineTo(720,0);c.lineTo(720,270);c.closePath();},accent);
      path(c=>{c.moveTo(0,800);c.lineTo(720,960);c.lineTo(0,960);c.closePath();},'#153947');
      path(c=>{c.moveTo(480,960);c.lineTo(720,720);c.lineTo(720,960);c.closePath();},accent);
      for(let i=0;i<4;i++){path(c=>{c.moveTo(535+i*38,730);c.lineTo(700,550+i*38);},null,'#c1d7d9',2);}
    }else{
      const colors=['#cc7a55','#dcaf57','#b67d92','#76978d'];
      for(let i=0;i<44;i++){const x=(i*139+12)%720,y=(i*149+19)%960;if(x>110&&x<610&&y>185&&y<800)continue;star(ctx,x,y,6+i%8,colors[i%4]);}
      path(c=>{c.moveTo(0,0);c.lineTo(720,0);c.lineTo(720,76);c.quadraticCurveTo(360,165,0,76);c.closePath();},'#eacb98');
      for(let i=0;i<9;i++){const x=42+i*79,y=75+55*Math.sin(i*Math.PI/8);path(c=>{c.moveTo(x-12,y);c.lineTo(x+12,y);c.lineTo(x,y+28);c.closePath();},colors[i%4]);}
      path(c=>{c.moveTo(0,930);c.quadraticCurveTo(360,850,720,930);c.lineTo(720,960);c.lineTo(0,960);c.closePath();},'#eacb98');
    }
    function arcDecor(){for(const y of [212,802]){path(c=>{c.moveTo(280,y);c.lineTo(440,y);},null,accent,1.8);star(ctx,360,y,9,accent);}}
    ctx.restore();
  }
  function wrap(ctx,text,width){
    const lines=[];
    for(const paragraph of text.split('\n')){
      let line='';
      for(const word of paragraph.split(/\s+/)){
        if(!word)continue;
        if(ctx.measureText(word).width<=width){
          const next=line?line+' '+word:word;
          if(line&&ctx.measureText(next).width>width){lines.push(line);line=word;}else line=next;
        }else{
          if(line){lines.push(line);line='';}
          for(const char of Array.from(word)){
            if(line&&ctx.measureText(line+char).width>width){lines.push(line);line='';}line+=char;
          }
        }
      }
      lines.push(line);
    }
    return lines;
  }
  // The editor alone displays a sample when no recipient is selected.
  // Published cards and exports never contain a placeholder.
  function displayText(layer,design,event,guest,editing=false){
    return layerText(layer,design,event,guest||(editing&&layer.binding==='guest'?'[Guest Name]':''));
  }
  function fitText(ctx,layer,value,w,h){
    const rtl=/[\u0600-\u06ff]/.test(value),font=layer.font==='urdu'||rtl?'urdu':layer.font;
    let size=layer.size,lines=[],lh=0;
    do{
      ctx.font=(layer.bold?'bold ':'')+size+'px '+fonts[font];
      lines=wrap(ctx,value,Math.max(1,w-8));lh=size*(font==='urdu'?1.75:1.18);
      if(lines.length*lh<=h||size<=12)break;
      size=Math.max(12,size-2);
    }while(size>0);
    return {lines,lh,size,clipped:lines.length*lh>h+.5};
  }
  function drawText(ctx,layer,design,event,guest,w,h,editing=false){
    const value=displayText(layer,design,event,guest,editing);
    if(!value)return;
    const {lines,lh}=fitText(ctx,layer,value,w,h);
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.fillStyle=layer.color;ctx.textAlign=layer.align;ctx.textBaseline='middle';
    const x=layer.align==='left'?4:layer.align==='right'?w-4:w/2;
    let y=(h-lines.length*lh)/2+lh/2;
    for(const line of lines){ctx.direction=/[\u0600-\u06ff]/.test(line)?'rtl':'ltr';ctx.fillText(line,x,y,w-8);y+=lh;}
    ctx.restore();
  }
  // Conservative bounds for visible text, after the same wrapping and font fitting
  // used by the renderer. Rotated bounds may flag intentional close placement.
  async function guestLayoutCheck(design,event,guest){
    await readyFonts();
    design=normalizeGuestDesign(design);
    const selected=design.layers.find(l=>l.kind==='text'&&l.binding==='guest');
    if(!selected)return {hasSlot:false,overlap:false,clipped:false};
    const [w,h]=ratioSize(design),ctx=document.createElement('canvas').getContext('2d');
    function bounds(layer){
      const lw=layer.w*w,lh=layer.h*h,angle=layer.rotation*Math.PI/180;
      let left=0,right=lw,top=0,bottom=lh,clipped=false;
      if(layer.kind==='text'){
        const value=layerText(layer,design,event,guest);
        if(!value)return null;
        const fit=fitText(ctx,layer,value,lw,lh);
        const width=Math.min(Math.max(1,lw-8),Math.max(...fit.lines.map(line=>ctx.measureText(line).width)));
        left=layer.align==='left'?4:layer.align==='right'?lw-4-width:(lw-width)/2;
        right=left+width;top=Math.max(0,(lh-fit.lines.length*fit.lh)/2);bottom=Math.min(lh,top+fit.lines.length*fit.lh);
        clipped=fit.clipped;
      }
      const points=[[left,top],[right,top],[right,bottom],[left,bottom]].map(([x,y])=>{
        const dx=x-lw/2,dy=y-lh/2;
        return [layer.x*w+lw/2+dx*Math.cos(angle)-dy*Math.sin(angle),layer.y*h+lh/2+dx*Math.sin(angle)+dy*Math.cos(angle)];
      });
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      return {l:Math.min(...xs),r:Math.max(...xs),t:Math.min(...ys),b:Math.max(...ys),clipped};
    }
    const name=bounds(selected);
    if(!name)return {hasSlot:true,overlap:false,clipped:false};
    const overlap=design.layers.some(l=>{
      if(l===selected||!['text','qr'].includes(l.kind))return false;
      const b=bounds(l);return b&&Math.min(name.r,b.r)-Math.max(name.l,b.l)>1&&Math.min(name.b,b.b)-Math.max(name.t,b.t)>1;
    });
    return {hasSlot:true,overlap,clipped:name.clipped||name.l<0||name.r>w||name.t<0||name.b>h};
  }
  function drawElement(ctx,layer,w,h){
    const c=layer.color;ctx.strokeStyle=c;ctx.fillStyle=c;ctx.lineWidth=Math.max(2,Math.min(w,h)*.025);
    const r=Math.min(w,h)*.39;
    if(layer.element==='flower')flower(ctx,w/2,h/2,r,c);
    else if(layer.element==='leaf')leaf(ctx,w/2,h*.90,Math.min(w,h)*.8,c,0);
    else if(layer.element==='star')star(ctx,w/2,h/2,r,c);
    else if(layer.element==='heart'){
      ctx.beginPath();ctx.moveTo(w/2,h*.86);ctx.bezierCurveTo(-w*.12,h*.35,w*.23,-h*.12,w/2,h*.25);ctx.bezierCurveTo(w*.77,-h*.12,w*1.12,h*.35,w/2,h*.86);ctx.fill();
    }else if(layer.element==='line'||layer.element==='ornament'){
      ctx.beginPath();ctx.moveTo(3,h/2);ctx.lineTo(w-3,h/2);ctx.stroke();if(layer.element==='ornament')star(ctx,w/2,h/2,Math.min(h*.4,w*.12),c);
    }else{ctx.strokeRect(4,4,w-8,h-8);if(layer.element==='frame')ctx.strokeRect(10,10,w-20,h-20);}
  }
  function drawQR(ctx,url,w,h,editing){
    if(!url){if(editing){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#777777';ctx.strokeRect(0,0,w,h);ctx.fillStyle='#333333';ctx.font='12px Arial';ctx.textAlign='center';ctx.fillText('RSVP QR',w/2,h/2,w-4);}return;}
    const qr=qrcode(0,'M');qr.addData(url);qr.make();const n=qr.getModuleCount(),dim=Math.min(w,h),x=(w-dim)/2,y=(h-dim)/2;
    const tile=document.createElement('canvas'),cell=8;tile.width=tile.height=(n+8)*cell;
    const qrctx=tile.getContext('2d');qrctx.fillStyle='#fff';qrctx.fillRect(0,0,tile.width,tile.height);qrctx.fillStyle='#111';
    for(let row=0;row<n;row++)for(let col=0;col<n;col++)if(qr.isDark(row,col))qrctx.fillRect((col+4)*cell,(row+4)*cell,cell,cell);
    ctx.imageSmoothingEnabled=false;ctx.drawImage(tile,x,y,dim,dim);ctx.imageSmoothingEnabled=true;
  }
  async function render(canvas,design,event,guest='',url='',opts={}){
    await readyFonts();
    if(!opts.editing)design=normalizeGuestDesign(design);
    const [w,h]=ratioSize(design), scale=opts.scale||1;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
    const bg=design.background;ctx.fillStyle=bg.color;
    if(bg.kind==='gradient'){const grad=ctx.createLinearGradient(0,0,w,h);grad.addColorStop(0,bg.color);grad.addColorStop(1,bg.color2);ctx.fillStyle=grad;}
    ctx.fillRect(0,0,w,h);
    if(bg.kind==='image'&&bg.image){const img=await image(bg.image);if(img)backgroundImage(ctx,img,w,h,bg);}
    if(bg.kind==='pattern'||(bg.kind==='image'&&bg.pattern!=='none')){if(bg.pattern.startsWith('art-'))artwork(ctx,bg.pattern.slice(4),w,h,bg.color2);else pattern(ctx,bg.pattern,w,h,bg.color2);}
    for(const layer of design.layers){
      const x=layer.x*w,y=layer.y*h,lw=layer.w*w,lh=layer.h*h;
      ctx.save();ctx.translate(x+lw/2,y+lh/2);ctx.rotate(layer.rotation*Math.PI/180);ctx.translate(-lw/2,-lh/2);
      if(layer.kind==='text')drawText(ctx,layer,design,event,guest,lw,lh,opts.editing);
      else if(layer.kind==='image'){const img=await image(layer.image);if(img){ctx.save();ctx.globalAlpha=layer.opacity??1;if(layer.fit==='contain'){const k=Math.min(lw/img.width,lh/img.height);ctx.drawImage(img,(lw-img.width*k)/2,(lh-img.height*k)/2,img.width*k,img.height*k);}else cover(ctx,img,0,0,lw,lh);ctx.restore();}}
      else if(layer.kind==='element')drawElement(ctx,layer,lw,lh);
      else if(layer.kind==='qr')drawQR(ctx,url,lw,lh,opts.editing);
      if(opts.selected===layer.id){ctx.strokeStyle='#9757d1';ctx.lineWidth=2;ctx.setLineDash([7,4]);ctx.strokeRect(0,0,lw,lh);ctx.setLineDash([]);if(!layer.locked){for(const [hx,hy] of [[0,0],[lw,0],[0,lh],[lw,lh]]){ctx.beginPath();ctx.arc(hx,hy,7,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.stroke();}}}
      ctx.restore();
    }
    canvas.setAttribute('aria-label',design.name+' — '+event.name+(guest?' for '+guest:''));
    return canvas;
  }
  async function readImage(file){
    if(!file||file.size>15_000_000||!(/^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(file.type)||(!file.type&&/\.(jpe?g|png|webp)$/i.test(file.name||''))))throw Error('Choose a supported photo below 15 MB.');
    const src=URL.createObjectURL(file);
    try{
      const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('This image could not be opened. Choose JPG, PNG or WebP.'));img.src=src;});
      if(img.width*img.height>40_000_000)throw Error('Image is too large; choose a smaller image.');
      const scale=Math.min(1,1100/Math.max(img.width,img.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
      const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
      for(const quality of [.86,.72,.58,.42,.3]){const result=c.toDataURL('image/jpeg',quality);if(result.length<=350000)return result;}
      throw Error('Photo exceeds the saved image limit; choose a smaller photo.');
    }finally{URL.revokeObjectURL(src);}
  }
  const blob=(canvas,mime='image/png')=>new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Could not export image.')),mime,.94));
  async function imageBlob(design,event,guest,url,mime='image/png'){
    const canvas=document.createElement('canvas');await render(canvas,design,event,guest,url,{scale:1.5});return blob(canvas,mime);
  }
  // One-page raster PDF, with byte-accurate stream lengths and cross-reference table.
  async function pdfBlob(design,event,guest,url){
    const canvas=document.createElement('canvas');await render(canvas,design,event,guest,url,{scale:1.5});
    const jpeg=new Uint8Array(await (await blob(canvas,'image/jpeg')).arrayBuffer());
    const pw=540,ph=Math.round(pw*canvas.height/canvas.width),encoder=new TextEncoder(),parts=[],offsets=[0];let length=0;
    function push(value){const bytes=typeof value==='string'?encoder.encode(value):value;parts.push(bytes);length+=bytes.length;}
    function obj(n,content){offsets[n]=length;push(n+' 0 obj\n');push(content);push('\nendobj\n');}
    push('%PDF-1.4\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4]=length;push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');push(jpeg);push('\nendstream\nendobj\n');
    const command='q '+pw+' 0 0 '+ph+' 0 0 cm /Im0 Do Q';
    obj(5,'<< /Length '+encoder.encode(command).length+' >>\nstream\n'+command+'\nendstream');
    const xref=length;push('xref\n0 6\n0000000000 65535 f \n');for(let i=1;i<=5;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  window.plannerStudioRenderer={clone,id,templates,backgrounds,ratioSize,makeDesign,makeUploadedDesign,textLayer,elementLayer,photoLayer,qrLayer,layerText,displayText,normalizeGuestDesign,guestLayoutCheck,render,readImage,imageBlob,pdfBlob};
})();
