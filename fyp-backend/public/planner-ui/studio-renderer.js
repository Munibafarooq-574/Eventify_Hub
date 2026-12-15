(() => {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2,'0')).join('');
  const templates = [
    ['royal-wedding','Royal Wedding','Wedding','#fff7e8','#eadbc2','#815720','ornate'],
    ['mehndi','Mehndi Celebration','Wedding','#f8df8e','#f2b64c','#345d38','arch'],
    ['nikah','Elegant Nikah','Wedding','#fff7f5','#ecd4dc','#874d67','floral'],
    ['barat','Royal Barat','Wedding','#5c1630','#8b3049','#ffe1a0','ornate'],
    ['walima','Royal Walima','Wedding','#103f36','#246455','#f2d28c','leaves'],
    ['engagement','Engagement','Celebrations','#f4e9df','#e3c7b1','#85533e','floral'],
    ['birthday','Birthday Party','Celebrations','#f6e8ff','#e0d9ff','#7544a5','confetti'],
    ['anniversary','Anniversary','Celebrations','#fff0eb','#e6bbb7','#944361','floral'],
    ['baby-shower','Baby Shower','Celebrations','#e7f4f6','#c8e4ec','#376879','waves'],
    ['graduation','Graduation','Milestones','#192a4b','#38577d','#f4cf81','stars'],
    ['corporate','Corporate Event','Milestones','#172f44','#31546d','#e8ecf0','geometry'],
    ['celebration','Other Celebrations','Celebrations','#fff8ea','#ebd5a5','#815c28','dots'],
  ].map(([id,name,category,color,color2,ink,pattern])=>({id,name,category,color,color2,ink,pattern}));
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
  const ratioSize = ratio => ratio==='square'?[720,720]:ratio==='landscape'?[900,600]:[720,960];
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
    design.layers=[
      elementLayer('border',ink,.035,.027,.93,.946),
      textLayer('heading','',.12,.15,.76,.075,32,ink,'calligraphy'),
      textLayer('event','',.08,.255,.84,.20,68,ink,'calligraphy'),
      elementLayer('ornament',ink,.37,.47,.26,.045),
      textLayer('date','',.12,.53,.76,.075,34,ink),
      textLayer('time','',.12,.61,.76,.06,26,ink,'sans'),
      textLayer('venue','',.12,.67,.76,.075,30,ink),
      textLayer('guest','',.12,.75,.76,.055,24,ink,'sans'),
    ];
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
  function layerText(layer,design,event,guest) {
    const ur=design.language==='ur', both=design.language==='both';
    const pair=(en,urdu)=>ur?urdu:both?en+'\n'+urdu:en;
    switch(layer.binding) {
      case 'event':return event.name||'';
      case 'date':return formattedDate(event);
      case 'time':return formattedTime(event);
      case 'venue':return event.venue||'';
      case 'guest':return guest?(ur?'برائے ':both?'For / برائے ':'For ')+guest:'';
      case 'host':return layer.text?pair('Hosted by '+layer.text,'میزبان: '+layer.text):'';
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
      const promise=(async()=>{const img=new Image();img.src=src;await img.decode();return img;})();
      if(images.size>=24)images.delete(images.keys().next().value);
      images.set(src,promise);
    }
    return images.get(src);
  }
  function cover(ctx,img,x,y,w,h){
    const scale=Math.max(w/img.width,h/img.height), sw=w/scale,sh=h/scale;
    ctx.drawImage(img,(img.width-sw)/2,(img.height-sh)/2,sw,sh,x,y,w,h);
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
  function drawText(ctx,layer,design,event,guest,w,h){
    const value=layerText(layer,design,event,guest);
    if(!value)return;
    const rtl=/[\u0600-\u06ff]/.test(value), font=layer.font==='urdu'||rtl?'urdu':layer.font;
    let size=layer.size,lines=[],lh=0;
    const setFont=()=>{ctx.font=(layer.bold?'bold ':'')+size+'px '+fonts[font];};
    do{setFont();lines=wrap(ctx,value,w-8);lh=size*(font==='urdu'?1.75:1.18);if(lines.length*lh<=h||size<=12)break;size-=2;}while(size>0);
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.fillStyle=layer.color;ctx.textAlign=layer.align;ctx.textBaseline='middle';
    const x=layer.align==='left'?4:layer.align==='right'?w-4:w/2;
    let y=(h-lines.length*lh)/2+lh/2;
    for(const line of lines){ctx.direction=/[\u0600-\u06ff]/.test(line)?'rtl':'ltr';ctx.fillText(line,x,y,w-8);y+=lh;}
    ctx.restore();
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
    const [w,h]=ratioSize(design.ratio), scale=opts.scale||1;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
    const bg=design.background;ctx.fillStyle=bg.color;
    if(bg.kind==='gradient'){const grad=ctx.createLinearGradient(0,0,w,h);grad.addColorStop(0,bg.color);grad.addColorStop(1,bg.color2);ctx.fillStyle=grad;}
    ctx.fillRect(0,0,w,h);
    if(bg.kind==='image'&&bg.image){const img=await image(bg.image);if(img)cover(ctx,img,0,0,w,h);}
    if(bg.kind==='pattern')pattern(ctx,bg.pattern,w,h,bg.color2);
    for(const layer of design.layers){
      const x=layer.x*w,y=layer.y*h,lw=layer.w*w,lh=layer.h*h;
      ctx.save();ctx.translate(x+lw/2,y+lh/2);ctx.rotate(layer.rotation*Math.PI/180);ctx.translate(-lw/2,-lh/2);
      if(layer.kind==='text')drawText(ctx,layer,design,event,guest,lw,lh);
      else if(layer.kind==='image'){const img=await image(layer.image);if(img)cover(ctx,img,0,0,lw,lh);}
      else if(layer.kind==='element')drawElement(ctx,layer,lw,lh);
      else if(layer.kind==='qr')drawQR(ctx,url,lw,lh,opts.editing);
      if(opts.selected===layer.id){ctx.strokeStyle='#9757d1';ctx.lineWidth=2;ctx.setLineDash([7,4]);ctx.strokeRect(0,0,lw,lh);}
      ctx.restore();
    }
    canvas.setAttribute('aria-label',design.name+' — '+event.name+(guest?' for '+guest:''));
    return canvas;
  }
  async function readImage(file){
    if(!file||file.size>15_000_000||!/^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(file.type))throw Error('Choose a supported photo below 15 MB.');
    const src=URL.createObjectURL(file);
    try{
      const img=new Image();img.src=src;await img.decode();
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
  window.plannerStudioRenderer={clone,id,templates,backgrounds,ratioSize,makeDesign,textLayer,elementLayer,photoLayer,qrLayer,layerText,render,readImage,imageBlob,pdfBlob};
})();
