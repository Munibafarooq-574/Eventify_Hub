(() => {
  const groups = ['Family', 'Friends', 'Colleagues', 'Dulha side', 'Dulhan side', 'Other'];
  const rsvps = ['Pending', 'Confirmed', 'Declined'];
  const categories = ['Venue', 'Catering', 'Decor', 'Photography', 'Dress', 'Makeup', 'Cards', 'Transport', 'Other'];
  const templates = ['Shaadi', 'Mehndi', 'Barat', 'Walima', 'Birthday', 'Engagement', 'Corporate'];
  const accents = ['#780c60', '#a15a19', '#7d2543', '#55447a', '#a52e5d', '#536647', '#22405e'];
  const title = document.querySelector('#title'), status = document.querySelector('#status'), content = document.querySelector('#content');
  const bridge = () => window.ReactNativeWebView;
  const params = new URLSearchParams(location.hash.slice(1));
  const shareId = params.get('list'), inviteKey = params.get('invite'), linkKey = params.get('key');
  const shared = Boolean(shareId && linkKey);
  let token = '', plan = null, tab = 'Guests', busy = false, guestEdit = null, expenseEdit = null;
  let guestQuery = '', guestGroup = '', guestStatus = '', initialised = false;

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (value !== undefined && value !== false) node.setAttribute(name, value === true ? '' : String(value));
    }
    node.append(...children.flat().filter(child => child != null));
    return node;
  }
  const button = (label, fn, attrs = {}) => el('button', { type:'button', onclick:fn, ...attrs }, label);
  const panel = (...children) => el('div', { class:'panel' }, ...children);
  const toolbar = (...children) => el('div', { class:'toolbar' }, ...children);
  const section = text => el('h2', {}, text);
  const info = text => el('p', { class:'muted' }, text);
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
  const format = amount => new Intl.NumberFormat('en', { style:'currency', currency:plan.event.currency }).format(amount);
  const url = args => location.origin + location.pathname + '#' + new URLSearchParams(args);
  const link = role => url({ list:plan._id, key:plan.share[role] });
  const invitationUrl = guest => url({ invite:guest.invite });

  function input(name,label,opts = {}) {
    const attrs = { name, ...opts };
    const field = el(opts.type === 'textarea' ? 'textarea' : 'input', attrs);
    if (opts.type === 'textarea') field.value = opts.value || '';
    return el('label', {}, label, field);
  }
  function select(name,label,choices,current,change) {
    const field = el('select', { name, ...(change && { onchange:change }) }, choices.map(option => {
      const [value, text] = Array.isArray(option) ? option : [option,option];
      return el('option', { value, selected:value === current }, text);
    }));
    return el('label', {}, label, field);
  }
  const data = form => Object.fromEntries(new FormData(form));
  const amount = (name,label,value = 0) => input(name,label,{ type:'number', min:0, max:1e9, step:'.01', value, required:true });
  function form(fields, submit, label = 'Save') {
    const node = el('form', { class:'stack', onsubmit:event => { event.preventDefault(); void action(() => submit(data(node),node)); } },
      el('div',{ class:'grid' },fields),el('div',{},el('button',{ class:'primary', type:'submit' },label)));
    return node;
  }
  function table(headers, rows, extra = '') {
    return el('div',{ class:'table-scroll', tabindex:0, role:'region', 'aria-label': headers.join(', ') },
      el('table',{ class:extra },el('thead',{},el('tr',{},headers.map(label=>el('th',{ scope:'col' },label)))),
        el('tbody',{},rows.map(row=>el('tr',{},row.map(cell=>el('td',{},cell)))))));
  }
  function notice(message, error = false) {
    status.textContent = message;
    status.className = error ? 'status-error' : '';
  }
  async function action(fn) {
    if (busy) return;
    busy = true;
    content.setAttribute('inert','');
    notice('');
    try { await fn(); }
    catch (error) { notice(error.message || 'Could not complete the request.', true); }
    finally { busy = false; content.removeAttribute('inert'); }
  }
  async function request(path, method = 'GET', body, key) {
    const headers = {};
    if (token && !key) headers.Authorization = 'Bearer ' + token;
    if (key) headers['X-Planner-Link'] = key;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch('/event-planner' + path,{ method, headers, ...(body && { body:JSON.stringify(body) }), cache:'no-store' });
    let result;
    try { result = await response.json(); } catch { throw new Error('Planner service is unavailable.'); }
    if (!response.ok) throw new Error(Array.isArray(result.message) ? result.message.join(' ') : result.message || 'Could not load planner.');
    return result;
  }
  async function load(id) {
    plan = await (shared ? request('/shared/' + shareId,'GET',undefined,linkKey) : request('/owned/' + id));
    guestEdit = null; expenseEdit = null;
    render();
  }
  async function save(update, message = 'Saved.') {
    const payload = { revision:plan.revision, ...update };
    const outcome = shared ? await request('/shared/' + shareId,'PATCH',payload,linkKey) : await request('/owned/' + plan._id,'PATCH',payload);
    plan = outcome; guestEdit = null; expenseEdit = null;
    render(); notice(message);
  }
  async function list() {
    const { plans, orders } = await request('');
    title.textContent = 'Event Planner';
    const owned = new Set(plans.map(item => item.orderId));
    const open = item => button(item.event.name,() => action(() => load(item._id)));
    const orderButtons = orders.filter(item => !owned.has(item._id)).map(order => button(order.eventName,() => action(async () => {
      const created = await request('', 'POST', { orderId:order._id });
      tab = 'Guests'; await load(created._id);
    })));
    content.replaceChildren(...[
      panel(section('Your event plans'), plans.length ? toolbar(plans.map(open)) : info('Create a plan or start from an event you booked.')),
      orderButtons.length ? panel(section('Start from a booking'),toolbar(orderButtons)) : null,
      panel(section('Create an event plan'),form(eventInputs({ currency:'PKR' }),async values => {
        const created = await request('', 'POST', values);
        tab = 'Guests'; await load(created._id);
      },'Create plan')),
    ].filter(Boolean));
  }
  function eventInputs(event, locked = false) {
    return [
      input('name','Event name',{ value:event.name, maxlength:120, required:true }),
      input('date','Date',{ type:'date',value:event.date }),
      input('time','Time',{ type:'time',value:/^\d\d:\d\d$/.test(event.time || '') ? event.time : undefined }),
      input('venue','Venue',{ value:event.venue,maxlength:200 }),
      locked ? input('currency','Currency',{ value:event.currency,readonly:true }) : select('currency','Currency',['PKR','USD'],event.currency),
    ];
  }
  function render() {
    if (shared) {
      title.textContent = plan.name;
      content.replaceChildren(panel(section('Guest List'), info(plan.role === 'editor' ? 'Editor access' : 'View-only access'), guestView(plan.role === 'editor')));
      return;
    }
    title.textContent = plan.event.name;
    const tabs = ['Guests','Budget','Invitations','Checklist'];
    content.replaceChildren(
      toolbar(button('All events',() => action(list)),button('Reload',() => action(() => load(plan._id)))),
      el('nav',{ class:'tabs',role:'tablist','aria-label':'Planner' },tabs.map(item=>button(item,() => { tab=item;render(); },{ role:'tab','aria-selected':item === tab ? 'true':'false' }))),
      el('section',{ role:'tabpanel','aria-label':tab },
        tab === 'Guests' ? guestView(true) : tab === 'Budget' ? budgetView() : tab === 'Invitations' ? inviteView() : checklistView()),
    );
  }
  function stats(values) {
    return el('div',{ class:'stats' },values.map(([label,value])=>el('div',{ class:'stat' },el('strong',{},String(value)),el('small',{},label))));
  }
  function guestView(writable) {
    const columns = ['Name','Contact number','Email','Group / Side','RSVP','Notes'];
    const rows = guests => guests.map(g=>[g.name,g.phone,g.email,g.group,g.status,g.notes]);
    const results = el('div');
    const filter = () => {
      const find = guestQuery.toLocaleLowerCase().trim();
      const entries = plan.guests.filter(g => (!guestGroup || g.group === guestGroup) && (!guestStatus || g.status === guestStatus) &&
        (!find || [g.name,g.phone,g.email].some(value => value.toLocaleLowerCase().includes(find))));
      results.replaceChildren(...(entries.length ? [table([...columns,...(writable ? ['Actions'] : [])], rows(entries).map((row,i)=>writable ? [...row,
        toolbar(button('Edit',()=>{guestEdit=entries[i];render();}),button('Delete',()=>{if(confirm('Remove this guest and revoke their invitation?'))void action(()=>save({guests:plan.guests.filter(g=>g.id!==entries[i].id)}));},{ class:'danger' }))] : row),'guest-table')] : [info('No guests match the current filters.')]));
    };
    const controls = el('div',{class:'grid'},
      input('search','Search guests',{ type:'search',value:guestQuery,oninput:event=>{guestQuery=event.target.value;filter();} }),
      select('filterGroup','Group / Side',[['','All groups'],...groups],guestGroup,event=>{guestGroup=event.target.value;filter();}),
      select('filterStatus','RSVP',[['','All statuses'],...rsvps],guestStatus,event=>{guestStatus=event.target.value;filter();}));
    const exportButtons=toolbar(
      button('Export Excel',()=>action(()=>download(plannerWorkbook.excel([columns,...rows(plan.guests)]),'guest-list.xlsx'))),
      button('Export PDF',()=>action(()=>pdf('Guest List', table(columns,rows(plan.guests)).outerHTML))),
    );
    const editor = guestEdit;
    const editForm = editor ? panel(section(editor.id ? 'Edit guest':'Add guest'),form([
      input('name','Name',{value:editor.name,maxlength:100,required:true}),
      input('phone','Contact number',{type:'tel',value:editor.phone,maxlength:40}),
      input('email','Email (optional)',{type:'email',value:editor.email,maxlength:160}),
      select('group','Group / Side',groups,editor.group || 'Family'),
      select('status','RSVP status',rsvps,editor.status || 'Pending'),
      input('notes','Notes (optional)',{type:'textarea',value:editor.notes,maxlength:500}),
    ],values=>save({guests:editor.id ? plan.guests.map(g=>g.id===editor.id ? {id:g.id,...values}:g) : [...plan.guests,{id:id(),...values}]})),
      button('Cancel',()=>{guestEdit=null;render();})) : null;
    const importer = el('label',{},'Import Excel (.xlsx) or CSV',el('input',{type:'file',accept:'.xlsx,.csv,.tsv',onchange:event=>{
      const file=event.target.files[0]; if(!file)return;
      void action(async()=>{
        const [head,...imported]=await plannerWorkbook.importFile(file);
        if(!head)throw new Error('The spreadsheet is empty.');
        const names=head.map(value=>String(value || '').toLowerCase().trim());
        const nameIndex=names.indexOf('name');
        if(nameIndex<0)throw new Error('The first row must include a Name column.');
        const get=(row,aliases)=>String(row[names.findIndex(column=>aliases.includes(column))]??'').trim();
        const entries=imported.filter(row=>String(row[nameIndex]??'').trim()).map(row=>{
          const group=get(row,['group','side','group / side','group/side']);
          const state=get(row,['rsvp','status','rsvp status']);
          return {id:id(),name:String(row[nameIndex]).trim(),phone:get(row,['contact','phone','contact number']),email:get(row,['email']),
            group:groups.find(item=>item.toLowerCase()===group.toLowerCase())||'Other',
            status:rsvps.find(item=>item.toLowerCase()===state.toLowerCase())||'Pending',notes:get(row,['notes'])};
        });
        if(!entries.length)throw new Error('No guest names were found.');
        if(plan.guests.length+entries.length>1000)throw new Error('A list supports up to 1,000 guests.');
        await save({guests:[...plan.guests,...entries]}, entries.length+' guests imported.');
      });
    }}));
    filter();
    return el('div',{},
      stats([['Invited',plan.guests.length],...rsvps.map(state=>[state,plan.guests.filter(g=>g.status===state).length])]),
      panel(controls,writable ? toolbar(button('Add guest',()=>{guestEdit={};render();},{class:'primary'}),importer):null,results,exportButtons),
      editForm,
      !shared ? shareView() : null,
    );
  }
  function shareView() {
    return panel(section('Share Guest List'),info('Anyone with an active link can read guest contacts and notes. Editor links also allow changes. You can revoke either link.'),
      ['viewer','editor'].map(role=>toolbar(
        el('strong',{},role==='viewer'?'Viewer · view-only':'Editor · can edit'),
        button(plan.share[role]?'Share active link':'Create link',()=>action(async()=>{
          if(!plan.share[role]){
            plan=await request('/owned/'+plan._id+'/share','POST',{role,revision:plan.revision});render();
          }
          await shareLink('WEncia guest list',link(role));
        })),
        plan.share[role]?button('Revoke',()=>action(async()=>{
          plan=await request('/owned/'+plan._id+'/share','POST',{role,revoke:true,revision:plan.revision});render();notice('Link revoked.');
        })):null,
      )),
    );
  }
  function budgetView() {
    const expenses=plan.expenses;
    const total=key=>expenses.reduce((sum,row)=>sum+row[key],0);
    const actual=total('actual'), paid=total('paid');
    const editor=expenseEdit;
    return el('div',{},
      panel(section('Budget overview'),stats([['Budget',format(plan.budget)],['Estimated',format(total('estimate'))],
        ['Actual cost',format(actual)],['Paid',format(paid)],['Unpaid',format(actual-paid)],['Budget left',format(plan.budget-actual)]]),
        el('progress',{value:Math.min(actual,plan.budget),max:plan.budget || 1,'aria-label':'Actual cost against total budget'}),
        actual>plan.budget && plan.budget>0 ? el('p',{class:'warning'},'Over budget by '+format(actual-plan.budget)):null,
        form([amount('budget','Total budget',plan.budget)],values=>save({budget:Number(values.budget)}),'Save budget')),
      panel(section('Categories'),table(['Category','Limit','Estimated','Actual','Status'],categories.map(category=>{
        const limit=plan.limits[category]||0, items=expenses.filter(row=>row.category===category);
        const subtotal=key=>items.reduce((sum,row)=>sum+row[key],0);
        return [category,format(limit),format(subtotal('estimate')),format(subtotal('actual')),
          limit>0&&subtotal('actual')>limit?el('strong',{class:'warning'},'Over budget'):''];
      })),form([select('category','Category',categories,categories[0]),amount('limit','Limit (0 removes it)')],values=>
        save({limits:{...plan.limits,[values.category]:Number(values.limit)}}),'Save category limit')),
      panel(section('Vendor payments'),toolbar(button('Add expense',()=>{expenseEdit={};render();},{class:'primary'})),
        expenses.length?table(['Category','Vendor','Estimated','Actual','Paid','Remaining','Due date','Actions'],expenses.map(row=>[
          row.category,row.vendor,format(row.estimate),format(row.actual),format(row.paid),format(row.actual-row.paid),
          row.due+(row.remind&&row.due?' · reminder on':''),
          toolbar(button('Edit',()=>{expenseEdit=row;render();}),button('Delete',()=>{if(confirm('Remove this expense?'))void action(()=>save({expenses:expenses.filter(item=>item.id!==row.id)}));},{class:'danger'}))
        ]),'expense-table'):info('Add an expense to track advances, balances and due dates.')),
      editor?panel(section(editor.id?'Edit expense':'Add expense'),form([
        select('category','Category',categories,editor.category || categories[0]),
        input('vendor','Vendor',{value:editor.vendor,maxlength:120}),
        amount('estimate','Estimated cost',editor.estimate),amount('actual','Actual cost',editor.actual),amount('paid','Paid',editor.paid),
        input('due','Payment due date',{type:'date',value:editor.due}),
        input('remind','Remind me near the due date',{type:'checkbox',checked:editor.remind}),
      ],values=>{
        const entry={...values,id:editor.id||id(),estimate:Number(values.estimate),actual:Number(values.actual),paid:Number(values.paid),remind:values.remind==='on'};
        return save({expenses:editor.id?expenses.map(row=>row.id===editor.id?entry:row):[...expenses,entry]});
      }),button('Cancel',()=>{expenseEdit=null;render();})):null,
    );
  }
  const urdu = {
    Shaadi:'شادی', Mehndi:'مہندی', Barat:'بارات', Walima:'ولیمہ',
    Birthday:'سالگرہ', Engagement:'منگنی', Corporate:'کاروباری تقریب',
  };
  function cardText(event, card, guest = '') {
    const ur = card.language === 'ur';
    return {
      heading: ur ? 'آپ مدعو ہیں' : 'You’re invited',
      type: ur ? urdu[card.template] : card.template,
      name: event.name,
      text: [guest && (ur ? 'برائے ' : 'For ') + guest, card.host && (ur ? 'میزبان: ' : 'Hosted by ') + card.host,
        [event.date,event.time].filter(Boolean).join(' · '),event.venue,card.message].filter(Boolean),
    };
  }
  function cardPreview(event, card, guest) {
    const copy=cardText(event, card, guest);
    return el('div',{class:'invite-card',dir:card.language==='ur'?'rtl':'ltr',lang:card.language,style:'--card:'+card.color+';font-family:'+card.font},
      card.photo?el('img',{src:card.photo,alt:''}):null,
      el('small',{},copy.type),el('p',{},copy.heading),el('h2',{},copy.name),
      el('div',{class:'card-details'},copy.text.map(line=>el('p',{},line))),
    );
  }
  async function readPhoto(file) {
    if (!file || file.size>15_000_000 || !file.type.startsWith('image/')) throw new Error('Choose an image under 15 MB.');
    const src=URL.createObjectURL(file);
    try {
      const image=new Image(); image.src=src; await image.decode();
      const scale=Math.min(1,600/Math.max(image.width,image.height)), canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*scale)); canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff9ef';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',.75);
    } finally { URL.revokeObjectURL(src); }
  }
  function inviteView() {
    const card=plan.card, event=plan.event;
    const invites=plan.guests.filter(g=>g.invite);
    const formFields=[
      input('host','Host name',{value:card.host,maxlength:100}),
      select('template','Template',templates,card.template,e=>{
        document.querySelector('#card-color').value=accents[templates.indexOf(e.target.value)];
      }),
      select('language','Language',[['en','English'],['ur','Urdu']],card.language),
      select('font','Font',[['serif','Elegant'],['sans-serif','Modern']],card.font),
      input('color','Accent color',{id:'card-color',type:'color',value:card.color}),
      input('message','Message (optional)',{type:'textarea',maxlength:400,value:card.message}),
      input('photo','Cover photo',{type:'file',accept:'image/*'}),
      input('removePhoto','Remove current photo',{type:'checkbox'}),
    ];
    return el('div',{},
      panel(section('Event details'),form(eventInputs(event,Boolean(plan.orderId)),values=>save({event:values}))),
      panel(section('Invitation design'),form(formFields,async(values,formNode)=>{
        const file=formNode.elements.photo.files[0];
        const photo=file?await readPhoto(file):values.removePhoto?'':card.photo;
        const {host,template,language,color,font,message}=values;
        await save({card:{host,template,language,color,font,message,photo}});
      },'Save card')),
      panel(section('Card preview'),cardPreview(event,card),
        toolbar(button('Download image',()=>action(async()=>download(await cardImage(event,card),'invitation.png'))),
          button('Download PDF',()=>action(()=>pdf('Invitation',cardPreview(event,card).outerHTML))),
          button('Share on WhatsApp',()=>action(async()=>download(await cardImage(event,card),'invitation.png',true))))),
      panel(section('Personalized invitations'),info('Each guest gets a unique RSVP link. Only the guest name and card details are visible through it.'),
        plan.guests.length?toolbar(
          button('Generate all links',()=>action(()=>generateInvites(plan.guests.map(g=>g.id)))),
          invites.length?button('Export invitation links',()=>action(()=>download(plannerWorkbook.excel([['Name','Invitation link'],...invites.map(g=>[g.name,invitationUrl(g)])]),'invitations.xlsx'))):null,
          button('Download all personalized cards',()=>action(async()=>{
            if(plan.guests.length>100)throw new Error('Bulk image export supports up to 100 guests per event.');
            const cards={};
            for(const [i,guest] of plan.guests.entries()){
              const png=await cardImage(event,card,guest.name);
              cards['invitation-'+(i+1)+'.png']=new Uint8Array(await png.arrayBuffer());
            }
            await download(plannerWorkbook.zip(cards,'application/zip'),'personalized-invitations.zip');
          }))):info('Add guests to generate personalized invitations.'),
        plan.guests.map(guest=>el('div',{class:'list-row'},el('div',{},el('strong',{},guest.name),el('p',{class:'muted'},guest.status)),
          toolbar(button('WhatsApp invite',()=>action(async()=>{
            const updated=guest.invite?guest:(await generateInvites([guest.id])).guests.find(g=>g.id===guest.id);
            await shareLink(event.name,invitationUrl(updated),true);
          })),button('Image',()=>action(async()=>download(await cardImage(event,card,guest.name),'invitation.png')))))),
      ),
    );
  }
  async function generateInvites(guestIds) {
    plan=await request('/owned/'+plan._id+'/invitations','POST',{guestIds,revision:plan.revision});
    render();notice('Invitation links are ready.');
    return plan;
  }
  function checklistView() {
    const ordered=[...plan.tasks].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
    return el('div',{},
      panel(section('Event checklist'),form([
        input('title','Task',{maxlength:120,required:true}),input('date','Due date',{type:'date'}),
      ],values=>save({tasks:[...plan.tasks,{...values,id:id(),done:false}]}),'Add task'),
        ordered.length?ordered.map(task=>el('div',{class:'list-row'},
          el('label',{},el('input',{type:'checkbox',checked:task.done,onchange:e=>void action(()=>save({tasks:plan.tasks.map(item=>item.id===task.id?{...item,done:e.target.checked}:item)}))}),
            el('span',{},task.title,task.date?el('small',{},' · '+task.date):null)),
          button('Remove',()=>action(()=>save({tasks:plan.tasks.filter(item=>item.id!==task.id)})),{class:'danger'}))):info('Add a task to start your timeline.'),
      ),
      panel(section('Vendor directory'),info('Explore caterers, decorators, photographers and other event vendors.'),
        button('Browse vendors',()=>send({type:'vendors'}),{class:'primary'})),
    );
  }

  function wrap(ctx,text,width) {
    const lines=[];
    let line='';
    for(const word of text.split(/\s+/)) {
      const candidate=line?line+' '+word:word;
      if(line&&ctx.measureText(candidate).width>width){lines.push(line);line=word;}
      else line=candidate;
    }
    if(line)lines.push(line);
    return lines;
  }
  async function cardImage(event,card,guest) {
    const copy=cardText(event,card,guest), canvas=document.createElement('canvas');
    canvas.width=720;canvas.height=880;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff9ef';ctx.fillRect(0,0,720,880);
    ctx.strokeStyle=card.color;ctx.lineWidth=8;ctx.strokeRect(19,19,682,842);
    ctx.textAlign='center';ctx.direction=card.language==='ur'?'rtl':'ltr';
    let y=98;
    if(card.photo) {
      const photo=new Image();photo.src=card.photo;await photo.decode();
      const scale=Math.min(530/photo.width,220/photo.height);
      ctx.drawImage(photo,(720-photo.width*scale)/2,68,photo.width*scale,photo.height*scale);
      y=320;
    }
    ctx.fillStyle=card.color;
    ctx.font='25px '+card.font;ctx.fillText(copy.type,360,y,570);
    ctx.font='34px '+card.font;ctx.fillText(copy.heading,360,y+51,570);
    ctx.font='bold 50px '+card.font;
    const nameLines=wrap(ctx,copy.name,570);
    nameLines.forEach((line,i)=>ctx.fillText(line,360,y+123+54*i,570));
    ctx.font='27px '+card.font;ctx.fillStyle='#321528';
    const lines=copy.text.flatMap(line=>wrap(ctx,line,570));
    const start=y+123+nameLines.length*54+14;
    const lineHeight=Math.min(38,(824-start)/Math.max(1,lines.length-1));
    const fontSize=Math.max(14,Math.min(27,lineHeight-3));
    ctx.font=fontSize+'px '+card.font;
    lines.forEach((line,i)=>ctx.fillText(line,360,start+i*lineHeight,570));
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not create the invitation image.')),'image/png'));
  }
  function send(message) {
    if(bridge())bridge().postMessage(JSON.stringify(message));
    else if(window.parent!==window) window.parent.postMessage({wenciaPlanner:message},'*');
  }
  function encoded(blob) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob);
    });
  }
  async function download(blob,name,share=false) {
    if(bridge()) {
      if(blob.size>15_000_000)throw new Error('The export is too large. Download smaller batches.');
      send({type:'file',name,mime:blob.type,data:await encoded(blob)});
      return;
    }
    const file=new File([blob],name,{type:blob.type});
    if(share&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return;}
    const address=URL.createObjectURL(blob);
    const anchor=el('a',{href:address,download:name});
    document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(address),1000);
  }
  async function pdf(name,markup) {
    const style='<style>body{font:14px Arial;color:#321528;padding:24px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}.invite-card{text-align:center;background:#fff9ef;padding:36px}.invite-card img{max-height:200px;max-width:100%}</style>';
    const html='<!doctype html><meta charset="utf-8"><title>'+plannerWorkbook.xml(name)+'</title>'+style+markup;
    if(bridge()){send({type:'pdf',name,html});return;}
    const frame=el('iframe',{title:'Print '+name,style:'position:absolute;width:1px;height:1px;left:-9999px'});
    frame.addEventListener('load',()=>{frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);},{once:true});
    frame.srcdoc=html;document.body.append(frame);
  }
  async function shareLink(label,address,whatsapp=false) {
    if(whatsapp) {
      if(bridge()||window.parent!==window){send({type:'whatsapp',text:label+'\n'+address});return;}
      window.open('https://wa.me/?text='+encodeURIComponent(label+'\n'+address),'_blank','noopener,noreferrer');return;
    }
    if(bridge()){send({type:'share',text:label+'\n'+address});return;}
    if(navigator.share){try{await navigator.share({title:label,url:address});return;}catch(error){if(error.name==='AbortError')return;}}
    content.prepend(panel(input('link','Share link',{value:address,readonly:true})));
    notice('Copy the link from the field above.');
  }
  async function publicInvite() {
    const current=await request('/invitation','GET',undefined,inviteKey);
    title.textContent='Invitation';
    const buttons=rsvps.filter(state=>state!=='Pending').map(state=>button(
      state==='Confirmed'?(current.card.language==='ur'?'میں آؤں گا / گی':'I’m coming'):(current.card.language==='ur'?'میں نہیں آ سکوں گا / گی':'I can’t attend'),
      ()=>action(async()=>{
        await request('/invitation','POST',{status:state},inviteKey);
        await publicInvite();notice('Your RSVP was saved.');
      }),{class:state==='Confirmed'?'primary':undefined}));
    content.replaceChildren(cardPreview(current.event,current.card,current.guest),
      toolbar(buttons),info(current.card.language==='ur'?
        'آپ کا جواب: '+({Confirmed:'تصدیق شدہ',Declined:'معذرت',Pending:'انتظار میں'}[current.status]):
        'Your RSVP: '+current.status));
  }

  window.startWenciaPlanner = value => {
    if(shared||inviteKey||typeof value!=='string')return;
    token=value;
    if(initialised)return;
    initialised=true;
    void action(list);
  };
  window.addEventListener('message',event=>{
    if(event.source===window.parent&&event.data?.wenciaPlannerSession) window.startWenciaPlanner(event.data.wenciaPlannerSession);
  });
  document.addEventListener('message',event=>{
    try { window.startWenciaPlanner(JSON.parse(event.data).wenciaPlannerSession); } catch { /* Ignore other bridge messages. */ }
  });
  if(inviteKey)void action(publicInvite);
  else if(shared)void action(()=>load(shareId));
  else {
    content.replaceChildren(info('Open Planner in the WEncia app to manage your events.'));
    if(bridge())send({type:'ready'});
    else if(window.parent!==window)send({type:'ready'});
  }
})();
