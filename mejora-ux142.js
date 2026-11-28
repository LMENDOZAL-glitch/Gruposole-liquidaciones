/* SOLE UX142 · mejora continua. Solo añade interfaz y reutiliza los controles nativos de seguimiento.
   No modifica cálculos, catálogos, documentos, permisos ni sincronización. */
(function () {
'use strict';
const $=id=>document.getElementById(id);
const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').trim().toUpperCase();
const canon=s=>typeof window.canonicalClaimNo==='function'?window.canonicalClaimNo(s):norm(s);
const usd=v=>'USD '+Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=v=>Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const date=s=>{const v=String(s||'').trim();if(/^\d{4}-\d\d-\d\d/.test(v))return v.slice(0,10);const m=v.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:''};
const shortdate=s=>date(s)?date(s).slice(8,10)+'/'+date(s).slice(5,7)+'/'+date(s).slice(0,4):'Sin programar';
const closed=s=>['CONCLUIDO','CERRADO'].includes(norm(s));
const isReady=()=>Boolean(window.soleV126Online?.estado?.ready);
const editable=()=>isReady()&&!window.soleV126Online?.estado?.conflict&&!window.soleV126Online?.estado?.busy;
const PAUSE=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let currentFilter='accion',query='',supplier='',year='',openKey='',formKey='',busy=false,cache=[],installed=false,refreshTimer=0;
function editFor(id){
 try{if(typeof claimEdits==='undefined')return {};
  const result={};Object.keys(claimEdits||{}).forEach(key=>{if(canon(key)===canon(id))Object.assign(result,claimEdits[key])});return result;
 }catch(_){return {}}
}
function defect(c){
 const row=Array.isArray(c.rows)?c.rows:[];
 const p=String(c.problem||c.defect||c.observations||row.map(x=>x.defect||x.problem||'').filter(Boolean)[0]||'').trim();
 return p||'Defecto no especificado';
}
function translateKnown(x){
 return String(x||'').replace(/\bscratch(?:es)?,?\s*found\s*(\d+)\s*pcs?\b/gi,(_,n)=>'Rayaduras: '+n+' unidad(es)')
 .replace(/\bdirty,?\s*found\s*(\d+)\s*pcs?\b/gi,(_,n)=>'Suciedad: '+n+' unidad(es)')
 .replace(/\bdent(?:s)?,?\s*found\s*(\d+)\s*pcs?\b/gi,(_,n)=>'Abolladuras: '+n+' unidad(es)');
}
function records(){
 let raw=[];
 try{if(typeof productClaimData==='function')raw.push(...productClaimData().map(c=>({c,t:'PRODUCTO'})))}catch(e){console.warn('UX142 productos',e)}
 try{if(typeof boxClaimData==='function')raw.push(...boxClaimData().map(c=>({c,t:'CAJAS'})))}catch(e){console.warn('UX142 cajas',e)}
 const m=new Map();
 for(const {c,t} of raw){
  if(!c?.claim)continue;
  try{
   const v=typeof applyClaimEdit==='function'?applyClaimEdit(c):c;
   const id=canon(v.claim),ed=editFor(id),a=Math.max(0,Number(v.amount)||0);
   const recovered=typeof compSum==='function'?Math.max(0,Number(compSum(v.claim))||0):0;
   const balance=Math.max(0,a-recovered),done=closed(v.status),next=date(ed.nextFollowUpDate||v.nextFollowUpDate);
   const codes=[...new Set((v.rows||[]).map(x=>String(x.code||x.CODIGO||x.codigo||'').trim()).filter(Boolean))];
   const files=[...new Set((v.rows||[]).map(x=>String(x.file||x.FILE||'').trim()).filter(Boolean))];
   const notes=Array.isArray(ed.trackingEvents)?ed.trackingEvents:[];
   m.set(t+'|'+id,{key:t+'|'+id,id,type:t,supplier:String(v.supplier||'Sin proveedor'),status:v.status||'PENDIENTE',amount:a,recovered,pending:done?0:balance,loss:done?balance:0,done,followDate:next,late:!done&&!!next&&next<today(),unscheduled:!done&&!next,ed,codes,files,problem:defect(v),history:notes,raw:v});
  }catch(e){console.warn('UX142 registro',e)}
 }
 return [...m.values()];
}
function searched(r){
 const terms=[r.id,r.supplier,r.status,r.problem,...r.files,...r.codes].join(' ').toUpperCase();
 if(query&&!terms.includes(query.toUpperCase()))return false;
 if(supplier&&r.supplier!==supplier)return false;
 if(year&&!r.id.startsWith(year+'-'))return false;
 if(currentFilter==='vencidos'&&!r.late)return false;
 if(currentFilter==='abiertas'&&r.done)return false;
 if(currentFilter==='norec'&&r.loss<=0)return false;
 if(currentFilter==='cerradas'&&!r.done)return false;
 if(currentFilter==='accion'&&r.done)return false;
 return true;
}
function stage(r){return r.done?'Concluida':r.late?'Vencido':norm(r.status)==='PROCESO'?'En proceso':'Pendiente'}
function priority(r){return (r.late?5:r.unscheduled?3:0)*1e9+(r.pending||0)}
function metric(key,value,hint,cls){
 return '<button class="ux142-metric '+(cls||'')+'" type="button" data-filter="'+key+'" aria-pressed="'+(currentFilter===key)+'"><span>'+({abiertas:'Saldo por recuperar',vencidos:'Seguimientos vencidos',norec:'Saldo no recuperado',cerradas:'Recuperación acumulada'}[key]||key)+'</span><strong>'+value+'</strong><small>'+hint+'</small></button>';
}
function show(){
 const root=$('ux142Board');if(!root)return;
 const status=$('ux142Status');
 if(!isReady()){
  status.textContent='Conectando con las liquidaciones autorizadas. No se presentan datos incompletos.';
  status.classList.add('warn');
  $('ux142Metrics').innerHTML='';
  $('ux142Priority').innerHTML='<div class="ux142-empty">Esperando datos de la sesión…</div>';
  $('ux142Providers').innerHTML='';
  $('ux142List').innerHTML='';
  return;
 }
 const st=window.soleV126Online?.estado||{};
 status.textContent=st.conflict?'Conflicto de sincronización: no edites hasta resolverlo':st.dirty?'Cambios locales pendientes de confirmar en la nube':'Datos de liquidaciones cargados en tu sesión autorizada';
 status.classList.toggle('warn',Boolean(st.dirty||st.conflict));
 cache=records();const open=cache.filter(r=>!r.done);const amt=cache.reduce((s,r)=>s+r.amount,0),rec=cache.reduce((s,r)=>s+r.recovered,0);
 const pending=open.reduce((s,r)=>s+r.pending,0),loss=cache.reduce((s,r)=>s+r.loss,0),overdue=open.filter(r=>r.late);
 const rate=amt?Math.round(rec/amt*1000)/10:0;
 $('ux142Metrics').innerHTML=metric('abiertas',usd(pending),open.length+' liquidaciones abiertas')+
 metric('vencidos',String(overdue.length),open.filter(r=>r.followDate===today()).length+' programadas hoy','danger')+
 metric('norec',usd(loss),cache.filter(r=>r.loss>0).length+' cierres con diferencia','warning')+
 metric('cerradas',rate.toLocaleString('es-PE')+'%',usd(rec)+' recuperados','success');
 const next=open.slice().sort((a,b)=>priority(b)-priority(a)).slice(0,5);
 $('ux142Priority').innerHTML=next.length?next.map(r=>'<button type="button" class="ux142-priority" data-jump="'+esc(r.key)+'"><i class="ux142-dot '+(r.late?'late':r.unscheduled?'none':'')+'"></i><span class="ux142-prio-info"><b>'+esc(r.id)+' · '+esc(r.supplier)+'</b><small>'+(r.late?'Seguimiento vencido':r.unscheduled?'Sin fecha de próximo contacto':'Próximo: '+shortdate(r.followDate))+'</small></span><strong>'+usd(r.pending)+'</strong></button>').join(''):'<p class="ux142-empty">Sin liquidaciones abiertas.</p>';
 const groups=new Map();open.forEach(r=>{if(r.pending>0)groups.set(r.supplier,(groups.get(r.supplier)||0)+r.pending)});
 const top=[...groups].sort((a,b)=>b[1]-a[1]).slice(0,5),max=top[0]?.[1]||1;
 $('ux142Providers').innerHTML=top.length?top.map(([s,n])=>'<div class="ux142-provider"><b title="'+esc(s)+'">'+esc(s)+'</b><span class="ux142-bar"><i style="width:'+(100*n/max).toFixed(1)+'%"></i></span><strong>'+usd(n)+'</strong></div>').join(''):'<p class="ux142-empty">Sin saldos por proveedor.</p>';
 const sup=$('ux142Supplier'),saved=sup.value,allSup=[...new Set(cache.map(r=>r.supplier))].sort();
 sup.innerHTML='<option value="">Todos los proveedores</option>'+allSup.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
 sup.value=allSup.includes(saved)?saved:'';supplier=sup.value;
 const years=[...new Set(cache.map(r=>r.id.match(/^(\d{4})-/)?.[1]).filter(Boolean))].sort().reverse(),oldYear=$('ux142Year').value;
 $('ux142Year').innerHTML='<option value="">Todos los años</option>'+years.map(x=>'<option value="'+x+'">'+x+'</option>').join('');
 $('ux142Year').value=years.includes(oldYear)?oldYear:'';year=$('ux142Year').value;
 $('ux142Total').textContent=cache.length+' expedientes';
 list();
}
function singleDetail(r){
 const last=r.history.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))[0];
 const reason=String(r.ed.nonRecoveryReason||'').trim();
 const n=(label,amount)=>'<div><small>'+label+'</small><b>'+usd(amount)+'</b></div>';
 return '<div class="ux142-money">'+n('Monto solicitado',r.amount)+n('Recuperado',r.recovered)+n('Pendiente',r.pending)+n('No recuperado',r.loss)+'</div>'+
 '<div class="ux142-note"><b>Defecto / observación</b>'+esc(translateKnown(r.problem))+'</div>'+
 (r.codes.length?'<div class="ux142-note"><b>Códigos</b>'+esc(r.codes.join(' · '))+'</div>':'')+
 (r.files.length?'<div class="ux142-note"><b>FILE</b>'+esc(r.files.join(' · '))+'</div>':'')+
 (last?'<div class="ux142-note"><b>Último seguimiento · '+shortdate(last.date)+'</b>'+esc(last.note||last.type||'')+'</div>':'')+
 (r.loss>0?'<div class="ux142-note"><b>Motivo del saldo no recuperado</b>'+(reason?esc(reason):'Aún no registrado')+'</div>':'')+
 '<div class="ux142-detail-actions"><button type="button" class="ux142-btn" data-follow="'+esc(r.key)+'">'+(formKey===r.key?'Ocultar seguimiento':'Seguimiento rápido')+'</button><button type="button" class="ux142-btn" data-edit="'+esc(r.key)+'">Editar liquidación</button><button type="button" class="ux142-btn" data-pdf="'+esc(r.key)+'">Generar PDF</button></div>'+
 (formKey===r.key?formHTML(r):'');
}
function formHTML(r){
 return '<form class="ux142-form" data-form="'+esc(r.key)+'"><h4>Actualizar · '+esc(r.id)+'</h4><div class="ux142-form-grid">'+
 '<label>Estado<select name="estado"><option value="PENDIENTE"'+(norm(r.status)==='PENDIENTE'?' selected':'')+'>Pendiente</option><option value="PROCESO"'+(norm(r.status)==='PROCESO'?' selected':'')+'>En proceso</option><option value="CONCLUIDO"'+(r.done?' selected':'')+'>Concluido</option></select></label>'+
 '<label>Próximo seguimiento<input type="date" name="fecha" value="'+esc(r.followDate)+'"></label></div>'+
 '<label>Nota / siguiente acción (opcional)<textarea name="nota" placeholder="Ej. Proveedor confirma respuesta el próximo lunes"></textarea></label>'+
 ((r.pending>0||r.loss>0)?'<label>Motivo de no recuperación (si se cierra con saldo)<textarea name="motivo" placeholder="Explica la diferencia antes de concluir">'+esc(r.ed.nonRecoveryReason||'')+'</textarea></label>':'')+
 '<div class="ux142-form-foot"><small>Se utilizará el seguimiento original y su sincronización.</small><button type="submit" class="ux142-btn primary">Guardar seguimiento</button></div><p class="ux142-form-msg" role="status"></p></form>';
}
function list(){
 const filtered=cache.filter(searched).sort((a,b)=>Number(b.late)-Number(a.late)||b.pending-a.pending||b.id.localeCompare(a.id));
 $('ux142Visible').textContent=filtered.length+' visibles';
 $('ux142Board').querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.tab===currentFilter)));
 $('ux142List').innerHTML=filtered.length?filtered.map(r=>{
  const expanded=r.key===openKey;
  return '<div class="ux142-item"><div class="ux142-item-main" data-open="'+esc(r.key)+'" role="button" tabindex="0" aria-expanded="'+expanded+'"><div><b>'+esc(r.id)+'</b><small>'+esc(r.type==='CAJAS'?'Cajas':'Producto')+(r.codes.length?' · '+esc(r.codes[0]):'')+'</small></div><div><b>'+esc(r.supplier)+'</b><small>'+esc(translateKnown(r.problem).slice(0,85))+'</small></div><div><strong>'+usd(r.done?r.loss:r.pending)+'</strong><small>'+(r.done?'No recuperado':'Por recuperar')+'</small></div><div><span class="ux142-chip '+(r.done?'done':r.late?'late':'')+'">'+stage(r)+'</span><small>'+shortdate(r.followDate)+'</small></div><div class="ux142-item-actions"><button class="ux142-btn" type="button" data-follow="'+esc(r.key)+'">Seguimiento</button></div></div><div class="ux142-detail"'+(expanded?'':' hidden')+'>'+singleDetail(r)+'</div></div>';
 }).join(''):'<div class="ux142-empty">No hay liquidaciones para los filtros seleccionados.</div>';
}
function getRecord(k){return cache.find(x=>x.key===k)}
function showRecord(key,forceForm){
 const r=getRecord(key);if(!r)return;
 openKey=(openKey===key&&!forceForm)?'':key;formKey=forceForm?(formKey===key?'':key):'';
 if(forceForm)openKey=key;
 list();const el=$('ux142List').querySelector('[data-open="'+CSS.escape(key)+'"]');
 el?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function navigate(type){
 $('ux142Menu').hidden=true;
 try{
  if(type==='CAJAS'){if(typeof window.uiNavigate==='function')window.uiNavigate('boxes');else if(typeof go==='function')go('boxes');return}
  if(type==='EXCEL'){if(typeof window.uiNavigate==='function')window.uiNavigate('excelqueue');else if(typeof go==='function')go('quality');return}
  if(typeof window.uiNavigate==='function')window.uiNavigate('productclaims');else if(typeof go==='function')go('productclaims');
  if(typeof newProductClaim==='function')newProductClaim();
  if(typeof setProductClaimMode==='function')setProductClaimMode(type==='DEVOLUCION'?'DEVOLUCION':'REPROCESO');
 }catch(e){console.error(e);alert('No se pudo iniciar el formulario. Utiliza la navegación original.')}
}
function recordNative(r){
 try{
  if(r.type==='PRODUCTO'&&typeof window.editProductClaimFull==='function')window.editProductClaimFull(r.id);
  else if(typeof openClaimEditor==='function')openClaimEditor(r.id);
  else window.soleOpenRegistry?.();
 }catch(e){console.error(e);alert('No se pudo abrir la edición desde el resumen. Usa el Registro de liquidaciones.')}
}
function pdf(r){
 try{if(typeof window.soleGenerarPdfRegistro==='function')window.soleGenerarPdfRegistro(r.id);
 else{window.soleOpenRegistry?.();alert('Genera el PDF desde la tarjeta original.')}}catch(e){console.error(e);alert('No se pudo generar el PDF. Usa la opción del Registro.')}
}
async function q128Host(r){
 if(typeof setClaimView==='function')setClaimView(r.type);
 ['claimSearch','claimSupplier','claimStatus','claimBrand','claimYear'].forEach(id=>{const el=$(id);if(el&&el.value){el.value=''}});
 if(typeof renderClaims==='function')renderClaims();
 for(let i=0;i<12;i++){
  const h=[...document.querySelectorAll('#claimList .q128[data-claim]')].find(x=>canon(x.dataset.claim)===r.id);
  if(h)return h;await PAUSE(100);
 }
 throw Error('No encontré el seguimiento nativo para este registro.');
}
async function saveFollow(form,r){
 const msg=form.querySelector('.ux142-form-msg'),button=form.querySelector('[type=submit]');
 if(busy)return;
 if(!editable()){msg.textContent='Esperando conexión de Firebase, o existe una sincronización pendiente. No se guardó nada.';return}
 const status=form.elements.estado.value,dt=form.elements.fecha.value,nota=form.elements.nota.value.trim(),reason=form.elements.motivo?.value?.trim()||'';
 if(closed(status)&&Math.max(0,r.amount-r.recovered)>0&&!reason){msg.textContent='Debes registrar el motivo antes de concluir con monto no recuperado.';return}
 if(!nota && status===norm(r.status) && dt===r.followDate && reason===String(r.ed.nonRecoveryReason||'').trim()){msg.textContent='No hay cambios para guardar.';return}
 busy=true;button.disabled=true;msg.textContent='Aplicando cambios con el seguimiento original…';
 try{
  let host=await q128Host(r);
  if(nota){
   const toggle=host.querySelector('[data-action=toggle]');
   if(host.querySelector('.q128-panel')?.hidden)toggle?.click();
   await PAUSE(80);
   host=await q128Host(r);
   const noteEl=host.querySelector('[data-draft=note]'),dateEl=host.querySelector('[data-draft=date]'),save=host.querySelector('[data-action=save]');
   if(!noteEl||!save)throw Error('No se pudo abrir el editor nativo de notas.');
   noteEl.value=nota;noteEl.dispatchEvent(new Event('input',{bubbles:true}));
   if(dateEl){dateEl.value=today();dateEl.dispatchEvent(new Event('change',{bubbles:true}))}
   save.click();await PAUSE(130);
  }
  host=await q128Host(r);
  const next=host.querySelector('[data-field=nextFollowUpDate]');
  if(dt!==r.followDate){if(!next)throw Error('No está disponible la fecha de seguimiento nativa.');next.value=dt;next.dispatchEvent(new Event('change',{bubbles:true}));await PAUSE(110)}
  if(reason!==String(r.ed.nonRecoveryReason||'').trim()){
   if(typeof claimEdits==='undefined'||typeof KCLAIMEDITS==='undefined')throw Error('No está disponible el almacén de motivos.');
   const k=Object.keys(claimEdits||{}).find(x=>canon(x)===r.id)||r.id;
   claimEdits[k]={...(claimEdits[k]||{}),nonRecoveryReason:reason,nonRecoveryReasonUpdatedAt:new Date().toISOString()};
   localStorage.setItem(KCLAIMEDITS,JSON.stringify(claimEdits));
   if(typeof qaMarkDirty==='function')qaMarkDirty('Motivo no recuperado '+r.id);
  }
  if(status!==norm(r.status)){
   if(typeof window.v77SetStatus!=='function')throw Error('No está disponible el control original de estado.');
   window.v77SetStatus(r.id,status);
  }
  const online=window.soleV126Online;
  if(typeof online?.guardar==='function'){
   const ok=await online.guardar();
   if(ok!==true)throw Error('La información local cambió, pero Firebase no confirmó la sincronización. Revisa la conexión antes de salir.');
  }
  formKey='';openKey=r.key;show();
  const box=$('ux142List').querySelector('.ux142-item .ux142-detail:not([hidden])');
  if(box){const p=document.createElement('p');p.className='ux142-alert';p.textContent='Seguimiento guardado. Verifica el estado de sincronización mostrado arriba.';box.prepend(p)}
 }catch(e){console.error('[SOLE UX142]',e);msg.textContent=String(e.message||e)}
 finally{busy=false;if(button.isConnected)button.disabled=false}
}
function install(){
 if(installed)return true;
 const ov=$('overview');
 if(!ov||!$('claimList')||typeof productClaimData!=='function'||typeof boxClaimData!=='function')return false;
 installed=true;
 const legacy=document.createElement('div');legacy.className='ux142-old-content';
 while(ov.firstChild)legacy.appendChild(ov.firstChild);
 const original=document.createElement('details');original.className='ux142-original';
 const sum=document.createElement('summary');sum.textContent='Ver panel de análisis completo y reportes anteriores';
 original.append(sum,legacy);
 const board=document.createElement('div');board.className='ux142';board.id='ux142Board';
 board.innerHTML='<div class="ux142-head"><div><div class="ux142-eyebrow">Grupo Sole · Control de Calidad</div><h2>Liquidaciones que requieren acción</h2><p>Identifica montos, responsables y próximos pasos sin salir del resumen.</p></div><div class="ux142-actions"><button type="button" class="ux142-btn" id="ux142Refresh">Actualizar</button><button type="button" class="ux142-btn" id="ux142Registry">Registro completo</button><div class="ux142-new"><button type="button" class="ux142-btn primary" id="ux142New">+ Nueva liquidación</button><div class="ux142-menu" id="ux142Menu" hidden><button type="button" data-new="REPROCESO">Reproceso de producto<small>Uno o varios códigos en un caso</small></button><button type="button" data-new="DEVOLUCION">Devolución de cliente<small>Con repuestos y productos</small></button><button type="button" data-new="CAJAS">Liquidación de cajas<small>Usar datos de descargas</small></button><button type="button" data-new="EXCEL">Seleccionar desde Excel<small>Base de productos</small></button></div></div></div></div>'+
 '<p class="ux142-status warn" id="ux142Status">Cargando…</p><section class="ux142-metrics" id="ux142Metrics" aria-label="Indicadores principales"></section>'+
 '<div class="ux142-panels"><section class="ux142-panel"><div class="ux142-panel-title"><h3>Atención prioritaria</h3><small>Hasta 5 casos abiertos</small></div><div id="ux142Priority"></div></section><section class="ux142-panel"><div class="ux142-panel-title"><h3>Saldo por proveedor</h3><small>Mayores 5 saldos</small></div><div id="ux142Providers"></div></section></div>'+
 '<section class="ux142-panel" id="ux142Records"><div class="ux142-list-head"><div class="ux142-panel-title"><h3>Registro de liquidaciones</h3><small id="ux142Total"></small></div><div class="ux142-tabs"><button data-tab="accion" aria-pressed="true">Por atender</button><button data-tab="abiertas">Abiertas</button><button data-tab="vencidos">Vencidas</button><button data-tab="norec">No recuperado</button><button data-tab="cerradas">Concluidas</button><button data-tab="todas">Todas</button></div><div class="ux142-filters"><input id="ux142Query" type="search" placeholder="Número, proveedor, FILE, código o defecto" aria-label="Buscar liquidaciones"><select id="ux142Supplier" aria-label="Proveedor"><option value="">Todos los proveedores</option></select><select id="ux142Year" aria-label="Año"><option value="">Todos los años</option></select></div><small id="ux142Visible"></small></div><div id="ux142List" class="ux142-list"></div></section>';
 ov.classList.add('ux142-mounted');ov.append(board,original);
 board.addEventListener('click',e=>{
  if(busy)return;
  const b=e.target.closest('button');
  if(b){
   if(b.id==='ux142Refresh'){show();return}
   if(b.id==='ux142Registry'){window.soleOpenRegistry?.();return}
   if(b.id==='ux142New'){$('ux142Menu').hidden=!$('ux142Menu').hidden;return}
   if(b.dataset.new){navigate(b.dataset.new);return}
   if(b.dataset.filter){currentFilter=b.dataset.filter;list();$('ux142Records').scrollIntoView({block:'start',behavior:'smooth'});return}
   if(b.dataset.tab){currentFilter=b.dataset.tab;list();return}
   if(b.dataset.jump){currentFilter='todas';query='';supplier='';year='';$('ux142Query').value='';$('ux142Supplier').value='';$('ux142Year').value='';openKey=b.dataset.jump;formKey='';list();$('ux142Records').scrollIntoView({block:'start',behavior:'smooth'});return}
   if(b.dataset.follow){showRecord(b.dataset.follow,true);return}
   if(b.dataset.edit){const r=getRecord(b.dataset.edit);if(r)recordNative(r);return}
   if(b.dataset.pdf){const r=getRecord(b.dataset.pdf);if(r)pdf(r);return}
  }
  const row=e.target.closest('[data-open]');if(row&&!e.target.closest('input,select,textarea'))showRecord(row.dataset.open,false);
 });
 board.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-open]')){e.preventDefault();showRecord(e.target.dataset.open,false)}});
 board.addEventListener('input',e=>{if(e.target.id==='ux142Query'){query=e.target.value.trim();list()}});
 board.addEventListener('change',e=>{if(e.target.id==='ux142Supplier'){supplier=e.target.value;list()}if(e.target.id==='ux142Year'){year=e.target.value;list()}});
 board.addEventListener('submit',e=>{const form=e.target.closest('[data-form]');if(!form)return;e.preventDefault();const r=getRecord(form.dataset.form);if(r)saveFollow(form,r)});
 document.addEventListener('click',e=>{if(!e.target.closest('.ux142-new')&&$('ux142Menu'))$('ux142Menu').hidden=true});
 window.addEventListener('focus',()=>{if(!busy)show()});
 show();refreshTimer=setInterval(()=>{if(ov.classList.contains('active')&&!busy&&!$('ux142Board').querySelector('[data-form]:focus-within'))show()},12000);
 return true;
}
let tries=0;function boot(){if(install())return;if(++tries<90)setTimeout(boot,250)}
if(document.readyState==='complete')setTimeout(boot,3400);
else window.addEventListener('load',()=>setTimeout(boot,3400));
})();