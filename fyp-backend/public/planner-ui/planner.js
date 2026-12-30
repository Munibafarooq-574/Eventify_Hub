(() => {
  const groups = ['Family', 'Friends', 'Colleagues', 'Dulha side', 'Dulhan side', 'Other'];
  const rsvps = ['Pending', 'Confirmed', 'Declined'];
  const invitationStates = ['Pending', 'Sent', 'Confirmed', 'Declined'];
  // Sent is independent of the one-time RSVP response.
  const invitationStatus = guest => guest.status==='Pending'&&guest.invitationSentAt?'Sent':guest.status;
  const canMarkSent = guest => Boolean(guest?.invite&&invitationStatus(guest)==='Pending');
  const categories = ['Venue', 'Catering', 'Decor', 'Photography', 'Dress', 'Makeup', 'Cards', 'Transport', 'Other'];
  const title = document.querySelector('#title'), status = document.querySelector('#status'), content = document.querySelector('#content');
  const bridge = () => window.ReactNativeWebView;
  const fragment = location.hash.slice(1);
  const shortKind = /^\/p\/([vei])$/.exec(location.pathname)?.[1];
  const params = new URLSearchParams(fragment);
  const shortList = shortKind==='v'||shortKind==='e' ? /^([a-f0-9]{24})\.([A-Za-z0-9_-]{32})$/i.exec(fragment) : null;
  const shortInvite = shortKind==='i' && /^[A-Za-z0-9_-]{32}$/.test(fragment) ? fragment : null;
  const shareId = shortKind ? shortList?.[1] : params.get('list');
  const linkKey = shortKind ? shortList?.[2] : params.get('key');
  const inviteKey = shortKind ? shortInvite : params.get('invite');
  const shared = Boolean(shareId && linkKey);
  let token = '', plan = null, tab = 'Home', busy = false, guestEdit = null, expenseEdit = null;
  let guestQuery = '', guestGroup = '', guestStatus = '', initialised = false;
  let guestSelecting = false, guestShareOpen = false, invitationQuery = '', previewState = null;
  const guestSelected = new Set();
  const sendDesignByEvent = new Map();

  let sharePanelRole = '', eventOptions = [], creating = false, taskEdit = null, taskFilter = 'All';
  const tiles = [
    ['Guests','Guest List','Guests & RSVPs','M4 20v-3a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v3m1-8a4 4 0 0 1 4 4m-7-9a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z'],
    ['Invitations','Invitation Cards','Design your invite','M3 5h18v14H3Zm0 1 9 7 9-7'],
    ['Budget','Budget','Spending & payments','M3 5h18v14H3Zm18 5h-6v4h6m-4-2h.01'],
    ['Checklist','Checklist','Stay organized','M6 4h12v17H6Zm3 0V2h6v2m-6 8 2 2 4-4'],
    ['Vendors','Vendors','Browse services','M3 10h18l-2-5H5Zm2 0v10h14V10m-9 10v-6h4v6'],
    ['Details','Event Details','Date, time & venue','M3 6h18v15H3Zm4-4v8m10-8v8M3 12h18'],
  ];
  function tileIcon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const shape = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    shape.setAttribute('d',path);
    svg.append(shape);
    return el('span',{class:'glyph'},svg);
  }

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
  const menuIcon = (label, fn) => button('⋯',fn,{class:'planner-more-button','aria-label':label,'aria-haspopup':'dialog'});
  function actionSheet(heading, items, description = '') {
    document.querySelector('.planner-action-sheet[open]')?.close();
    const trigger=document.activeElement;
    const sheet=el('dialog',{class:'planner-action-sheet','aria-label':heading});
    const close=()=>sheet.close();
    sheet.append(el('div',{class:'planner-sheet-handle','aria-hidden':'true'}),
      el('div',{class:'planner-sheet-heading'},el('div',{},el('h2',{},heading),description?el('small',{},description):null),
        button('×',close,{class:'planner-more-button','aria-label':'Close menu'})),
      el('div',{class:'planner-sheet-items'},items.filter(Boolean).map(item=>
        button(item.label,()=>{close();item.run();},{class:'planner-sheet-item'+(item.danger?' danger':'')}))));
    sheet.addEventListener('click',e=>{if(e.target===sheet)close();});
    sheet.addEventListener('close',()=>{sheet.remove();if(!document.querySelector('.planner-action-sheet[open]')&&trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
    document.body.append(sheet);sheet.showModal();
    return sheet;
  }
  let toastTimer;
  function shareFeedback(message, error=false, pending=false) {
    let toast=document.querySelector('.planner-share-feedback');
    if(!toast){toast=el('div',{class:'planner-share-feedback',role:'status','aria-live':'polite'});document.body.append(toast);}
    toast.textContent=message;toast.classList.toggle('is-error',error);
    clearTimeout(toastTimer);if(!pending)toastTimer=setTimeout(()=>toast.remove(),error?7000:4500);
  }
  const panel = (...children) => el('div', { class:'panel' }, ...children);
  const toolbar = (...children) => el('div', { class:'toolbar' }, ...children);
  const section = text => el('h2', {}, text);
  const info = text => el('p', { class:'muted' }, text);
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
  const format = amount => new Intl.NumberFormat('en', { style:'currency', currency:plan.event.currency }).format(amount);
  // Access keys stay in fragments, never in HTTP requests to the preview page.
  // The path selects metadata only; the API still decides actual viewer/editor permissions.
  const url = args => location.origin + '/public/planner-ui/index.html#' + new URLSearchParams(args);
  const validKey = key => typeof key==='string' && /^[A-Za-z0-9_-]{32}$/.test(key);
  const link = role => /^[a-f0-9]{24}$/i.test(plan._id) && validKey(plan.share[role])
    ? location.origin+'/p/'+(role==='viewer'?'v':'e')+'#'+plan._id+'.'+plan.share[role]
    : url({ list:plan._id, key:plan.share[role] });
  const invitationUrl = guest => validKey(guest.invite)
    ? location.origin+'/p/i#'+guest.invite : url({ invite:guest.invite });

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
  function normalizedGuestPhone(value) {
    const raw=String(value || '');
    const compact=raw.replace(/[\s().-]/g,'');
    if (/^(?:0|\+?92)3\d{9}$/.test(compact)) return '0'+compact.slice(-10);
    const us=raw.normalize('NFKC').replace(/[\s\p{Cf}\p{Dash_Punctuation}().]/gu,'');
    if (/^(?:\+?1)?[2-9]\d{2}[2-9]\d{6}$/.test(us)) return '+1'+us.slice(-10);
    return '';
  }
  function contactField(value, legacy = false) {
    const field=el('input',{name:'phone',type:'tel',autocomplete:'tel',maxlength:40,
      value:value||'',placeholder:'Enter phone number',required:!legacy});
    function validate() {
      const unchanged=legacy&&field.value.trim()===String(value||'');
      field.setCustomValidity(unchanged||normalizedGuestPhone(field.value)?'':'Enter a valid phone number.');
    }
    field.addEventListener('input',validate);
    field.addEventListener('change',validate);
    field.addEventListener('blur',validate);
    return el('label',{},'Contact number',field);
  }
  function guestDialNumber(value) {
    const phone=normalizedGuestPhone(value);
    return phone.startsWith('+1')?phone:phone?'+92'+phone.slice(1):'';
  }
  function guestCallControl(guest) {
    const phone=guestDialNumber(guest.phone);
    if(!phone)return null;
    return el('a',{class:'guest-call',href:'tel:'+phone,'aria-label':'Call '+guest.name,title:'Call '+guest.name,
      onclick:event=>{if(bridge()){event.preventDefault();send({type:'call-guest',phone});}}},
      tileIcon('M22 16.9v3a2 2 0 0 1-2.2 2A18 18 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7l.6 3a2 2 0 0 1-.6 2.1L8.8 11a15 15 0 0 0 4.2 4.2l1.2-1.3a2 2 0 0 1 2.1-.6l3 .6a2 2 0 0 1 2.7 3Z'));
  }
  const data = form => Object.fromEntries(new FormData(form));
  const amount = (name,label,value = 0) => input(name,label,{ type:'number', min:0, max:1e9, step:'.01', value, required:true });
  function displayTime(value = '') {
    const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(value.trim());
    if (!match) return value;
    const hour = Number(match[1]);
    return (hour % 12 || 12) + ':' + match[2] + ' ' + (match[3]?.toUpperCase() || (hour >= 12 ? 'PM' : 'AM'));
  }
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  function today() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})
      .formatToParts(new Date()).map(({type,value})=>[type,value]));
    return [parts.year,parts.month,parts.day].join('-');
  }
  function timePicker(value) {
    const stored = el('input',{type:'hidden',name:'time',value:value || ''});
    const trigger = button(displayTime(value) || 'Select time',()=>{
      const [,hour='2',minute='00',period='PM'] = /^(\d+):(\d+) (AM|PM)$/.exec(displayTime(stored.value)) || [];
      const padded = n=>String(n).padStart(2,'0');
      const dialog = el('dialog',{'aria-label':'Select event time'},
        section('Select time'),
        el('div',{class:'clock-options'},
          select('hour','Hour',Array.from({length:12},(_,i)=>String(i+1)),hour),
          select('minute','Minute',Array.from({length:60},(_,i)=>padded(i)),minute),
          select('period','AM or PM',['AM','PM'],period)),
        el('div',{class:'form-actions'},
          button('Set time',()=>{
            const [h,m,p] = [...dialog.querySelectorAll('select')].map(field=>field.value);
            stored.value = h+':'+m+' '+p;
            trigger.querySelector('.time-label').textContent = stored.value;
            stored.dispatchEvent(new Event('change',{bubbles:true}));
            dialog.close();
          },{class:'primary'}),
          button('Cancel',()=>dialog.close())));
      dialog.addEventListener('close',()=>{dialog.remove();trigger.focus();},{once:true});
      document.body.append(dialog);
      dialog.showModal();
    },{class:'time-trigger','aria-label':'Time','aria-haspopup':'dialog'});
    trigger.replaceChildren(el('span',{class:'time-label'},displayTime(value) || 'Select time'),
      tileIcon('M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-16v6l4 2'));
    return el('div',{class:'time-field'},el('span',{},'Time'),trigger,stored);
  }
  function eventData(values) {
    return { ...values, timeZone, totalGuests:values.totalGuests === '' ? null : Number(values.totalGuests) };
  }
  function form(fields, submit, label = 'Save', cancel) {
    const submitButton = el('button',{class:'primary',type:'submit'},label);
    const node = el('form', { class:'stack', onsubmit:event => {
      event.preventDefault();
      if (!submitButton.disabled) void action(() => submit(data(node),node));
    } },el('div',{class:'grid'},fields),
    el('div',{class:cancel?'form-actions':undefined},submitButton,cancel));
    if (label === 'Create plan') {
      const update = () => {
        const values = data(node);
        const date = node.elements.date;
        date.min = today();
        submitButton.disabled = !node.checkValidity() ||
          ['name','date','time','venue','totalGuests','currency'].some(key=>!values[key]?.trim());
      };
      node.addEventListener('input',update);
      node.addEventListener('change',update);
      node.addEventListener('focusin',update);
      update();
    }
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
    if (error && message) status.scrollIntoView({block:'nearest'});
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
  async function request(path, method = 'GET', body, key, signal) {
    const headers = {};
    if (token && !key) headers.Authorization = 'Bearer ' + token;
    if (key) headers['X-Planner-Link'] = key;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch('/event-planner' + path,{ method, headers, ...(body && { body:JSON.stringify(body) }), cache:'no-store', signal });
    let result;
    try { result = await response.json(); } catch { throw new Error('Planner service is unavailable.'); }
    if (!response.ok) { const error=new Error(Array.isArray(result.message) ? result.message.join(' ') : result.message || 'Could not load planner.'); error.statusCode=response.status; error.code=result.code||result.message?.code; throw error; }
    return result;
  }
  function showPlan(next) {
    if (plan?._id !== next?._id) {
      guestSelected.clear(); guestSelecting=false; guestShareOpen=false; invitationQuery=''; previewState=null;
    }
    plan = next;
    guestEdit = null; expenseEdit = null; taskEdit = null;
    render();
  }
  async function load(id) {
    showPlan(await (shared ? request('/shared/' + shareId,'GET',undefined,linkKey) : request('/owned/' + id)));
  }
  function showCreatedPlan(created, bookingId) {
    // POST returns the saved planner. Reuse it instead of starting another load
    // that might fail after the event was already created.
    eventOptions = [{id:created._id,name:created.event.name},...eventOptions.filter(item=>
      item.id!==created._id && (!bookingId || item.id!==bookingId))];
    creating = false;
    showPlan(created);
  }
  async function save(update, message = 'Saved.') {
    const payload = { revision:plan.revision, ...update };
    const outcome = shared ? await request('/shared/' + shareId,'PATCH',payload,linkKey) : await request('/owned/' + plan._id,'PATCH',payload);
    plan = outcome;
    const option = eventOptions.find(item=>item.id===plan._id);
    if(option) option.name=plan.event.name;
    guestEdit = null; expenseEdit = null; taskEdit = null;
    render(); notice(message);
  }
  async function list() {
    const { plans, orders } = await request('');
    const booked = new Set(plans.map(item=>item.orderId));
    eventOptions = [
      ...plans.map(item=>({ id:item._id, name:item.event.name })),
      ...orders.filter(item=>!booked.has(item._id)).map(item=>({ id:item._id, name:item.eventName, booking:true })),
    ];
    if (!plan && plans.length) await load(plans[0]._id);
    else render();
  }
  async function chooseEvent(key) {
    const option = eventOptions.find(item=>item.id===key);
    if (!option) return;
    guestQuery = ''; guestGroup = ''; guestStatus = ''; taskFilter = 'All'; sharePanelRole = '';
    if (!option.booking) {
      const next = await request('/owned/' + option.id);
      creating = false;
      return showPlan(next);
    }
    const created = await request('','POST',{orderId:option.id});
    showCreatedPlan(created,option.id);
  }
  function eventPicker(home = false) {
    return el('div',{class:'event-picker'},
      select('activeEvent','Current event', [['','Select an event'],...eventOptions.map(item=>[item.id,item.name])],
        plan?._id || '',event=>{ const key=event.target.value; event.target.value=plan?._id||''; void action(()=>chooseEvent(key)); }),
      plan && !home ? el('small',{},[plan.event.date,displayTime(plan.event.time)].filter(Boolean).join(' · '),
        plan.event.totalGuests != null ? el('span',{class:'event-total'},'Total guests: '+plan.event.totalGuests) : null) : null);
  }
  function createPanel() {
    return panel(section('Create an event plan'),form(eventInputs({currency:'PKR'},false,true),async values=>{
      const created=await request('','POST',eventData(values));
      showCreatedPlan(created);
    },'Create plan',button('Cancel',()=>{creating=false;render();})));
  }
  function eventInputs(event, locked = false, create = false) {
    return [
      input('name','Event name',{ value:event.name, maxlength:120, required:true }),
      input('date','Date',{ type:'date',value:event.date,required:create,min:!create && event.date && event.date<today()?event.date:today() }),
      timePicker(event.time),
      input('venue','Venue',{ value:event.venue,maxlength:200,required:create }),
      input('totalGuests','Total guests',{ type:'number',min:0,step:1,max:Number.MAX_SAFE_INTEGER,value:event.totalGuests,required:create }),
      locked ? input('currency','Currency',{ value:event.currency,readonly:true }) : select('currency','Currency',['PKR','USD'],event.currency),
    ];
  }
  // Calendar-day arithmetic avoids daylight-saving and midnight rounding errors.
  function calendarDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value
      ? date.valueOf() / 86400000 : null;
  }
  function dashboardDate(value) {
    return calendarDay(value) === null ? '' : new Intl.DateTimeFormat('en-GB',{
      day:'numeric',month:'short',year:'numeric',timeZone:'UTC',
    }).format(new Date(value+'T00:00:00Z'));
  }
  function openTab(key) {
    notice(''); tab=key; creating=false; render(); window.scrollTo(0,0);
    if((key==='Guests'||key==='Invitations') && plan) void action(()=>load(plan._id));
  }
  function eventDetailsForm() {
    return form(eventInputs(plan.event,Boolean(plan.orderId)),values=>save({event:eventData(values)}));
  }
  function dashboard() {
    const newPlanButton = () => button('+ New event',()=>{creating=true;render();
      content.querySelector('.create-event-panel')?.scrollIntoView({block:'nearest'});
    },{class:'new-event-button','aria-expanded':String(creating)});
    const creation = creating ? el('div',{class:'create-event-panel'},createPanel()) : null;
    const switcher = el('div',{class:'dashboard-switcher'},eventPicker(true),newPlanButton());
    if (!plan) return el('div',{class:'planner-home'},switcher,creation,
      el('section',{class:'dashboard-empty'},tileIcon(tiles[5][3]),
        section(eventOptions.length ? 'Choose an event' : 'Plan your next event'),
        info(eventOptions.length ? 'Select a booked event to start planning.' : 'Create an event to organize guests, invitations, budget and tasks.')));
    const event = plan.event;
    const eventDay = calendarDay(event.date), currentDay = calendarDay(today());
    const days = eventDay === null ? null : eventDay-currentDay;
    const tasks = plan.tasks;
    const completed = tasks.filter(task=>task.done).length;
    const progress = tasks.length ? Math.round(completed/tasks.length*100) : null;
    const guestCount = event.totalGuests ?? plan.guests.length;
    const pending = tasks.filter(task=>!task.done);
    const upcoming = [...pending].sort((a,b)=>
      (calendarDay(a.date) === null ? Infinity : calendarDay(a.date)) -
      (calendarDay(b.date) === null ? Infinity : calendarDay(b.date))).slice(0,3);
    const metric = (value,label) => el('div',{class:'dashboard-metric'},el('strong',{},String(value)),el('span',{},label));
    const hero = el('section',{class:'dashboard-hero','aria-label':'Selected event overview'},
      el('p',{class:'dashboard-eyebrow'},days===null?'Your event':days<0?'Past event':days===0?'Today’s event':'Upcoming event'),
      el('h2',{},event.name),
      el('p',{class:'dashboard-event-meta'},[dashboardDate(event.date),displayTime(event.time),event.venue].filter(Boolean).join(' · ') || 'Event details not set'),
      el('div',{class:'dashboard-metrics'},
        metric(days===null?'—':days<0?'Past':days,days===0?'Today':days===null?'Date not set':days<0?'Event date':'Days left'),
        metric(guestCount,event.totalGuests==null?'Guests listed':'Planned guests'),
        metric(progress===null?'—':progress+'%','Tasks done')),
      el('div',{class:'dashboard-progress-label'},el('span',{},'Checklist progress'),el('span',{},completed+' of '+tasks.length+' tasks')),
      el('progress',{value:completed,max:tasks.length||1,'aria-label':'Checklist progress'}));
    const shortcuts = el('nav',{class:'tile-grid','aria-label':'Event planning tools'},tiles.map(([key,label,subtitle,path])=>
      button([tileIcon(path),el('strong',{},label),el('small',{},subtitle)],()=>openTab(key),{class:'tile'})));
    const upcomingPanel = el('section',{class:'dashboard-upcoming'},
      el('div',{class:'section-heading'},section('Upcoming tasks'),el('span',{class:'dashboard-pending'},pending.length+' pending')),
      upcoming.length ? el('ul',{class:'dashboard-task-list'},upcoming.map(task=>{
        const day=calendarDay(task.date);
        const overdue=day!==null && day<currentDay;
        return el('li',{},el('span',{class:'dashboard-task-dot','aria-hidden':'true'}),
          el('span',{class:'dashboard-task-title'},task.title),
          el('span',{class:overdue?'dashboard-task-date overdue':'dashboard-task-date'},
            overdue?'Overdue · '+dashboardDate(task.date):dashboardDate(task.date)||'No due date'));
      })) : info(tasks.length?'All tasks are complete.':'Add tasks to start planning.'),
      button(tasks.length?'View checklist':'Add a task',()=>{
        openTab('Checklist');
        if (!tasks.length) { taskEdit={}; render(); }
      },{class:'dashboard-checklist-link'}));
    return el('div',{class:'planner-home'},switcher,creation,hero,shortcuts,upcomingPanel);
  }
  // The native screen hosts all Planner views in a single WebView. Handle internal
  // back navigation before exiting that screen, without touching public links.
  function plannerBack(allowExit = false) {
    if(!initialised||shared||inviteKey||shortKind)return false;
    if(busy)return true;
    const dialog=document.querySelector('dialog[open]');
    if(dialog){dialog.close();return true;}
    if(previewState){closeInvitationPreview();return true;}
    if(tab==='Invitations'&&content.querySelector('.studio')?.plannerBack?.())return true;
    if(tab==='Guests'){
      const menu=content.querySelector('.guest-row-menu[open],.guest-more[open]');
      if(menu){menu.open=false;return true;}
      if(guestEdit||guestShareOpen||guestSelecting){
        if(guestEdit){guestEdit=null;}
        else if(guestShareOpen){guestShareOpen=false;sharePanelRole='';}
        else {guestSelecting=false;guestSelected.clear();}
        render();return true;
      }
    }
    if(tab==='Budget'&&expenseEdit){expenseEdit=null;render();return true;}
    if(tab==='Checklist'&&taskEdit){taskEdit=null;render();return true;}
    if(creating){creating=false;render();return true;}
    if(tab!=='Home'){
      tab='Home';notice('');render();window.scrollTo(0,0);return true;
    }
    if(allowExit){send({type:'planner-exit'});return true;}
    return false;
  }
  window.plannerBack=plannerBack;
  if(!shared&&!inviteKey&&!shortKind){
    // iOS edge-only swipe. Normal scrolling, deck swipes and canvas pinches
    // anywhere inside the content retain their own gestures.
    let edge=null;
    const ios=()=>window.plannerPlatform==='ios';
    document.addEventListener('touchstart',e=>{
      edge=null;if(!ios()||e.touches.length!==1)return;
      const t=e.touches[0];
      if(t.clientX>24||e.target.closest?.('input,select,textarea,canvas,.studio-deck,.guest-table-scroll,.table-scroll'))return;
      edge={id:t.identifier,x:t.clientX,y:t.clientY,locked:false};
    },{passive:true});
    document.addEventListener('touchmove',e=>{
      if(!edge)return;
      if(e.touches.length!==1){edge=null;return;}
      const t=e.touches[0],dx=t.clientX-edge.x,dy=t.clientY-edge.y;
      if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){edge=null;return;}
      if(dx>12&&dx>Math.abs(dy)*1.5)edge.locked=true;
      if(edge.locked&&e.cancelable)e.preventDefault();
    },{passive:false});
    document.addEventListener('touchend',e=>{
      const start=edge;edge=null;if(!start||e.touches.length)return;
      const t=[...e.changedTouches].find(v=>v.identifier===start.id);
      if(t&&t.clientX-start.x>=65&&t.clientX-start.x>Math.abs(t.clientY-start.y)*1.5)plannerBack(true);
    },{passive:true});
    document.addEventListener('touchcancel',()=>{edge=null;},{passive:true});
    document.addEventListener('keydown',e=>{
      if((e.key==='Escape'&&!e.target.closest?.('input,textarea,select'))||(e.altKey&&e.key==='ArrowLeft')){
        if(plannerBack(false))e.preventDefault();
      }
    });
  }
  function render() {
    if (shared) {
      title.textContent = plan.name;
      content.replaceChildren(panel(section('Guest List'), info(plan.role === 'editor' ? 'Editor access' : 'View-only access'), guestView(plan.role === 'editor')));
      return;
    }
    if (tab === 'Home') {
      title.textContent = 'My Planner';
      content.replaceChildren(dashboard());
      return;
    }
    title.textContent = tiles.find(([key])=>key===tab)[1];
    const views = {Guests:()=>guestView(true), Budget:budgetView, Invitations:inviteView, Checklist:checklistView, Vendors:vendorView, Details:()=>panel(section('Event details'),eventDetailsForm())};
    content.replaceChildren(
      tab==='Guests'&&plan ? el('section',{class:'guest-current-event','aria-label':'Current event details'},
        el('small',{},'Current event'),el('strong',{},plan.event.name),
        el('span',{},[dashboardDate(plan.event.date),displayTime(plan.event.time)].filter(Boolean).join(' · ')||'Date and time not set'),
        plan.event.venue?el('span',{},plan.event.venue):null) : eventPicker(),
      plan ? views[tab]() : panel(info('Select an event to get started.'),
        creating ? createPanel() : button('New event plan',()=>{creating=true;render();})),
    );
  }
  function vendorView() {
    const vendors = [...new Set(plan.expenses.map(expense=>expense.vendor.trim()).filter(Boolean))];
    return panel(section('Vendors for '+plan.event.name),
      vendors.length ? el('ul',{},vendors.map(name=>el('li',{},name))) : info('Vendors entered in this event’s budget will appear here.'),
      button('Browse vendors',()=>send({type:'vendors',eventName:plan.event.name}),{class:'primary'}));

  }
  function stats(values) {
    return el('div',{ class:'stats' },values.map(([label,value])=>el('div',{ class:'stat' },el('strong',{},String(value)),el('small',{},label))));
  }
  const guestCount = guest => guest.attendees ?? 1;
  const guestCheckedIn = guest => guest.checkedIn ?? 0;
  function guestGroups() {
    const names = new Map(groups.map(group=>[group.toLowerCase(),group]));
    for (const guest of plan.guests) if (!names.has(guest.group.toLowerCase())) names.set(guest.group.toLowerCase(),guest.group);
    return [...names.values()];
  }
  function guestRow(values, previous = {}) {
    const name=String(values.name||'').trim(), rawPhone=String(values.phone||'').trim();
    const legacy=previous.id&&!normalizedGuestPhone(previous.phone)&&rawPhone===previous.phone;
    const normalized=normalizedGuestPhone(rawPhone);
    const phone=normalized||rawPhone;
    const group=String(values.group||'').trim();
    const attendees=Number(values.attendees ?? 1), checkedIn=Number(values.checkedIn ?? 0);
    if (!name || name.length>100) throw new Error('Enter a guest name of 1–100 characters.');
    if (!normalized && !legacy)
      throw new Error('Enter a valid phone number for '+name+'.');
    if (!group || group.length>60) throw new Error('Enter a group name of 1–60 characters.');
    if (!Number.isSafeInteger(attendees) || attendees<1 || attendees>1000)
      throw new Error('Attendees for '+name+' must be a whole number from 1 to 1,000.');
    if (!Number.isSafeInteger(checkedIn) || checkedIn<0 || checkedIn>attendees)
      throw new Error('Checked-in count for '+name+' must be between zero and the attendee count.');
    return {id:previous.id || id(),name,phone,group,status:values.status || 'Pending',attendees,checkedIn,notes:String(values.notes||'').trim()};
  }
  function validateGuestContacts(entries) {
    if(entries.length>1000)throw new Error('A list supports up to 1,000 guest entries.');
    const previous=new Map(plan.guests.map(guest=>[guest.id,normalizedGuestPhone(guest.phone)])), contacts=new Map();
    for (const guest of entries) {
      const phone=normalizedGuestPhone(guest.phone);
      if (!phone) continue;
      const matches=contacts.get(phone)||[];
      matches.push(guest);contacts.set(phone,matches);
    }
    for (const [phone,matches] of contacts) if(matches.length>1 && matches.some(guest=>previous.get(guest.id)!==phone))
      throw new Error('Duplicate contact number: '+phone+'. Use one guest entry with the total attendees.');
    return entries;
  }
  async function saveGuests(entries, message) {
    // Send only the Guest List fields. Existing invite tokens remain server-owned.
    await save({guests:validateGuestContacts(entries).map(g=>({id:g.id,name:g.name,phone:g.phone,
      group:g.group,status:g.status,notes:g.notes||'',attendees:guestCount(g),checkedIn:guestCheckedIn(g)}))},message);
  }
  function openGuestEditor(value) {
    guestEdit=value; render();
    content.querySelector('.guest-editor')?.scrollIntoView({block:'nearest'});
  }
  function guestImportRows(rows) {
    const [head,...imported]=rows;
    if(!head)throw new Error('The spreadsheet is empty.');
    const names=head.map(value=>String(value || '').toLowerCase().trim());
    const nameIndex=names.indexOf('name');
    if(nameIndex<0)throw new Error('The first row must include a Name column.');
    const get=(row,aliases)=>String(row[names.findIndex(column=>aliases.includes(column))]??'').trim();
    const entries=imported.filter(row=>row.some(cell=>String(cell??'').trim())).map(row=>{
      const group=get(row,['group','side','group / side','group/side']);
      const state=get(row,['rsvp','status','rsvp status']);
      return guestRow({name:get(row,['name']),phone:get(row,['contact','phone','contact number']),
        group:group||'Other',status:rsvps.find(item=>item.toLowerCase()===state.toLowerCase())||'Pending',
        attendees:get(row,['attendees','number of attendees'])||1,checkedIn:get(row,['checked in','checked-in'])||0,
        notes:get(row,['notes'])});
    });
    if(!entries.length)throw new Error('No guest names were found.');
    return entries;
  }
  function guestView(writable) {
    const columns=['Name','Contact number','Group / Side','Attendees','RSVP','Checked in','Notes'];
    const rows=guests=>guests.map(g=>[g.name,g.phone,g.group,guestCount(g),invitationStatus(g),guestCheckedIn(g),g.notes]);
    const owner=!shared;
    const canSelect=owner&&writable;
    for(const key of guestSelected) if(!plan.guests.some(g=>g.id===key))guestSelected.delete(key);
    const results=el('div',{class:'guest-table-results'});
    const selection=el('div',{class:'guest-selection'});
    function updateSelection() {
      if(!canSelect || !guestSelecting){selection.replaceChildren();return;}
      const selected=plan.guests.filter(g=>guestSelected.has(g.id));
      const ready=selected.length && selected.every(g=>g.invite);
      selection.replaceChildren(el('div',{class:'guest-selection-heading'},el('strong',{},selected.length+' selected'),
        button('Clear',()=>{guestSelected.clear();filter();})),
        button(ready?'Refresh invitation links':'Prepare invitations',()=>action(()=>generateInvites(selected.map(g=>g.id))),
          {class:'primary',disabled:!selected.length}),
        ready?el('div',{class:'guest-invite-links'},info('Send each personalized RSVP link separately.'),
          selected.map(g=>el('div',{class:'guest-invite-row'},el('span',{},g.name),
            button('WhatsApp',()=>action(()=>shareGuestInvitation(g.id)),
              {'aria-label':'Share invitation for '+g.name+' on WhatsApp'})))):null);
    }
    function filter() {
      const find=guestQuery.toLocaleLowerCase().trim(), digits=find.replace(/[^0-9]/g,'');
      const entries=plan.guests.filter(g=>(!guestGroup || g.group===guestGroup)&&(!guestStatus||invitationStatus(g)===guestStatus)&&
        (!find || [g.name,g.phone,g.group].some(value=>String(value||'').toLocaleLowerCase().includes(find)) ||
          (/^[+\d\s().-]+$/.test(find)&&digits&&normalizedGuestPhone(g.phone).includes(digits))));
      const selecting=canSelect&&guestSelecting;
      const table=el('table',{class:'guest-list-table','aria-label':'Guest List'},
        el('thead',{},el('tr',{},selecting?el('th',{scope:'col',class:'guest-select-column','aria-label':'Select'}):null,
          el('th',{scope:'col',class:'guest-name-column'},'Name'),
          el('th',{scope:'col',class:'guest-phone-column'},'Phone number'),
          el('th',{scope:'col',class:'guest-group-column'},'Group'),
          el('th',{scope:'col',class:'guest-count-column'},'Attendees'),
          el('th',{scope:'col',class:'guest-rsvp-column'},'RSVP'),
          el('th',{scope:'col',class:'guest-notes-column'},'Notes'),
          el('th',{scope:'col',class:'guest-actions-column'},'Actions'))),
        el('tbody',{},entries.map(g=>{
          const heading=el('td',{class:'guest-table-name'},
            writable?button(g.name,()=>openGuestEditor(g),{class:'text-button guest-name','aria-label':'Edit '+g.name}):el('strong',{},g.name));
          const actions=el('td',{class:'guest-table-actions'},el('div',{class:'guest-action-buttons'},guestCallControl(g),
            writable?menuIcon('Actions for '+g.name,()=>actionSheet(g.name,[
              {label:'Edit guest',run:()=>openGuestEditor(g)},
              {label:guestCheckedIn(g)===guestCount(g)?'Undo check-in':'Check in all',run:()=>action(()=>saveGuests(
                plan.guests.map(item=>item.id===g.id?{...item,checkedIn:guestCheckedIn(g)===guestCount(g)?0:guestCount(g)}:item)))},
              owner?{label:'Preview invitation',run:()=>action(()=>organizerInvitationPreview(g.id))}:null,
              owner?{label:'WhatsApp invitation',run:()=>action(()=>shareGuestInvitation(g.id))}:null,
              owner&&canMarkSent(plan.guests.find(item=>item.id===g.id))?{label:'Mark as sent',run:()=>sentConfirmation(g.id)}:null,
              {label:'Remove guest',danger:true,run:()=>{if(confirm('Remove this guest and revoke their invitation?'))void action(()=>saveGuests(plan.guests.filter(item=>item.id!==g.id)));}}
            ],'Guest actions')):null));
          return el('tr',{class:'guest-table-row'},selecting?el('td',{},el('input',{type:'checkbox',checked:guestSelected.has(g.id),'aria-label':'Select '+g.name,
            onchange:event=>{event.target.checked?guestSelected.add(g.id):guestSelected.delete(g.id);updateSelection();}})):null,
            heading,el('td',{class:'guest-table-phone'},g.phone||'—'),el('td',{},g.group||'—'),
            el('td',{class:'guest-table-count'},el('strong',{},String(guestCount(g))),el('small',{},guestCheckedIn(g)+' checked in')),
            el('td',{},el('span',{class:'badge '+invitationStatus(g).toLowerCase()},invitationStatus(g))),
            el('td',{class:'guest-note'},g.notes?.trim()?g.notes:'—'),actions);
        })));
      const scroll=el('div',{class:'guest-table-scroll',tabindex:0,role:'region','aria-label':'Scrollable guest table',
        },table);
      results.replaceChildren(...(entries.length?[el('p',{class:'guest-scroll-hint'},'Scroll horizontally to see all columns →'),scroll]:[el('div',{class:'guest-empty'},section(plan.guests.length?'No matching guests':'Your guest list is empty'),
        info(plan.guests.length?'Try a different search or filter.':writable?'Add your first guest to start planning.':'No guests have been added yet.'))]));
      if(canSelect&&guestSelecting&&entries.length)results.prepend(button('Select visible guests',()=>{
        entries.forEach(g=>guestSelected.add(g.id));filter();
      },{class:'guest-select-visible'}));
      updateSelection();
    }
    const controls=el('div',{class:'guest-filters'},
      input('search','Search guests',{type:'search',value:guestQuery,placeholder:'Name, phone or group',oninput:event=>{guestQuery=event.target.value;filter();}}),
      el('div',{class:'chips guest-status-filters',role:'group','aria-label':'Filter by RSVP'},['',...invitationStates].map(state=>
        button(state||'All',event=>{
          guestStatus=state;event.currentTarget.parentElement.querySelectorAll('button').forEach(item=>item.setAttribute('aria-pressed',String(item===event.currentTarget)));filter();
        },{'aria-pressed':String(state===guestStatus)}))),
      select('filterGroup','Group / Side',[['','All groups'],...guestGroups()],guestGroup,event=>{guestGroup=event.target.value;filter();}));
    const editor=guestEdit;
    let editForm=null;
    if(editor?.bulk) {
      editForm=el('section',{class:'panel guest-editor'},section('Add multiple guests'),
        info('Paste one guest per line: Name, Phone, Group, Attendees. Group and attendees are optional.'),
        form([input('guestLines','Guest entries',{type:'textarea',required:true,rows:5,placeholder:'Ayesha Khan, 03001234567, Family, 2'})],async values=>{
          const file=new File(['Name,Contact number,Group,Attendees\n'+values.guestLines],'guests.csv',{type:'text/csv'});
          const entries=guestImportRows(await plannerWorkbook.importFile(file));
          await saveGuests([...plan.guests,...entries],entries.length+' guests added.');
        },'Add guests',button('Cancel',()=>openGuestEditor(null))));
    } else if(editor) {
      const customGroup=input('newGroup','New group name',{maxlength:60,placeholder:'e.g. Neighbours'});
      customGroup.hidden=true;customGroup.querySelector('input').disabled=true;
      const groupField=select('group','Group / Side',[...guestGroups().map(g=>[g,g]),['','+ Create custom group']],editor.group||'Family',event=>{
        const custom=event.target.value==='';
        customGroup.hidden=!custom;customGroup.querySelector('input').disabled=!custom;
        customGroup.querySelector('input').required=custom;
        if(custom)customGroup.querySelector('input').focus();
      });
      const legacy=Boolean(editor.id&&!normalizedGuestPhone(editor.phone));
      const editFields=[input('name','Full name',{value:editor.name,maxlength:100,required:true}),contactField(editor.phone,legacy),
        groupField,customGroup,input('attendees','Attendees (including guest)',{type:'number',min:1,max:1000,step:1,value:guestCount(editor),required:true}),
        select('status','RSVP status',rsvps,editor.status||'Pending'),
        ...(editor.id?[input('checkedIn','Number checked in',{type:'number',min:0,max:1000,step:1,value:guestCheckedIn(editor),required:true})]:[]),
        input('notes','Notes (optional)',{type:'textarea',value:editor.notes,maxlength:500,rows:2})];
      editForm=el('section',{class:'panel guest-editor'},section(editor.id?'Edit guest':'Add guest'),
        form(editFields,values=>{
          const entry=guestRow({...values,group:values.group||values.newGroup},editor);
          return saveGuests(editor.id?plan.guests.map(g=>g.id===editor.id?entry:g):[...plan.guests,entry]);
        },'Save guest',button('Cancel',()=>openGuestEditor(null))));
    }
    const importer=el('label',{class:'guest-import'},'Import Excel or CSV',el('input',{type:'file',accept:'.xlsx,.csv,.tsv',onchange:event=>{
      const file=event.target.files[0];if(!file)return;
      void action(async()=>{const entries=guestImportRows(await plannerWorkbook.importFile(file));
        await saveGuests([...plan.guests,...entries],entries.length+' guests imported.');
      });
    }}));
    const menu=el('details',{class:'guest-more'},el('summary',{'aria-label':'More guest actions'},'⋯'),
      el('div',{class:'guest-menu-items'},
        writable?button('Add multiple guests',()=>openGuestEditor({bulk:true})):null,
        canSelect?button(guestSelecting?'Done selecting':'Select guests',()=>{
          guestSelecting=!guestSelecting;if(!guestSelecting)guestSelected.clear();render();
        }):null,
        writable?importer:null,
        button('Export Excel',()=>action(()=>download(plannerWorkbook.excel([columns,...rows(plan.guests)]),'guest-list.xlsx'))),
        button('Export PDF',()=>action(()=>pdf('Guest List',el('h1',{},(shared?plan.name:plan.event.name)+' · Guest List').outerHTML+table(columns,rows(plan.guests)).outerHTML))),
        button('Refresh RSVPs',()=>action(async()=>{await load(plan._id);notice('RSVPs refreshed.');}))));
    menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.open=false;});
    const sum=guests=>guests.reduce((n,g)=>n+guestCount(g),0);
    const metric=(label,list,style)=>el('div',{class:'guest-metric '+style},el('strong',{},String(list.length)),el('small',{},label));
    filter();
    return el('div',{class:'guest-list-page'},
      el('div',{class:'guest-summary'},el('div',{class:'guest-metrics'},
        ...invitationStates.map(state=>
          metric(state,plan.guests.filter(g=>invitationStatus(g)===state),state.toLowerCase()))),
        el('div',{class:'guest-summary-foot'},el('span',{},plan.guests.length+' guests · Total attendees: '+sum(plan.guests)),
          el('strong',{},plan.guests.reduce((n,g)=>n+guestCheckedIn(g),0)+' checked in'))),
      el('div',{class:'guest-heading'},section('Guests'),el('div',{class:'guest-heading-actions'},
        owner?button('Share list',()=>{guestShareOpen=!guestShareOpen;render();
          if(guestShareOpen)content.querySelector('.guest-shared-controls')?.scrollIntoView({block:'nearest'});},{'aria-expanded':String(guestShareOpen)}):null,
        writable?button('+ Add guest',()=>openGuestEditor({}),{class:'primary'}):null,menu)),
      editForm,controls,selection,results,
      owner&&guestShareOpen?el('div',{class:'guest-shared-controls'},shareView()):null);
  }
  function shareView() {
    return panel(section('Share Guest List'),info('Share this event’s list only with people you trust.'),
      ['viewer','editor'].map(role=>{
        const label = role==='viewer' ? 'View-only link' : 'Editor link';
        const active = Boolean(plan.share[role]);
        const update = revoke=>action(async()=>{
          plan=await request('/owned/'+plan._id+'/share','POST',{role,revoke,revision:plan.revision});
          sharePanelRole=revoke?'':role;
          render();
          document.querySelector('#share-'+role)?.scrollIntoView({block:'nearest'});
          notice(revoke?'Link turned off. Anyone with the old link loses access.':'Link ready to copy or share.');
        });
        const address = active ? link(role) : '';
        return el('div',{class:'share-card',id:'share-'+role},
          el('div',{class:'section-heading'},el('strong',{},label),el('span',{class:'badge '+(active?'confirmed':'')},active?'Active':'Off')),
          info(role==='viewer'?'Can view guests, contacts and notes.':'Can view and edit guests and RSVPs.'),
          active ? toolbar(button(sharePanelRole===role?'Hide link':'Show link',()=>{
            sharePanelRole=sharePanelRole===role?'':role;render();
          })) : toolbar(button('Create '+label.toLowerCase(),()=>update(false),{class:'primary'})),
          active && sharePanelRole===role ? el('div',{},
            input('shareAddress',label+' URL',{value:address,readonly:true,onclick:event=>event.target.select()}),
            toolbar(button('Copy link',()=>copyLink(address,role),{class:'primary'}),
              button('Share on WhatsApp',()=>action(()=>shareLink(plan.event.name,address,true)))),
            el('details',{},el('summary',{},'Link settings'),
              info('Turning off this link removes access for everyone using it.'),
              toolbar(button('Turn off link',()=>update(true),{class:'danger'}))),
            el('p',{id:'share-result-'+role,role:'status'})) : null);
      }));
  }
  async function copyLink(address, role) {
    const result = document.querySelector('#share-result-'+role);
    const field = document.querySelector('#share-'+role+' input');
    try {
      await navigator.clipboard.writeText(address);
      result.textContent='Link copied.';
    } catch {
      field.focus();field.select();
      if (document.execCommand('copy')) result.textContent='Link copied.';
      else {
        result.textContent='Link selected. Copy it from the field above.';
        if (bridge()) send({type:'copy-link',text:address,role});
      }
    }
  }
  window.plannerCopyResult = (role,ok)=>{
    if(role!=='viewer'&&role!=='editor')return;
    const result=document.querySelector('#share-result-'+role);
    if(result)result.textContent=ok?'Link copied.':'Select the link above to copy it manually.';
  };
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
        expenses.length?expenses.map(row=>panel(
          el('div',{class:'section-heading'},section(row.category),button('Edit',()=>{expenseEdit=row;render();})),
          info([row.vendor,row.due ? 'Due '+row.due : '',row.remind && row.due ? 'Reminder on' : ''].filter(Boolean).join(' · ')),
          el('div',{class:'list-row'},el('small',{},'Estimated '+format(row.estimate)),el('small',{},'Actual '+format(row.actual))),
          el('div',{class:'list-row'},el('small',{},'Paid '+format(row.paid)),el('small',{},'Remaining '+format(row.actual-row.paid))),
          row.actual>row.estimate ? el('p',{class:'warning'},format(row.actual-row.estimate)+' above estimate') : null,
        )):info('Add an expense to track advances, balances and due dates.')),

      editor?panel(section(editor.id?'Edit expense':'Add expense'),form([
        select('category','Category',categories,editor.category || categories[0]),
        input('vendor','Vendor',{value:editor.vendor,maxlength:120}),
        amount('estimate','Estimated cost',editor.estimate),amount('actual','Actual cost',editor.actual),amount('paid','Paid',editor.paid),
        input('due','Payment due date',{type:'date',value:editor.due}),
        input('remind','Remind me near the due date',{type:'checkbox',checked:editor.remind}),
      ],values=>{
        const entry={...values,id:editor.id||id(),estimate:Number(values.estimate),actual:Number(values.actual),paid:Number(values.paid),remind:values.remind==='on'};
        return save({expenses:editor.id?expenses.map(row=>row.id===editor.id?entry:row):[...expenses,entry]});
      }),toolbar(button('Cancel',()=>{expenseEdit=null;render();}),editor.id ? button('Remove',()=>{
        if(confirm('Remove this expense?')) void action(()=>save({expenses:expenses.filter(item=>item.id!==editor.id)}));
      },{class:'danger'}) : null)):null,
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
        [event.date,displayTime(event.time)].filter(Boolean).join(' · '),event.venue,card.message].filter(Boolean),
    };
  }
  function cardPreview(event, card, guest, url = '', opts = {}) {
    if (card.studio?.published) {
      const canvas=el('canvas',{class:'studio-public-canvas',role:'img','aria-label':event.name+' invitation'});
      const wrapper=el('div',{class:'studio-public-card'},canvas);
      plannerStudioRenderer.render(canvas,card.studio.published,event,guest,url,opts).catch(()=>wrapper.replaceChildren(info('The invitation design could not be displayed.')));
      return wrapper;
    }
    const copy=cardText(event, card, guest);
    return el('div',{class:'invite-card',dir:card.language==='ur'?'rtl':'ltr',lang:card.language,style:'--card:'+card.color+';font-family:'+card.font},
      card.photo?el('img',{src:card.photo,alt:''}):null,
      el('small',{},copy.type),el('p',{},copy.heading),el('h2',{},copy.name),
      el('div',{class:'card-details'},copy.text.map(line=>el('p',{},line))),
    );
  }
  async function invitationRequest(path, method='GET', body) {
    const controller=new AbortController();
    let timer;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{
      reject(new Error('The invitation service is taking too long. Please try again.'));
      controller.abort();
    },20000);});
    try{return await Promise.race([request(path,method,body,undefined,controller.signal),deadline]);}
    finally{clearTimeout(timer);}
  }
  async function ensureGuestInvite(id, designId) {
    if(shared||inviteKey||!plan)throw new Error('Only the organizer can share guest invitations.');
    const planId=plan._id;
    plan=await invitationRequest('/owned/'+planId);
    if(plan._id!==planId)throw new Error('The selected event changed. Please try again.');
    const guest=plan.guests.find(g=>g.id===id);
    if(!guest)throw new Error('Guest not found.');
    if(!guest.invite||!guest.invitationDesign||designId!==undefined){
      // Do not re-render the current screen while a share or preview is in progress.
      plan=await invitationRequest('/owned/'+planId+'/invitations','POST',{guestIds:[id],revision:plan.revision,...(designId!==undefined?{designId}:{})});
    }
    const linked=plan.guests.find(g=>g.id===id);
    if(!linked||!validKey(linked.invite))throw new Error('Could not prepare this guest invitation.');
    if(previewState&&designId!==undefined)await organizerInvitationPreview(id);
    return linked;
  }
  function assignedCard(guest) {
    return plan.invitationDesigns?.[guest?.invitationDesign]||plan.card;
  }
  function designOptions(guest) {
    const studio=plan.card.studio;
    return [
      ...(guest?.invite?[['assigned','Previously assigned · '+designName(assignedCard(guest))]]:[]),
      ['default','Event default · '+designName(plan.card)],
      ...(studio?.designs||[]).map(d=>[d.id,d.name])
    ];
  }
  function designName(card){return card.studio?.published?.name||'Basic invitation';}
  function designCard(choice,guest) {
    if(choice==='assigned')return assignedCard(guest);
    if(choice==='default')return plan.card;
    const design=plan.card.studio?.designs.find(d=>d.id===choice);
    return design?{...plan.card,studio:{version:1,designs:[],published:design}}:plan.card;
  }
  function chosenId(choice){return choice==='assigned'?undefined:choice==='default'?null:choice;}
  function studioChoice(){
    const choice=sendDesignByEvent.get(plan._id)||'default';
    return designOptions().some(([key])=>key===choice)?choice:'default';
  }
  function designPicker(guest, mode, initial) {
    let choice=initial|| (tab==='Invitations'?studioChoice():guest.invite?'assigned':studioChoice());
    const options=designOptions(guest);
    if(!options.some(([key])=>key===choice))choice='default';
    const fixedSelection=tab==='Invitations'&&!previewState;
    const sheet=actionSheet(fixedSelection?'Send invitation':'Choose invitation design',[],guest.name);
    const body=sheet.querySelector('.planner-sheet-items');
    const preview=el('div',{class:'planner-design-preview'});
    const message=info('');
    const warning=el('div',{class:'planner-guest-layout-warning',role:'status','aria-live':'polite',hidden:true});
    const override=el('input',{type:'checkbox','aria-label':'Continue despite layout warning'});
    const overrideLabel=el('label',{class:'planner-layout-override',hidden:true},override,'Continue despite layout warning');
    let generation=0,layoutRequiresOverride=false,checking=false;
    const changesExisting=()=>guest.invite&&choice!=='assigned'&&JSON.stringify(designCard(choice,guest).studio?.published||designCard(choice,guest))!==JSON.stringify(assignedCard(guest).studio?.published||assignedCard(guest));
    const syncConfirm=()=>{confirmSend.disabled=checking||(layoutRequiresOverride&&!override.checked);};
    const labels={whatsapp:'Send via WhatsApp',share:'Share invitation',copy:'Copy RSVP link',image:'Share image'};
    const confirmSend=button(labels[mode]||labels.whatsapp,()=>{
      if(checking||(layoutRequiresOverride&&!override.checked))return;
      sheet.close();
      void action(()=>mode==='image'?performShareGuestImage(guest.id,chosenId(choice)):performShareGuestInvitation(guest.id,mode,chosenId(choice)));
    },{class:'primary planner-design-confirm'});
    override.addEventListener('change',syncConfirm);
    const draw=()=>{
      const version=++generation,card=designCard(choice,guest);
      preview.replaceChildren(cardPreview(plan.event,card,guest.name,guest.invite?invitationUrl(guest):''));
      message.textContent=changesExisting()?'Updates the existing guest link. RSVP stays unchanged.':'';message.hidden=!message.textContent;
      warning.hidden=true;overrideLabel.hidden=true;override.checked=false;layoutRequiresOverride=false;checking=!!card.studio?.published;syncConfirm();
      if(!checking)return;
      const finish=(text,needsOverride=false)=>{
        if(version!==generation||!sheet.isConnected||!sheet.open)return;
        checking=false;layoutRequiresOverride=needsOverride;warning.textContent=text;warning.hidden=!text;
        warning.classList.toggle('is-warning',needsOverride);overrideLabel.hidden=!needsOverride;syncConfirm();
      };
      plannerStudioRenderer.guestLayoutCheck(card.studio.published,plan.event,guest.name).then(result=>{
        if(!result.hasSlot){finish(mode==='image'?'This card has no guest-name field. The image will remain unchanged.':'This card has no guest-name field. The recipient’s name will appear below the card on the invitation page.');return;}
        const issues=[];
        if(result.overlap)issues.push('Guest name may overlap another text or QR code.');
        if(result.clipped)issues.push('Guest name may be cut off.');
        finish(issues.length?issues.join(' ')+' Choose another design or edit the guest-name position.':'',issues.length>0);
      }).catch(()=>finish('Guest-name layout could not be checked. Review the preview before continuing.',true));
    };
    const choices=fixedSelection?el('strong',{class:'planner-confirm-design'},designName(designCard(choice,guest))):
      select('invitation-design','Card design',options,choice,e=>{choice=e.target.value;draw();});
    body.append(choices,preview,message,warning,overrideLabel,confirmSend);
    draw();
  }
  function shareGuestInvitation(guestId,mode='whatsapp'){
    const guest=plan.guests.find(g=>g.id===guestId);
    if(!guest)throw new Error('Guest not found.');
    designPicker(guest,mode,previewState&&guest.invite?'assigned':undefined);
  }
  function shareGuestImage(guestId){
    const guest=plan.guests.find(g=>g.id===guestId);
    if(!guest)throw new Error('Guest not found.');
    designPicker(guest,'image',previewState&&guest.invite?'assigned':undefined);
  }
  const guestInviteLabel=(event,guestName)=>event.name+' · '+guestName;
  function whatsappAddress(text,phone){return 'https://wa.me/'+(phone?phone.slice(1):'')+'?text='+encodeURIComponent(text);}
  const shareWaiters=new Map();
  window.plannerInviteShareResult=(requestId,result)=>{
    const finish=shareWaiters.get(requestId);if(finish)finish(result);
  };
  function nativeInviteAction(message) {
    return new Promise((resolve,reject)=>{
      const requestId=id();
      const timer=setTimeout(()=>finish('timeout'),message.type==='connect-browser'?90000:message.type==='whatsapp'||message.type==='copy-invitation'?12000:60000);
      function finish(result){
        clearTimeout(timer);shareWaiters.delete(requestId);
        if(result==='ok'||result==='cancelled')resolve(result);
        else reject(new Error(message.type==='connect-browser'?'Could not open browser connection. Try again from WEncia.':result==='timeout'?'App did not respond. Update or restart WEncia, or copy the link.':result==='invalid'?'App could not verify this invitation link. Refresh Planner and try again.':'The sharing action could not be opened.'));
      }
      shareWaiters.set(requestId,finish);
      try{send({...message,requestId});}catch{finish('failed');}
    });
  }
  function linkFallback(label,address,phone,reason,onOpened) {
    const text=label+'\n'+address;
    const items=[
      {label:'Copy RSVP link',run:()=>action(()=>copyInvitationLink(label,address))},
    ];
    if(bridge()||navigator.share)items.unshift({label:'More sharing options',run:()=>action(async()=>{
      try{
        if(bridge()){
          const result=await nativeInviteAction({type:'share',text});
          shareFeedback(result==='cancelled'?'Sharing cancelled.':'Sharing options opened.');
          if(result==='ok')onOpened?.();
        }else {await navigator.share({title:label,url:address});onOpened?.();}
      }catch(error){
        if(error.name!=='AbortError'){
          shareFeedback('Could not open sharing options. Copy the link instead.',true);
          linkFallback(label,address,phone,undefined,onOpened);
        }
      }
    })});
    const sheet=actionSheet('Share invitation',items,label);
    const field=el('input',{value:address,readonly:true,'aria-label':'Personalized RSVP link',onclick:e=>e.target.select()});
    const open=bridge()?button('Retry WhatsApp',()=>{sheet.close();void action(async()=>{
      try{const result=await nativeInviteAction({type:'whatsapp',text,...(phone?{phone}:{})});shareFeedback(result==='cancelled'?'Sharing cancelled.':'WhatsApp link opened.');if(result==='ok')onOpened?.();}
      catch(error){shareFeedback(error.message||'Could not open WhatsApp.',true);linkFallback(label,address,phone,error.message,onOpened);}
    });},{class:'planner-sheet-item'}):el('a',{class:'planner-sheet-link',href:whatsappAddress(text,phone),target:'_blank',rel:'noopener noreferrer',onclick:()=>onOpened?.()},'Open WhatsApp');
    sheet.querySelector('.planner-sheet-items').prepend(field,open);
    if(reason)sheet.querySelector('.planner-sheet-items').prepend(info(reason));
  }
  async function copyInvitationLink(label,address) {
    try {
      if(bridge())await nativeInviteAction({type:'copy-invitation',text:address});
      else if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(address);
      else throw new Error('Clipboard unavailable');
      shareFeedback('RSVP link copied.');
    } catch {
      shareFeedback('Copy the link manually.',true);
      const sheet=actionSheet('Copy RSVP link',[],label);
      const field=el('input',{value:address,readonly:true,'aria-label':'Personalized RSVP link'});
      sheet.querySelector('.planner-sheet-items').append(field,info('Select and copy this link.'));
      field.focus();field.select();
    }
  }
  async function markSent(guestId,planId) {
    if(shared||inviteKey||plan?._id!==planId)throw new Error('The selected event changed. Please try again.');
    const latest=await invitationRequest('/owned/'+planId);
    const guest=latest.guests.find(g=>g.id===guestId);
    if(!guest)throw new Error('Guest not found.');
    plan=latest;
    if(canMarkSent(guest)){
      plan=await invitationRequest('/owned/'+planId+'/invitations/sent','POST',{guestId,revision:latest.revision});
    }
    if(previewState)await organizerInvitationPreview(guestId);
    else {
      const scroll=window.scrollY,horizontal=content.querySelector('.guest-table-scroll')?.scrollLeft||0;
      render();window.scrollTo(0,scroll);
      const table=content.querySelector('.guest-table-scroll');if(table)table.scrollLeft=horizontal;
    }
    shareFeedback(invitationStatus(plan.guests.find(g=>g.id===guestId))==='Sent'?'Invitation marked as sent.':'Guest status updated.');
  }
  function sentConfirmation(guestId) {
    const guest=plan?.guests.find(g=>g.id===guestId);
    if(!canMarkSent(guest))return;
    const planId=plan._id;
    const sheet=actionSheet('Invitation sent?',[],guest.name);
    sheet.querySelector('.planner-sheet-items').append(
      info('Confirm only after you have sent the invitation.'),
      button('Mark as sent',()=>{sheet.close();void action(()=>markSent(guestId,planId));},{class:'primary'}),
      button('Not yet',()=>sheet.close(),{class:'text-button'}));
  }
  async function performShareGuestInvitation(guestId, mode='whatsapp', designId) {
    shareFeedback('Preparing invitation…',false,true);
    let guest;
    try{
      guest=await ensureGuestInvite(guestId,designId);
      const label=guestInviteLabel(plan.event,guest.name),address=invitationUrl(guest),text=label+'\n'+address,phone=guestDialNumber(guest.phone);
      const onOpened=()=>sentConfirmation(guestId);
      if(mode==='copy'){await copyInvitationLink(label,address);return;}
      if(bridge()){
        shareFeedback(mode==='whatsapp'?'Opening WhatsApp…':'Opening sharing options…',false,true);
        const result=await nativeInviteAction({type:mode==='whatsapp'?'whatsapp':'share',text,...(mode==='whatsapp'&&phone?{phone}:{})});
        shareFeedback(result==='cancelled'?'Sharing cancelled.':mode==='whatsapp'?'WhatsApp link opened.':'Sharing options opened.');
        if(result==='ok')onOpened();
      }else if(mode==='whatsapp'){
        // Async preparation may consume browser user activation. Always provide a tappable fallback.
        const opened=window.open(whatsappAddress(text,phone),'_blank','noopener,noreferrer');
        if(opened){shareFeedback('WhatsApp opened.');onOpened();}
        else {shareFeedback('Use the sharing options below.');linkFallback(label,address,phone,undefined,onOpened);}
      }else if(navigator.share){
        try{await navigator.share({title:label,url:address});shareFeedback('Sharing options opened.');onOpened();}catch(error){if(error.name!=='AbortError'){shareFeedback('Use the sharing options below.');linkFallback(label,address,phone,undefined,onOpened);}else shareFeedback('Sharing cancelled.');}
      }else {shareFeedback('Use the sharing options below.');linkFallback(label,address,phone,undefined,onOpened);}
    }catch(error){
      shareFeedback(error.message||'Could not share invitation.',true);
      if(guest?.invite)linkFallback(guestInviteLabel(plan.event,guest.name),invitationUrl(guest),guestDialNumber(guest.phone),error.message,()=>sentConfirmation(guestId));
      else throw error;
    }
  }
  async function performShareGuestImage(guestId,designId) {
    shareFeedback('Preparing invitation image…',false,true);
    try {
    const guest=await ensureGuestInvite(guestId,designId);
    const image=await cardImage(plan.event,assignedCard(guest),guest.name,invitationUrl(guest));
    shareFeedback('Opening image sharing…');
    if(bridge()){
      const result=await nativeInviteAction({type:'file',name:'invitation.png',mime:image.type,data:await encoded(image)});
      shareFeedback(result==='cancelled'?'Sharing cancelled.':'Image sharing options opened.');
    }else {await download(image,'invitation.png',true);shareFeedback('Image sharing options opened.');}
    } catch(error){shareFeedback(error.message||'Could not share image.',true);throw error;}
  }
  function invitationShareMenu(guest) {
    actionSheet('Share invitation',[
      {label:'Send via WhatsApp',run:()=>action(()=>shareGuestInvitation(guest.id))},
      {label:'More sharing options',run:()=>action(()=>shareGuestInvitation(guest.id,'share'))},
      {label:'Copy RSVP link',run:()=>action(()=>shareGuestInvitation(guest.id,'copy'))},
      {label:'Share image',run:()=>action(()=>shareGuestImage(guest.id))},
    ],guest.name);
  }
  let statusRefreshInFlight=false,lastStatusRefresh=0;
  function refreshableStatusView(){
    if(!initialised||shared||inviteKey||!plan||busy||document.hidden||guestEdit||guestSelecting||guestShareOpen||
      document.querySelector('dialog[open]')||document.activeElement?.matches('input,select,textarea'))return false;
    return Boolean(previewState||tab==='Guests'||(tab==='Invitations'&&content.querySelector('.planner-send-view')?.getClientRects().length));
  }
  async function refreshVisibleStatus(){
    if(!refreshableStatusView()||statusRefreshInFlight||Date.now()-lastStatusRefresh<3000)return;
    const original=plan,originalTab=tab,originalPreview=previewState;
    lastStatusRefresh=Date.now();statusRefreshInFlight=true;
    try{
      const next=await invitationRequest('/owned/'+original._id);
      if(!refreshableStatusView()||plan!==original||tab!==originalTab||previewState!==originalPreview||next.revision===original.revision)return;
      const scroll=window.scrollY,horizontal=content.querySelector('.guest-table-scroll')?.scrollLeft||0;
      plan=next;
      if(originalPreview){
        const guest=next.guests.find(g=>g.id===originalPreview.guestId);
        if(guest)renderOrganizerPreview(guest);else closeInvitationPreview();
      }else render();
      window.scrollTo(0,scroll);
      const table=content.querySelector('.guest-table-scroll');if(table)table.scrollLeft=horizontal;
    }catch{/* Existing UI remains usable; Refresh RSVP is available on demand. */}
    finally{statusRefreshInFlight=false;}
  }
  window.addEventListener('focus',()=>void refreshVisibleStatus());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshVisibleStatus();});
  function closeInvitationPreview(){
    if(!previewState)return;
    const {returnTab,scroll}=previewState;previewState=null;tab=returnTab;render();window.scrollTo(0,scroll);
  }
  async function organizerInvitationPreview(guestId) {
    if(shared||inviteKey||!plan)return;
    const planId=plan._id;
    const previous=previewState;
    const next=await invitationRequest('/owned/'+planId);
    if(plan?._id!==planId)throw new Error('The selected event changed. Please try again.');
    const guest=next.guests.find(g=>g.id===guestId);
    if(!guest)throw new Error('Guest not found.');
    plan=next;
    previewState=previous||{returnTab:tab,scroll:window.scrollY,guestId};
    renderOrganizerPreview(guest);
    if(!previous)window.scrollTo(0,0);
  }
  function renderOrganizerPreview(guest){
    const guestId=guest.id;
    const stateLabel=invitationStatus(guest);
    title.textContent='Organizer Preview';
    content.replaceChildren(el('section',{class:'panel planner-invitation-preview'},
      el('div',{class:'planner-preview-heading'},
        el('div',{class:'planner-preview-guest'},el('small',{},'Invitation for'),el('h2',{},guest.name),el('small',{},designName(guest.invite?assignedCard(guest):designCard(studioChoice(),guest)))),
        el('span',{class:'studio-guest-status '+stateLabel.toLowerCase(),role:'status'},stateLabel),
        button(tileIcon('M20 7v5h-5M4 17v-5h5M5 9a8 8 0 0 1 13-4l2 3M19 15a8 8 0 0 1-13 4l-2-3'),()=>action(async()=>{
          await organizerInvitationPreview(guestId);shareFeedback('RSVP refreshed.');
        }),{class:'planner-more-button','aria-label':'Refresh RSVP'})),
      cardPreview(plan.event,guest.invite?assignedCard(guest):designCard(studioChoice(),guest),guest.name,guest.invite?invitationUrl(guest):''),
      info(stateLabel==='Pending'?'Invitation not yet marked as sent.':stateLabel==='Sent'?'Awaiting guest response.':stateLabel==='Confirmed'?'Guest accepted the invitation.':'Guest declined the invitation.'),
      button(stateLabel==='Sent'?'Resend invitation':'Share invitation',()=>invitationShareMenu(guest),{class:'primary planner-preview-share'}),
      bridge()&&validKey(guest.invite)?button('Connect browser',()=>action(async()=>{
        shareFeedback('Preparing secure connection…',false,true);
        try {
          const result=await nativeInviteAction({type:'connect-browser',key:guest.invite});
          shareFeedback(result==='cancelled'?'Connection cancelled.':'Enter the code in your browser.');
        }catch(error){shareFeedback(error.message||'Could not connect browser.',true);}
      }),{class:'text-button'}):null,
      canMarkSent(guest)?button('Mark as sent',()=>sentConfirmation(guest.id),{class:'text-button'}):null,
      button(previewState.returnTab==='Guests'?'Back to guest list':'Back to invitations',closeInvitationPreview,{class:'text-button planner-preview-back'})));
  }
  async function invitationDownload(blob,name){
    if(!bridge())return download(blob,name);
    shareFeedback('Opening export…',false,true);
    try {
      const result=await nativeInviteAction({type:'file',name,mime:blob.type,data:await encoded(blob)});
      shareFeedback(result==='cancelled'?'Export cancelled.':'Export sharing options opened.');
    } catch(error){shareFeedback(error.message||'Could not export invitations.',true);throw error;}
  }
  function inviteView() {
    const card=plan.card, event=plan.event, planId=plan._id;

    const results=el('div',{class:'planner-send-list'});
    async function allCards(){
      if(plan.guests.length>100)throw new Error('Bulk image export supports up to 100 guests per event.');
      const missing=plan.guests.filter(g=>!g.invite);if(missing.length)await generateInvites(missing.map(g=>g.id),chosenId(studioChoice()));
      const cards={};let total=0;
      for(const [i,guest] of plan.guests.entries()){
        const png=await cardImage(plan.event,assignedCard(guest),guest.name,guest.invite?invitationUrl(guest):'');
        total+=png.size;if(total>14_500_000)throw new Error('Bulk export is too large; download individual cards.');
        cards['invitation-'+(i+1)+'.png']=new Uint8Array(await png.arrayBuffer());
      }
      await invitationDownload(plannerWorkbook.zip(cards,'application/zip'),'personalized-invitations.zip');
    }
    function bulkMenu(){
      actionSheet('Invitation tools',[
        {label:'Refresh RSVPs',run:()=>action(async()=>{await load(plan._id);shareFeedback('RSVPs refreshed.');})},
        {label:'Generate missing links',run:()=>action(async()=>{const missing=plan.guests.filter(g=>!g.invite);if(missing.length)await generateInvites(missing.map(g=>g.id),chosenId(studioChoice()));else shareFeedback('All invitation links are ready.');})},
        {label:'Download all personalized cards',run:()=>action(allCards)},
        {label:'Export invitation links',run:()=>action(async()=>{
          const missing=plan.guests.filter(g=>!g.invite);if(missing.length)await generateInvites(missing.map(g=>g.id),chosenId(studioChoice()));
          await invitationDownload(plannerWorkbook.excel([['Name','Invitation link'],...plan.guests.map(g=>[g.name,invitationUrl(g)])]),'invitations.xlsx');
        })},
      ]);
    }
    function filterInvitations(){
      const query=invitationQuery.trim().toLocaleLowerCase();
      const guests=plan.guests.filter(g=>[g.name,g.phone,g.group].some(v=>String(v||'').toLocaleLowerCase().includes(query)));
      results.replaceChildren(...(guests.length?guests.map(guest=>el('article',{class:'planner-send-row'},
        button([el('span',{class:'studio-guest-avatar','aria-hidden':'true'},String(guest.name||'?').trim().split(/\s+/).map(v=>v[0]).slice(0,2).join('').toUpperCase()),
          el('span',{class:'planner-send-person'},el('strong',{},guest.name),
          el('span',{class:'studio-guest-status '+invitationStatus(guest).toLowerCase()},invitationStatus(guest)))],
          ()=>action(()=>organizerInvitationPreview(guest.id)),{class:'planner-send-name','aria-label':'Organizer preview for '+guest.name}),
        button(tileIcon('M22 2 7 17m15-15-6 20-5-9-9-5 20-6'),()=>action(()=>shareGuestInvitation(guest.id)),{class:'planner-send-whatsapp','aria-label':'WhatsApp invite for '+guest.name,title:'Send invitation'}),
        menuIcon('More invitation actions for '+guest.name,()=>{
          const latestGuest=plan.guests.find(g=>g.id===guest.id)||guest;
          return actionSheet(guest.name,[
          {label:'Preview selected card',run:()=>action(()=>shareGuestInvitation(guest.id))},
          {label:latestGuest.invite?'View existing invitation':'Organizer preview',run:()=>action(()=>organizerInvitationPreview(guest.id))},
          canMarkSent(latestGuest)?{label:'Mark as sent',run:()=>sentConfirmation(guest.id)}:null,
          {label:'Copy RSVP link',run:()=>action(()=>shareGuestInvitation(guest.id,'copy'))},
          {label:'Share image',run:()=>action(()=>shareGuestImage(guest.id))},
          {label:'More sharing options',run:()=>action(()=>shareGuestInvitation(guest.id,'share'))},
        ],latestGuest.invite?'Existing card: '+designName(assignedCard(latestGuest)):'');}))):[info(plan.guests.length?'No matching guests.':'Add guests to send invitations.')]));
    }
    filterInvitations();
    const designSummary=el('div',{class:'planner-send-design-summary'});
    function setDefaultDesign(){
      return action(async()=>{
        const studio=plan.card.studio,design=studio?.designs.find(d=>d.id===studioChoice());
        if(!design)throw new Error('Choose a saved design.');
        await save({card:{...plan.card,studio:{...studio,published:design}}},'Default invitation updated.');
        sendDesignByEvent.set(planId,'default');render();
      });
    }
    function chooseSendDesign(){
      const current=studioChoice(),published=plan.card.studio?.published;
      const sheet=actionSheet('Choose design',[]);
      const body=sheet.querySelector('.planner-sheet-items');
      const grid=el('div',{class:'planner-design-grid'});
      for(const [key] of designOptions()){
        const selected=designCard(key);
        // Do not show identical saved and published copies twice.
        if(key!=='default'&&key!==current&&published&&JSON.stringify(selected.studio?.published)===JSON.stringify(published))continue;
        grid.append(button([
          el('span',{class:'planner-design-option-art'},cardPreview(event,selected,'','',{scale:.25})),
          el('strong',{},designName(selected)),
          key==='default'?el('small',{},'Event default'):null,
          key===current?el('span',{class:'planner-design-check'},tileIcon('M5 12l4 4L19 6')):null
        ],()=>{sendDesignByEvent.set(planId,key);sheet.close();updateDesignSummary();},
        {class:'planner-design-option','aria-pressed':key===current?'true':'false','aria-label':'Select '+designName(selected)+(key==='default'?' (event default)':'')}));
      }
      body.append(grid);
      if(current!=='default')body.append(button('Set as event default',()=>{sheet.close();void setDefaultDesign();},{class:'text-button'}));
    }
    function updateDesignSummary(){
      const selected=designCard(studioChoice());
      designSummary.replaceChildren(
        el('div',{class:'planner-send-design-thumb'},cardPreview(event,selected,'','',{scale:.2})),
        el('div',{class:'planner-send-design-meta'},el('small',{},'Selected design'),el('strong',{},designName(selected)),
          el('span',{class:'planner-send-ready'},tileIcon('M5 12l4 4L19 6'),'Ready to send')),
        button('Change',chooseSendDesign,{class:'planner-send-change','aria-label':'Change design','aria-haspopup':'dialog'}));
    }
    updateDesignSummary();
    const sharing=el('section',{class:'studio-sharing planner-send-view','aria-label':'Personalized invitations'},
      el('div',{class:'planner-send-heading'},section('Send invitations'),
        el('div',{class:'planner-send-heading-tools'},el('small',{},plan.guests.length+' guests'),plan.guests.length?menuIcon('Invitation tools',bulkMenu):null)),
      designSummary,
      plan.guests.length?el('input',{name:'invitation-search','aria-label':'Search guests',type:'search',value:invitationQuery,placeholder:'Search guests',oninput:e=>{invitationQuery=e.target.value;filterInvitations();}}):null,
      results);
    const studio=plannerStudioEditor.mount({
      event,card,guests:plan.guests,planId,latest:()=>plan,run:action,
      save:(value,message)=>save({card:{...plan.card,studio:value}},message),
      ensure:ensureGuestInvite,link:invitationUrl,download,sharing,
      showPublishedSend:()=>{sendDesignByEvent.set(planId,'default');render();},
    });
    return el('div',{class:'invitation-layout'},studio,
      el('details',{class:'panel studio-event-details'},el('summary',{},'Event details'),eventDetailsForm()));
  }
  async function generateInvites(guestIds,designId) {
    plan=await invitationRequest('/owned/'+plan._id+'/invitations','POST',{guestIds,revision:plan.revision,...(designId!==undefined?{designId}:{})});
    render();notice('Invitation links are ready.');shareFeedback('Invitation links are ready.');
    return plan;
  }
  function checklistView() {
    const ordered=[...plan.tasks].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
    const done=ordered.filter(task=>task.done).length;
    const visible=ordered.filter(task=>taskFilter==='All'||task.done===(taskFilter==='Done'));
    const editor=taskEdit;
    return el('div',{},
      el('div',{class:'section-heading'},section(done+' of '+ordered.length+' completed'),
        button('+ Add task',()=>{taskEdit={};render();},{class:'primary'})),
      el('progress',{value:done,max:ordered.length||1,'aria-label':'Checklist progress'}),
      editor ? panel(section(editor.id?'Edit task':'Add task'),form([
        input('title','Task',{maxlength:120,required:true,value:editor.title}),
        input('date','Due date',{type:'date',value:editor.date}),
      ],values=>save({tasks:editor.id?plan.tasks.map(item=>item.id===editor.id?{...item,...values}:item):
        [...plan.tasks,{...values,id:id(),done:false}]})),
        toolbar(button('Cancel',()=>{taskEdit=null;render();}),editor.id ? button('Remove',()=>action(()=>
          save({tasks:plan.tasks.filter(item=>item.id!==editor.id)})),{class:'danger'}):null)) : null,
      el('div',{class:'chips',role:'group','aria-label':'Filter tasks'},['All','To do','Done'].map(value=>
        button(value,()=>{taskFilter=value;render();},{'aria-pressed':String(value===taskFilter)}))),
      panel(visible.length?visible.map(task=>el('div',{class:'list-row'},
        el('label',{class:task.done?'done':undefined},el('input',{type:'checkbox',checked:task.done,onchange:e=>void action(()=>save({tasks:plan.tasks.map(item=>item.id===task.id?{...item,done:e.target.checked}:item)}))}),
          el('span',{},task.title,el('small',{},task.date||'No due date'))),
        button('Edit',()=>{taskEdit=task;render();}))):info(ordered.length?'No tasks in this view.':'Add a task to start your timeline.')),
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
  async function cardImage(event,card,guest,url='') {
    if(card.studio?.published)return plannerStudioRenderer.imageBlob(card.studio.published,event,guest,url);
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
    if(bridge()){send({type:'pdf',name,html});notice('Opening PDF export…');return;}
    const printArea=el('section',{id:'planner-print'});
    printArea.innerHTML=markup;
    document.body.append(printArea);
    window.addEventListener('afterprint',()=>printArea.remove(),{once:true});
    try { window.print(); } finally { printArea.remove(); }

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
  async function clearLegacyOrganizerSession() {
    const response=await fetch('/auth/planner-organizer-signout',{method:'POST',credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw new Error('Could not clear the old session. Please try again.');
  }
  async function disconnectBrowserSession() {
    const response=await fetch('/event-planner/invitation/browser-session/disconnect',{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:'{}'
    });
    if(!response.ok)throw new Error('Could not disconnect browser. Please try again.');
  }
  function disconnectedView(expired) {
    title.textContent='Invitation';
    content.replaceChildren(panel(section(expired?'Browser connection expired':'Browser disconnected'),
      info('Open Organizer Preview in WEncia and choose Connect browser to reconnect.'),
      expired?button('Continue as guest',()=>action(async()=>{await disconnectBrowserSession();await publicInvite();}),{class:'text-button'}):null));
  }
  async function publicInvite(verified) {
    let current=verified;
    if(!current){
      try { current=await request('/invitation','GET',undefined,inviteKey); }
      catch(error) {
        if(error.code==='BROWSER_SESSION_EXPIRED'){disconnectedView(true);return;}
        if(error.statusCode!==401&&error.statusCode!==403)throw error;
        await clearLegacyOrganizerSession();
        current=await request('/invitation','GET',undefined,inviteKey);
      }
    }
    title.textContent='Invitation';
    const language=current.card.studio?.published?.language||current.card.language;
    const ur=language==='ur';
    const accepted=current.status==='Confirmed';
    const locked=accepted||current.status==='Declined';
    const submit=state=>action(async()=>{
      try { await request('/invitation','POST',{status:state},inviteKey); }
      catch(error){if(error.code==='BROWSER_SESSION_EXPIRED'){disconnectedView(true);return;}throw error;}
      await publicInvite();
    });
    const statusLabel=invitationStatus(current);
    const organizerResponse=()=>el('section',{class:'public-rsvp organizer-response','aria-label':'Organizer preview'},
      el('div',{class:'organizer-preview-header'},
        section('Organizer preview'),
        button(tileIcon('M20 7v5h-5M4 17v-5h5M5 9a8 8 0 0 1 13-4l2 3M19 15a8 8 0 0 1-13 4l-2-3'),()=>action(async()=>{
          await publicInvite();shareFeedback('RSVP refreshed.');
        }),{class:'organizer-refresh','aria-label':'Refresh RSVP',title:'Refresh RSVP'})),
      el('div',{class:'organizer-preview-guest'},
        el('div',{},el('small',{},'Guest'),el('strong',{},current.guest)),
        el('span',{class:'studio-guest-status '+statusLabel.toLowerCase(),role:'status'},statusLabel)),
      info(locked?'Your guest has responded.':statusLabel==='Sent'?'Waiting for the guest to respond.':'Invitation not yet marked as sent.'),
      button('Share invitation',()=>action(()=>shareLink(guestInviteLabel(current.event,current.guest),invitationUrl({invite:inviteKey}),true)),{class:'primary'}),
      button('Disconnect browser',()=>action(async()=>{await disconnectBrowserSession();disconnectedView(false);}),{class:'text-button'}));
    const response=current.organizer?organizerResponse():locked?el('section',{class:'public-rsvp public-rsvp-result '+(accepted?'accepted':'declined'),role:'status'},
      tileIcon(accepted?'M5 12l4 4L19 6':'M6 6l12 12M18 6L6 18'),
      el('h2',{},accepted?(ur?'دعوت قبول کر لی گئی':'Invitation accepted!'):(ur?'دعوت سے معذرت':'Invitation declined')),
      info(accepted?(ur?'ہم آپ کے منتظر ہیں۔':'We look forward to celebrating with you.'):(ur?'اطلاع دینے کا شکریہ۔':'Thank you for letting us know.')),
      el('div',{class:'public-rsvp-lock'},tileIcon('M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4'),ur?'آپ کا جواب محفوظ ہو گیا ہے۔':'Your response has been recorded.'),
      info(ur?'جواب تبدیل نہیں کیا جا سکتا۔':'RSVP cannot be changed.')):
      el('section',{class:'public-rsvp'},tileIcon('M3 5h18v14H3zM3 6l9 7 9-7'),
        el('h2',{},ur?'کیا آپ ہمارے ساتھ شامل ہوں گے؟':'Will you be joining us?'),
        info(ur?'براہ کرم اپنی شرکت کی تصدیق کریں۔':'Please confirm your attendance.'),
        button(ur?'دعوت قبول کریں':'Accept invitation',()=>submit('Confirmed'),{class:'primary'}),
        button(ur?'دعوت سے معذرت':'Decline invitation',()=>submit('Declined')),
        info(ur?'آپ صرف ایک بار جواب دے سکتے ہیں۔':'You can respond only once.'));
    content.replaceChildren(el('div',{},cardPreview(current.event,current.card,current.guest,location.href),
      current.event.venue?el('a',{class:'studio-venue-link',href:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(current.event.venue),target:'_blank',rel:'noopener noreferrer'},'View venue on map'):null,
      current.organizer?null:el('div',{class:'organizer-entry'},info((ur?'دعوت برائے: ':'Invitation for: ')+current.guest)),
      response));
  }

  async function startDashboard() {
    content.replaceChildren(panel(info('Loading your events…')));
    try { await list(); }
    catch(error) {
      content.replaceChildren(panel(info('Could not load your events. Please try again.'),
        button('Try again',()=>action(startDashboard),{class:'primary'})));
      throw error;
    }
  }
  async function startInvitationTarget(target) {
    content.replaceChildren(panel(info('Loading invitation…')));
    try {
      const next=await request('/owned/'+target.plannerId);
      const guest=next.guests.find(row=>row.id===target.guestId&&row.invite===target.key);
      if(!guest)throw new Error('This invitation is no longer available.');
      // Prepare event selection and the existing private organizer view, not the public RSVP page.
      plan=next;
      tab='Guests';
      await list();
      await organizerInvitationPreview(guest.id);
    } catch(error) {
      content.replaceChildren(panel(info('Could not open this invitation.'),button('Try again',()=>action(()=>startInvitationTarget(target)),{class:'primary'})));
      throw error;
    }
  }
  window.startWenciaPlanner = (value,target) => {
    if(shortKind||shared||inviteKey||typeof value!=='string')return;
    token=value;
    if(initialised)return;
    initialised=true;
    if(target&&/^[a-f0-9]{24}$/i.test(target.plannerId)&&typeof target.guestId==='string'&&validKey(target.key)) {
      void action(()=>startInvitationTarget(target));
    } else void action(startDashboard);
  };
  window.addEventListener('message',event=>{
    if(event.source===window.parent&&event.data?.wenciaPlannerSession) window.startWenciaPlanner(event.data.wenciaPlannerSession);
  });
  document.addEventListener('message',event=>{
    try { window.startWenciaPlanner(JSON.parse(event.data).wenciaPlannerSession); } catch { /* Ignore other bridge messages. */ }
  });
  // Opening another capability on the same preview path must never reuse
  // the previously loaded guest list or role from the old fragment.
  window.addEventListener('hashchange',()=>{
    const next=new URLSearchParams(location.hash.slice(1));
    if(shortKind||shared||inviteKey||next.has('list')||next.has('invite'))location.reload();
  });
  if(inviteKey)void action(publicInvite);
  else if(shared)void action(()=>load(shareId));
  else if(shortKind)content.replaceChildren(panel(info('This sharing link is incomplete. Ask the sender for the full link.')));
  else {
    content.replaceChildren(info('Open Planner in the WEncia app to manage your events.'));
    if(bridge())send({type:'ready'});
    else if(window.parent!==window)send({type:'ready'});
  }
})();
