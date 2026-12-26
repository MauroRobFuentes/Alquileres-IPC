// Alquileres IPC — interfaz
{

/*CALC*/
const MES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const mi=s=>{const r=/^(\d{4})-(\d{1,2})/.exec(String(s||''));return r&&+r[2]>=1&&+r[2]<=12?(+r[1])*12+(+r[2]-1):null};
const ms=m=>`${Math.floor(m/12)}-${String(m%12+1).padStart(2,'0')}`;
const mn=m=>`${MES[m%12]} ${Math.floor(m/12)}`;
const mns=m=>`${MES[m%12].slice(0,3)} ${Math.floor(m/12)}`;
function series(d){const o={},s=mi(d&&d.start);if(s==null||!Array.isArray(d.v))return o;d.v.forEach((x,i)=>{const n=Number(x);if(isFinite(n)&&n>0)o[s+i]=n});return o}
function index(official,manual){
  const v={...official},man=new Set();let last=Math.max(...Object.keys(v).map(Number));
  Object.entries(manual||{}).map(([k,p])=>[mi(k),Number(p)]).filter(([m,p])=>m!=null&&isFinite(p)).sort((a,b)=>a[0]-b[0])
    .forEach(([m,p])=>{if(m===last+1){v[m]=v[last]*(1+p/100);man.add(m);last=m}});
  return {v,man,last};
}
// Proyección de un aumento cuyo período no está completo: monto con lo publicado y estimación
// suponiendo que cada mes que falta repite la última variación mensual publicada.
function proy(I,a,b,prev){
  const lastA=Math.min(I.last,b),va=I.v[a];
  const parcial=va&&lastA>a?I.v[lastA]/va-1:null,publicados=parcial==null?0:lastA-a,faltan=(b-a)-publicados;
  const g=I.v[I.last]/I.v[I.last-1]-1,est=(1+(parcial||0))*Math.pow(1+g,faltan)-1;
  return {parcial,publicados,faltan,g,est,montoParcial:parcial==null?null:Math.round(prev*(1+parcial)),montoEst:Math.round(prev*(1+est))};
}
function calc(t,I,NOW){
  // Período sin cargo: el contrato empieza en t.inicio, pero el alquiler y los aumentos corren desde el mes siguiente a sinCargo.hasta.
  const G=t.sinCargo&&mi(t.sinCargo.hasta),M0=mi(t.inicio);
  if(G!=null&&G>=M0){const D0=+t.duracion||0;const c=calc({...t,sinCargo:null,inicio:ms(G+1),duracion:D0?Math.max(1,M0+D0-(G+1)):0},I,NOW);c.gracia={desde:M0,hasta:G,motivo:String(t.sinCargo.motivo||'')};c.m0Contrato=M0;if(NOW>=M0&&NOW<=G)c.enGracia=true;return c}
  const m0=mi(t.inicio),p=Math.max(1,+t.periodo||4),L=+t.rezago===2?2:1,D=+t.duracion||0;let end=D?m0+D:Infinity;
  const R=t.rescision&&mi(t.rescision.ultimo);if(R!=null&&R>=m0)end=Math.min(end,R+1);
  const steps=[{desde:m0,monto:Math.round(+t.monto),r:null}];let pend=null,next=null;
  for(let k=1;k<600;k++){
    const mk=m0+k*p;if(mk>=end)break;
    const a=mk-p-L,b=mk-L,va=I.v[a],vb=I.v[b],prev=steps[steps.length-1].monto;
    const manual=[...Array(p).keys()].some(i=>I.man.has(a+1+i));
    if(mk>NOW){
      const lastA=Math.min(I.last,b);
      next={mes:mk,a,b,p,proy:proy(I,a,b,prev),exacto:va&&vb?{monto:Math.round(prev*vb/va),r:vb/va-1,manual}:null,
        parcial:va&&lastA>a?I.v[lastA]/va-1:null,publicados:Math.max(0,lastA-a)};
      break;
    }
    if(!va||!vb){pend={mes:mk,falta:vb?a:Math.max(I.last+1,a),a,b,proy:proy(I,a,b,prev)};break}
    steps.push({desde:mk,monto:Math.round(prev*vb/va),r:vb/va-1,a,b,manual});
  }
  const prev=(Array.isArray(t.anteriores)?t.anteriores:[]).filter(a=>a&&mi(a.inicio)!=null&&+a.monto>0).map(a=>calc(a,I,NOW));
  return {m0,p,end:end===Infinity?null:end,steps,vig:steps[steps.length-1],pend,next,activo:m0<=NOW&&NOW<end,futuro:m0>NOW,prev,resc:R!=null&&R>=m0?R:null};
}
/*ENDCALC*/
// Si el contrato actual fue renovado y el nuevo todavía no empezó, se muestra el vigente y el nuevo queda como "renov".
// Inquilino archivado: se calculan sus meses solo hasta el mes en que se archivó (c.tope).
function calcT(t,I,NOW){const c=calcContrato(t,I,NOW),m=t.archivado?mi(t.archivado):null;if(m!=null)c.tope=m;return c}
function calcContrato(t,I,NOW){
  const c=calc(t,I,NOW);if(!(c.futuro&&c.prev.length))return c;
  const cur=c.prev.find(p=>NOW>=p.m0&&(p.end==null||NOW<p.end))||c.prev[c.prev.length-1];
  return {...cur,prev:[...c.prev.filter(p=>p!==cur),c],renov:c};
}
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ars=n=>'$ '+Math.round(n).toLocaleString('es-AR');
const pc=x=>(x*100).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})+' %';
const d0=new Date();let NOW=d0.getFullYear()*12+d0.getMonth();
const BASE=series(window.IPC_BASE);
const LISTA_INFORMES='https://www.indec.gob.ar/Institucional/Indec/InformesTecnicos/31';
let informes={...(window.IPC_INFORMES||{})},ipcRows=24;
const TXT_FAC_DEF='Alquiler de local comercial en calle {calle} de la ciudad de Bolívar, provincia de Buenos Aires.- Mes de {mes} del {año}.-';
const AV_DEF={aumentos:true,diasAntes:7,ipc:true,cobros:true,diaVenc:10,facturas:true};
let buscandoIpc=false,ultimaBusquedaOk=true;
let detTab='cobros',añosAbiertos=new Set();
let detalleId=null,faltanArchivos={},verTodosProx=false;
const fechaCorta=m=>`1 ${MES[m%12].slice(0,3)}${Math.floor(m/12)!==Math.floor(NOW/12)?' '+Math.floor(m/12):''}`;
function enCuanto(m){const d=new Date(),t0=new Date(d.getFullYear(),d.getMonth(),d.getDate()),t1=new Date(Math.floor(m/12),m%12,1),n=Math.round((t1-t0)/864e5);if(m===NOW||n<=0)return 'este mes';if(n===1)return 'mañana';if(n<=45)return `en ${n} días`;const k=m-NOW;return `en ${k} meses`}
let official={...BASE},offUpd=null,state={inquilinos:[],ipcManual:{},facturas:{},cobros:{},docs:{},avisados:{},prefs:{tema:'oscuro',avisos:{...AV_DEF},textoFactura:TXT_FAC_DEF}},saving=Promise.resolve(),editing=null,undo=null,toastT=0;
// Almacenamiento: en la app de escritorio usa el archivo local (window.api); en un navegador o celular, localStorage.
const store=window.api?{
  leer:()=>window.api.leerDatos(),guardar:o=>window.api.guardarDatos(o),
  leerIpc:()=>window.api.leerIpc(),actualizarIpc:()=>window.api.actualizarIpc()
}:{
  leer:async()=>{try{return JSON.parse(localStorage.getItem('alq-ipc'))}catch(e){return null}},
  guardar:async o=>{localStorage.setItem('alq-ipc',JSON.stringify(o));return true},
  leerIpc:async()=>{try{return JSON.parse(localStorage.getItem('alq-ipc-serie'))}catch(e){return null}},
  actualizarIpc:async()=>({ok:false,error:'sin acceso directo a internet en esta versión'})
};
function norm(s){return {version:1,inquilinos:Array.isArray(s&&s.inquilinos)?s.inquilinos.filter(t=>t&&mi(t.inicio)!=null&&+t.monto>0):[],ipcManual:(s&&typeof s.ipcManual==='object'&&s.ipcManual)||{},facturas:normFact(s&&s.facturas),cobros:normCob(s&&s.cobros),docs:normDocs(s&&s.docs),avisados:(s&&s.avisados&&typeof s.avisados==='object')?s.avisados:{},prefs:{avisos:normAv(s&&s.prefs&&s.prefs.avisos),textoFactura:(s&&s.prefs&&typeof s.prefs.textoFactura==='string'&&s.prefs.textoFactura.trim())?s.prefs.textoFactura.slice(0,600):TXT_FAC_DEF,tema:['oscuro','claro','sistema'].includes(s&&s.prefs&&s.prefs.tema)?s.prefs.tema:'oscuro'}}}
function normDocs(d){const o={};if(d&&typeof d==='object')for(const [tid,l] of Object.entries(d))if(Array.isArray(l))o[tid]=l.filter(x=>x&&typeof x.archivo==='string').map(x=>({id:String(x.id||Math.random().toString(36).slice(2,9)),archivo:x.archivo,nombre:String(x.nombre||x.archivo),bytes:+x.bytes||0,subido:String(x.subido||''),contrato:/^\d{4}-\d{2}$/.test(x.contrato)?x.contrato:''}));return o}
function normCob(f){const o={};if(f&&typeof f==='object')for(const [tid,m] of Object.entries(f))if(m&&typeof m==='object')for(const [ym,x] of Object.entries(m))if((mi(ym)!=null||ym==='resc')&&x&&isFinite(+x.monto)){(o[tid]=o[tid]||{})[ym]={monto:Math.max(0,Math.round(+x.monto)),fecha:/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)?x.fecha:'',forma:String(x.forma||'').slice(0,40),nota:String(x.nota||'').slice(0,200),...(x.sinIpc?{sinIpc:true}:{})}}return o}
function normAv(a){a={...AV_DEF,...(a&&typeof a==='object'?a:{})};for(const k of ['aumentos','ipc','cobros','facturas'])a[k]=!!a[k];a.diasAntes=[3,7,15].includes(+a.diasAntes)?+a.diasAntes:7;a.diaVenc=Math.min(28,Math.max(1,parseInt(a.diaVenc,10)||10));return a}
function normFact(f){const o={};if(f&&typeof f==='object')for(const [tid,m] of Object.entries(f))if(m&&typeof m==='object')for(const [ym,x] of Object.entries(m))if((mi(ym)!=null||ym==='resc')&&x&&typeof x.archivo==='string'){(o[tid]=o[tid]||{})[ym]={archivo:x.archivo,nombre:String(x.nombre||x.archivo),bytes:+x.bytes||0,subido:String(x.subido||'')}}return o}
function save(){
  const body=JSON.parse(JSON.stringify(state));
  saving=saving.then(()=>store.guardar(body)).catch(e=>toast('No se pudo guardar: '+(e&&e.message||e)));
}
function toast(msg,undoFn){
  $('#toastMsg').textContent=msg;$('#toastBtn').hidden=!undoFn;undo=undoFn||null;$('#toast').hidden=false;
  clearTimeout(toastT);toastT=setTimeout(()=>{$('#toast').hidden=true;undo=null},undoFn?7000:4000);
}

function render(){
  const I=index(official,state.ipcManual),T=state.inquilinos;
  const lv=I.v[I.last],pv=I.v[I.last-1];
  const atras=new Date().getDate()>=16&&I.last<NOW-1;$('#ipcStatus').hidden=!(buscandoIpc||atras);if(atras&&!buscandoIpc)$('#ipcStatus').textContent=ultimaBusquedaOk?`El INDEC todavía no publicó el IPC de ${mn(NOW-1)}.`:`Falta el IPC de ${mn(NOW-1)}: no se pudo consultar la fuente oficial. Revisá la conexión.`;
  const chip=$('#ipcLine');chip.classList.toggle('warn',atras);
  chip.innerHTML=atras?`IPC <b>${mns(I.last)}</b> · falta ${MES[(NOW-1)%12].slice(0,3)}`:`IPC <b>${mns(I.last)}</b> · ${pc(lv/pv-1)}${I.man.has(I.last)?' *':''}`;
  chip.title=`${atras?$('#ipcStatus').textContent:'IPC al día'}: ${mn(I.last)}, ${pc(lv/pv-1)} mensual${I.man.has(I.last)?' (cargado a mano)':''} · INDEC${offUpd?' · actualizado '+offUpd:''}. Tocá para ver el IPC.`;
  // Los archivados no cuentan en las cifras, pendientes ni próximos aumentos: solo se listan aparte.
  const todosC=T.map(t=>({t,c:calcT(t,I,NOW)})).sort((x,y)=>String(x.t.nombre).localeCompare(String(y.t.nombre),'es')),C=todosC.filter(x=>!x.t.archivado);
  // cifras
  const act=C.filter(x=>x.c.activo),total=act.reduce((s,x)=>s+x.c.vig.monto,0),pend=C.filter(x=>x.c.pend);
  let dTot=0,dN=0;for(const {t,c} of C){const d=deuda(t,c);if(d.total>0){dTot+=d.total;dN++}}
  let espMes=0,cobMes=0;for(const {t,c} of act){espMes+=montoMes(c,NOW).monto;const x=(state.cobros[t.id]||{})[ms(NOW)];if(x)cobMes+=x.monto}
  let desdeD=null;for(const {t,c} of C){for(const m of deuda(t,c).meses)if(m!=='resc'&&(desdeD==null||m<desdeD))desdeD=m}
  const pctMes=espMes?Math.min(100,Math.round(cobMes/espMes*100)):0;
  $('#figs').innerHTML=`<div class="fig1"><span>Total mensual vigente</span><b>${ars(total)}</b><span>${act.length} ${act.length===1?'contrato':'contratos'}</span></div>`+
    `<div class="fig1"><span>Cobrado en ${MES[NOW%12]}</span><b>${ars(cobMes)} <small>de ${ars(espMes)}</small></b><div class="bar"><i style="width:${pctMes}%"></i></div></div>`+
    `<div class="fig1"><span>Por cobrar</span><b style="color:${dTot?'var(--red)':'inherit'}">${ars(dTot)}</b><span>${dTot?`${dN} ${dN===1?'inquilino':'inquilinos'}${desdeD!=null?' · desde '+mn(desdeD):''}`:'Cobros al día'}</span></div>`;

  // Para hacer: deudas (rojo), facturas que faltan y contratos por terminar (ámbar). Cada una con su botón.
  const tareas=[];let porVencer=0;
  for(const {t,c} of C){
    const id=esc(t.id),d=deuda(t,c),co=state.cobros[t.id]||{},fa=state.facturas[t.id]||{},fin=c.end!=null&&c.end<=NOW;
    const partes=[];let btn='';
    if(d.total>0){const nums=d.meses.filter(m=>m!=='resc'),uno=d.meses.length===1;
      const txt=uno?(nums.length?(difIpc(t,c,nums[0])?`Falta la diferencia de ${mn(nums[0])} por el aumento`:`Debe ${mn(nums[0])}`):'Debe el mes extra por rescisión'):`Debe ${d.meses.length} meses, desde ${mns(Math.min(...nums))}`;
      partes.push(`<span class="no">${txt}</span> <small>${ars(d.total)}</small>`);btn=uno?`<button type="button" class="sub" data-act="hcob" data-id="${id}" data-ym="${nums.length?ms(nums[0]):'resc'}">${nums.length&&co[ms(nums[0])]?'Completar cobro':'Registrar cobro'}</button>`:`<button type="button" class="sub" data-act="ver" data-id="${id}">Ver meses</button>`}
    if(!fin&&c.activo&&mesesFacturables(c).includes(NOW)&&!co[ms(NOW)]&&new Date().getDate()<state.prefs.avisos.diaVenc)porVencer++;
    const sinFac=mesesFacturables(c).filter(m=>!fa[ms(m)]);
    if(sinFac.length){const uno=sinFac.length===1;
      partes.push(`<span class="wa">${uno?`${partes.length?'falta':'Falta'} la factura de ${mn(sinFac[0])}`:`${partes.length?'faltan':'Faltan'} ${sinFac.length} facturas`}</span>`);
      if(!btn)btn=uno?`<button type="button" class="sub" data-act="hfac" data-id="${id}" data-ym="${ms(sinFac[0])}">Subir factura</button>`:`<button type="button" class="sub" data-act="ver" data-id="${id}">Ver meses</button>`}
    if(!fin&&puedeRenovar(t,c)&&c.end-NOW<=3){partes.push(`<span class="wa">${partes.length?'el':'El'} contrato termina: último mes ${mn(c.end-1)}</span>`);if(!btn)btn=`<button type="button" class="sub" data-act="renovar" data-id="${id}">Renovar</button>`}
    if(partes.length)tareas.push({o:d.total>0?0:1,t,html:partes.join('<span class="mut"> · </span>'),btn});
  }
  $('#tareasN').textContent=tareas.length?String(tareas.length):'';
  tareas.sort((a,b)=>a.o-b.o||String(a.t.nombre).localeCompare(String(b.t.nombre),'es'));
  const filaH=(t,centro,der)=>`<div class="hrow"><button type="button" class="hname" data-act="ver" data-id="${esc(t.id)}">${esc(t.nombre)}</button><div class="hdet">${centro}</div><div class="hder">${der}</div></div>`;
  $('#tareas').innerHTML=(tareas.length?tareas.map(x=>filaH(x.t,x.html,x.btn)).join(''):(C.length?'<p class="ok hvacio">Nada pendiente: cobros y facturas al día.</p>':''))
    +(porVencer?`<p class="sm mut" style="margin:10px 0 0">${porVencer===1?`1 cobro de ${MES[NOW%12]} vence`:`${porVencer} cobros de ${MES[NOW%12]} vencen`} el ${state.prefs.avisos.diaVenc}.</p>`:'');
  // Próximos aumentos (y renovaciones): uno por inquilino
  const ev=[];
  for(const {t,c} of C){
    if(c.end!=null&&c.end<=NOW)continue;
    if(c.pend)ev.push({t,m:c.pend.mes,k:'p',c,orden:0});
    else if(c.next)ev.push({t,m:c.next.mes,k:c.next.exacto?'c':'e',c,orden:1});
    else if(c.renov)ev.push({t,m:c.renov.m0,k:'r',c,orden:1});
  }
  ev.sort((x,y)=>x.orden-y.orden||x.m-y.m||String(x.t.nombre).localeCompare(String(y.t.nombre),'es'));
  const vis=verTodosProx?ev:ev.slice(0,6);
  $('#prox').innerHTML=ev.length?vis.map(e=>{const c=e.c;
    if(e.k==='p')return filaH(e.t,`<small>${mns(c.pend.mes)} · <span class="ac">esperando el IPC de ${MES[c.pend.falta%12]}</span></small>`,c.pend.proy?`≈ ${ars(c.pend.proy.montoEst)}`:'');
    if(e.k==='r')return filaH(e.t,`<small>renueva en ${mns(c.renov.m0)}</small>`,ars(c.renov.steps[0].monto));
    if(e.k==='c')return filaH(e.t,`<small>${mns(e.m)} · ${enCuanto(e.m)} · <span class="ac">confirmado</span></small>`,`${ars(c.next.exacto.monto)}<small>+${pc(c.next.exacto.r)}</small>`);
    return filaH(e.t,`<small>${mns(e.m)} · ${enCuanto(e.m)}</small>`,`≈ ${ars(c.next.proy.montoEst)}<small>+${pc(c.next.proy.est)}</small>`);
  }).join(''):`<p class="mut hvacio">No hay aumentos próximos.</p>`;
  $('#proxN').textContent=ev.length?String(ev.length):'';
  $('#btnProx').hidden=ev.length<=6;$('#btnProx').textContent=verTodosProx?'Ver menos':`Ver los ${ev.length}`;
  $('#homeCols').hidden=!T.length;$('#listSec').classList.toggle('solo-angosto',T.length>0);
  // lista
  const q=normTxt($('#q').value),orden=$('#orden').value;
  const coincide=({t})=>!q||normTxt(`${t.nombre} ${t.local||''} ${t.doc||''} ${t.corto||''}`).includes(q),CL=C.filter(coincide),arch=todosC.filter(x=>x.t.archivado&&coincide(x));
  const keyProx=c=>c.pend?c.pend.mes-1000:c.next?c.next.mes:c.renov?c.end:1e9,keyVence=c=>c.end==null?1e9:c.end;
  if(orden==='deuda')CL.sort((a,b)=>deuda(b.t,b.c).total-deuda(a.t,a.c).total);
  else if(orden==='aumento')CL.sort((a,b)=>keyProx(a.c)-keyProx(b.c));
  else if(orden==='vence')CL.sort((a,b)=>keyVence(a.c)-keyVence(b.c));
  const fin=CL.filter(x=>x.c.end!=null&&x.c.end<=NOW),vig=CL.filter(x=>!(x.c.end!=null&&x.c.end<=NOW));
  $('#listbar').hidden=T.length<2;
  // columna izquierda: lista compacta con estado
  const itemMd=({t,c})=>{const e=estadoCorto(t,c);return `<button type="button" class="mditem${detalleId===t.id?' on':''}" data-act="ver" data-id="${esc(t.id)}"><b>${esc(t.nombre)}</b><span class="mut"><i class="dot ${e.k}"></i>${ars(c.vig.monto)} · ${esc(e.txt)}</span></button>`};
  $('#mdList').innerHTML=vig.length?vig.map(itemMd).join(''):`<p class="mut sm" style="padding:8px 12px">${q?'Ningún inquilino coincide.':'Sin inquilinos vigentes.'}</p>`;
  $('#mdFinList').innerHTML=fin.map(itemMd).join('');$('#mdFin').hidden=!fin.length;$('#mdFinCount').textContent=String(fin.length);
  $('#mdArchList').innerHTML=arch.map(itemMd).join('');$('#mdArch').hidden=!arch.length;$('#mdArchCount').textContent=String(arch.length);
  $('#archList').innerHTML=arch.map(({t,c})=>card(t,c)).join('');$('#archBox').hidden=!arch.length;$('#archCount').textContent=String(arch.length);
  $('#mdHome').classList.toggle('on',!detalleId);
  $('#finList').innerHTML=fin.map(({t,c})=>card(t,c)).join('');$('#finBox').hidden=!fin.length;$('#finCount').textContent=String(fin.length);
  $('#list').innerHTML=vig.length?vig.map(({t,c})=>card(t,c)).join(''):q?'<p class="mut" style="padding:20px 0">Ningún inquilino coincide con la búsqueda.</p>':T.length?'<p class="mut" style="padding:20px 0">No hay contratos vigentes.</p>':`<div class="empty"><p class="mut">Todavía no cargaste inquilinos.</p><button class="pri" type="button" data-act="add">Agregar el primero</button> <button type="button" data-act="demo">Ver con un ejemplo</button></div>`;
  // aviso de revisión del IPC
  const rb=$('#ipcRev');
  if(revPend){rb.hidden=false;rb.innerHTML=`<p><b>La fuente oficial cambió ${revPend.cambios.length} ${revPend.cambios.length===1?'mes ya publicado':'meses ya publicados'}.</b> Para no modificar aumentos ya aplicados, la app sigue usando los valores anteriores.</p><ul class="sm">${revPend.cambios.slice(0,6).map(([k,a,b])=>`<li>${esc(mn(mi(k)))}: índice ${Number(a).toLocaleString('es-AR',{maximumFractionDigits:4})} → ${Number(b).toLocaleString('es-AR',{maximumFractionDigits:4})}</li>`).join('')}${revPend.cambios.length>6?`<li>y ${revPend.cambios.length-6} más</li>`:''}</ul><p><button type="button" id="btnRevAcepta">Usar los valores nuevos</button></p>`}
  else{rb.hidden=true;rb.innerHTML=''}
  // tabla IPC
  dibujarIpc(I);
  if(!$('#panel-resumen').hidden)renderResumen(I);
  const all=Object.keys(I.v).map(Number).filter(m=>I.v[m-1]).sort((a,b)=>b-a),rows=all.slice(0,ipcRows);
  $('#ipcTable').innerHTML=`<thead><tr><th>Mes</th><th class="n">Índice</th><th class="n">Mensual</th><th class="n">Últ. 4 meses</th><th>Informe oficial</th></tr></thead><tbody>`+rows.map(m=>{
    const u=informes[ms(m)],man=I.man.has(m),url=u&&/^https:\/\/www\.indec\.gob\.ar\//.test(u)?u:null;
    const link=man?'<span class="soon">dato cargado a mano</span>':url?`<a href="${esc(url)}">Ver informe ↗</a>`:`<a href="${LISTA_INFORMES}" class="soon">Buscar en el listado ↗</a>`;
    return `<tr data-url="${man?'':esc(url||LISTA_INFORMES)}"><td>${mn(m)}${man?' *':''}</td><td class="n">${I.v[m].toLocaleString('es-AR',{maximumFractionDigits:2})}</td><td class="n">${pc(I.v[m]/I.v[m-1]-1)}</td><td class="n">${I.v[m-4]?pc(I.v[m]/I.v[m-4]-1):''}</td><td>${link}</td></tr>`}).join('')+'</tbody>';
  $('#btnMasIpc').hidden=ipcRows>=all.length;
  $('#manMes').textContent=mn(I.last+1);
  if(detalleId)renderDetalle(I);else{$('#vistaDetalle').hidden=true;$('#vistaLista').hidden=false}
  const man=Object.keys(state.ipcManual||{}).sort();
  $('#manList').innerHTML=man.map(k=>{const m=mi(k),used=I.man.has(m);return `<div>${esc(mn(m))}: ${esc(String(state.ipcManual[k]).replace('.',','))} % ${used?'':'<span class="mut">(reemplazado por el dato oficial o no consecutivo)</span>'} <button class="link danger" type="button" data-man="${esc(k)}">Quitar</button></div>`}).join('');
  }
function proyHtml(x,p){
  if(!x)return '';
  const parc=x.parcial!=null?`<div class="pr"><span>Con lo publicado (+${pc(x.parcial)}, ${x.publicados} de ${p} ${p===1?'mes':'meses'})</span><b>${ars(x.montoParcial)}</b></div>`:`<div class="pr"><span class="mut">Todavía no hay meses del período publicados</span><b></b></div>`;
  return `<div class="proy">${parc}<div class="pr"><span>Estimado al cerrar el período (+${pc(x.est)})</span><b>≈ ${ars(x.montoEst)}</b></div><p class="sm mut">Estimación: supone que ${x.faltan===1?'el mes que falta repite':'los '+x.faltan+' meses que faltan repiten'} el último IPC mensual (${pc(x.g)}). El monto final sale cuando el INDEC publique el último mes.</p></div>`;
}
// ---- Facturas por mes ----
const hastaMes=c=>c.tope!=null?Math.min(NOW,c.tope):NOW;
function mesesFacturables(c){const set=new Set();for(const cc of [c,...(c.prev||[])]){const fin=Math.min(hastaMes(c),(cc.end||Infinity)-1);for(let m=fin;m>=cc.m0;m--)set.add(m)}return [...set].sort((a,b)=>b-a)}
function contratoDe(c,m){for(const cc of [c,...(c.prev||[])])if(m>=cc.m0&&(cc.end==null||m<cc.end))return cc;return c}
function montoMes(c,m){c=contratoDe(c,m);let s=c.steps[0];for(const x of c.steps)if(x.desde<=m)s=x;
  // Meses futuros: se aplican todos los aumentos que caen hasta ese mes (el primero confirmado o estimado; los que siguen, con el IPC proyectado).
  const x=c.pend||c.next;
  if(x&&m>=x.mes&&m>NOW&&(x.exacto||x.proy)){
    let monto=x.exacto?x.exacto.monto:x.proy.montoEst,est=!x.exacto;const n=Math.floor((m-x.mes)/c.p);
    if(n>0){const J=indexProy(index(official,state.ipcManual),x.b+n*c.p);
      for(let k=1;k<=n;k++){const a=x.a+k*c.p,b=x.b+k*c.p;if(!J.v[a]||!J.v[b])break;monto=Math.round(monto*J.v[b]/J.v[a]);if(b>J.real)est=true}}
    return {monto,pend:false,est}}
  return {monto:s.monto,pend:!!(c.pend&&m>=c.pend.mes),est:false}}
// Índice extendido hacia adelante repitiendo la última variación mensual (para estimar montos futuros).
function indexProy(I,hasta){const v={...I.v},g=I.v[I.last]/I.v[I.last-1];for(let m=I.last+1;m<=hasta;m++)v[m]=v[m-1]*g;return {v,man:I.man,last:Math.max(I.last,hasta),real:I.last,g:g-1}}
const extraResc=c=>c.resc==null?0:montoMes(c,c.resc).monto;
function deuda(t,c){
  const co=state.cobros[t.id]||{},venc=state.prefs.avisos.diaVenc,hoyD=new Date().getDate();let total=0;const meses=[],det=[];
  for(const m of mesesFacturables(c)){if(m===NOW&&hoyD<venc)continue;const esp=montoMes(c,m).monto,x=co[ms(m)],f=Math.max(0,esp-(x?x.monto:0));if(f>0){total+=f;meses.push(m);det.push([m,f])}}
  if(c.resc!=null&&hastaMes(c)>=c.resc&&!(c.resc===NOW&&hoyD<venc)){const f=Math.max(0,extraResc(c)-(co.resc?co.resc.monto:0));if(f>0){total+=f;meses.push('resc');det.push([c.resc,f])}}
  return {total,meses,det};
}
// Diferencia por un aumento que salió después de cobrar: el mes se cobró con el alquiler anterior (o sin el IPC publicado)
// y ahora corresponde más. Devuelve cuánto falta, o 0 si no es ese caso.
function difIpc(t,c,m){
  const x=(state.cobros[t.id]||{})[ms(m)];if(!x||!(x.monto>0))return 0;
  const mm=montoMes(c,m);if(mm.pend||mm.est||x.monto>=mm.monto)return 0;
  const st=contratoDe(c,m).steps,i=st.findLastIndex(s=>s.desde<=m);
  return x.sinIpc||(i>0&&x.monto===st[i-1].monto)?mm.monto-x.monto:0;
}
// Aumento de un mes que todavía espera el IPC: monto estimado, o null.
function pendDe(c,m){const cc=contratoDe(c,m);return cc.pend&&m>=cc.pend.mes&&m<cc.pend.mes+cc.p?cc.pend:null}
const fdate=f=>f?`${f.slice(8,10)}/${f.slice(5,7)}/${f.slice(0,4)}`:'';
const CHK='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function facLine(t,c){
  const ms_=mesesFacturables(c);if(!ms_.length)return '';
  const f=state.facturas[t.id]||{},faltan=ms_.filter(m=>!f[ms(m)]).length;
  const d=deuda(t,c);
  const cob=d.meses.length?`<b>Debe ${d.meses.length} ${d.meses.length===1?'mes':'meses'} · ${ars(d.total)}</b>`:`<span class="ok">Cobros al día</span>`;
  const fac=faltan?`<b>${faltan} ${faltan===1?'factura sin cargar':'facturas sin cargar'}</b>`:`<span class="ok">Facturas al día</span>`;
  return `<p class="facline">${cob}<br>${fac}</p>`;
}
const fsize=b=>b>=1048576?(b/1048576).toLocaleString('es-AR',{maximumFractionDigits:1})+' MB':Math.max(1,Math.round(b/1024))+' KB';
const FICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>';
const MHEAD='<div class="mrow mhead" aria-hidden="true"><div class="c-mes">Mes</div><div class="c-mon">Monto</div><div class="c-cob">Cobro</div><div class="c-fac">Factura</div></div>';
function renderDetalle(I){
  const t=state.inquilinos.find(x=>x.id===detalleId),box=$('#vistaDetalle');
  if(!t){detalleId=null;box.hidden=true;$('#vistaLista').hidden=false;return}
  const c=calcT(t,I,NOW),meses=mesesFacturables(c),f=state.facturas[t.id]||{},co=state.cobros[t.id]||{},dd=deuda(t,c),viejos=meses.filter(m=>m<NOW&&!co[ms(m)]).length,cobrados=meses.filter(m=>co[ms(m)]).length,hechas=meses.filter(m=>f[ms(m)]).length,id=esc(t.id);
  // Fila de un mes en columnas: Mes · Monto · Cobro · Factura · una sola acción (lo siguiente pendiente) · ⋯ (resto)
  const filaMes=(k,mesHtml,montoHtml,esp,actual,txt,cls='')=>{
    const cb=co[k],x=f[k],miss=x&&faltanArchivos[x.archivo],completo=cb&&cb.monto>=esp,dif=k!=='resc'&&difIpc(t,c,mi(k))>0;
    const cobro=cb?(completo?`<span class="cok" title="${esc(cb.forma||'')}">${CHK}${fdate(cb.fecha)||'Cobrado'}</span>`:`<span class="cpar" title="${dif?'Se cobró antes de que saliera el IPC del aumento. ':''}Cobrado: ${ars(cb.monto)}">${dif?'Diferencia':'Falta'} ${ars(esp-cb.monto)}</span>`)
      :actual&&new Date().getDate()<state.prefs.avisos.diaVenc?`<span class="mut">Vence el ${state.prefs.avisos.diaVenc}</span>`:'<span class="falta">Sin cobrar</span>';
    const fac=x?(miss?'<span class="cpar">Falta el archivo</span>':`<button class="link fok" type="button" data-fac="abrir" data-ym="${k}" title="Abrir ${esc(x.nombre)}">${CHK}Factura</button>`):'<span class="sfac">Sin factura</span>';
    const acc=!completo?`<button class="sub" type="button" data-cob="${k}">${cb?'Completar cobro':'Registrar cobro'}</button>`:!x||miss?`<button class="sub" type="button" data-fac="subir" data-ym="${k}">${miss?'Volver a subir':'Subir factura'}</button>`:'';
    return `<div class="mrow${cls}" data-ym="${k}"><div class="c-mes">${mesHtml}</div><div class="c-mon">${montoHtml}</div><div class="c-cob">${cobro}</div><div class="c-fac">${fac}</div><div class="c-acc">${acc}</div><div class="c-mas"><button type="button" class="mas" data-mas="${k}" aria-label="Más opciones" title="Más opciones">⋯</button></div></div>`;
  };
  const rowArr=meses.map(m=>{const k=ms(m),mm=montoMes(c,m);return filaMes(k,`<b>${mn(m)}</b>`,`${ars(mm.monto)}${mm.pend?'<small>+ aumento pendiente</small>':''}`,mm.monto,m===NOW)});
  let extraRow='';
  if(c.resc!=null){const esp=extraResc(c);extraRow=filaMes('resc',`<b>Mes extra</b><small>por rescisión, con ${mns(c.resc)}</small>`,`${montoMes(c,c.resc).est?'≈ ':''}${ars(esp)}`,esp,false,false,' extra')}
  // Meses agrupados por año (el año actual abierto)
  // Meses sin cargo (si el contrato tiene período de gracia): se muestran en el historial sin cobro ni factura
  const gm=[];for(const cc of [c,...(c.prev||[])])if(cc.gracia)for(let m=Math.min(cc.gracia.hasta,NOW);m>=cc.gracia.desde;m--)gm.push([m,cc.gracia.motivo]);
  const gRows=gm.map(([m,mot])=>`<div class="mrow gracia"><div class="c-mes"><b>${mn(m)}</b></div><div class="c-mon">$ 0</div><div class="c-gra mut">Sin cargo${mot?' · '+esc(mot):''}</div></div>`);
  const todosM=[...meses.map((m,i)=>[m,rowArr[i],false]),...gm.map(([m],i)=>[m,gRows[i],true])].sort((a,b)=>b[0]-a[0]);
  const años=[...new Set(todosM.map(([m])=>Math.floor(m/12)))];
  if(!añosAbiertos.size)añosAbiertos.add(Math.floor(NOW/12));
  const grupos=años.map(y=>{
    const delAño=todosM.filter(([m])=>Math.floor(m/12)===y),idx=delAño.filter(x=>!x[2]).map(([m])=>[m]),n=idx.length,ng=delAño.length-n;
    const cob=idx.filter(([m])=>co[ms(m)]&&co[ms(m)].monto>=montoMes(c,m).monto).length,fac=idx.filter(([m])=>f[ms(m)]).length,deb=dd.meses.filter(m=>m!=='resc'&&Math.floor(m/12)===y).length;
    const resumen=`<span class="ysum">${n?`${n} ${n===1?'mes':'meses'}`:''}${n&&ng?' · ':''}${ng?`${ng} sin cargo`:''}</span>${deb?`<span class="chip bad">${deb===1?'Debe 1 mes':`Debe ${deb} meses`}</span>`:''}${fac<n?`<span class="chip warn">${n-fac===1?'Falta 1 factura':`Faltan ${n-fac} facturas`}</span>`:''}${n&&!deb&&fac>=n&&cob>=n?'<span class="chip ok">Todo al día</span>':''}`;
    return `<details class="year" data-y="${y}"${añosAbiertos.has(y)?' open':''}><summary><b>${y}</b>${resumen}</summary>${MHEAD}${delAño.map(x=>x[1]).join('')}</details>`;
  }).join('');
  // Contratos y documentos
  const docs=(state.docs[t.id]||[]).slice().sort((a,b)=>(b.contrato||'').localeCompare(a.contrato||'')||b.subido.localeCompare(a.subido));
  const todos=[c,...c.prev].sort((a,b)=>b.m0-a.m0);
  const filaDoc=d=>`<div class="doc"><span class="fchip">${FICON}<span title="${esc(d.nombre)}">${esc(d.nombre)}</span><small>${fsize(d.bytes)}${d.subido?' · '+esc(d.subido):''}</small></span>${faltanArchivos['doc:'+d.archivo]?'<span class="missing-file">El archivo ya no está en la carpeta</span>':''}<span class="mbtns"><button class="link" type="button" data-doc="abrir" data-did="${esc(d.id)}">Abrir</button><button class="link" type="button" data-doc="carpeta" data-did="${esc(d.id)}">Ver en carpeta</button><button class="link danger" type="button" data-doc="quitar" data-did="${esc(d.id)}">Quitar</button></span></div>`;
  const docsHtml=k=>{const dl=docs.filter(d=>d.contrato===k);return `<div class="docs docdrop" data-contrato="${k}">${dl.map(filaDoc).join('')}
        <p class="docadd">${dl.length?'':'<span class="mut sm">Arrastrá acá el contrato firmado (PDF o imagen) o </span>'}<button type="button" class="link" data-doc="subir" data-contrato="${k}">${dl.length?'Adjuntar otro documento':'adjuntá un documento'}</button></p></div>`};
  const contratos=todos.filter(cc=>cc!==c).map(cc=>{
    const k=ms(cc.m0),dl=docs.filter(d=>d.contrato===k);
    return `<div class="ctr"><div class="ctrh"><b>${cc===c?'Contrato actual':(cc.gracia?cc.gracia.desde:cc.m0)>NOW?'Próximo contrato':'Contrato anterior'}</b><span class="mut sm">${mn(cc.gracia?cc.gracia.desde:cc.m0)} – ${cc.end!=null?mn(cc.end-1):'sin fecha de fin'}</span></div>
      ${cc.gracia?`<p class="sm">Sin cargo de ${mn(cc.gracia.desde)} a ${mn(cc.gracia.hasta)}${cc.gracia.motivo?' ('+esc(cc.gracia.motivo)+')':''}.</p>`:''}
      <p class="sm">Alquiler inicial ${ars(cc.steps[0].monto)}${cc.gracia?' desde '+mn(cc.m0):''} · aumenta cada ${cc.p} ${cc.p===1?'mes':'meses'} por IPC${cc.resc!=null?` · <span style="color:var(--red)">rescindido: último mes ${mn(cc.resc)}</span>`:''}</p>
      <div class="docs docdrop" data-contrato="${k}">${dl.map(filaDoc).join('')||'<p class="mut sm" style="margin:0">Sin documentos adjuntos. Arrastrá acá el contrato firmado (PDF o imagen) o usá el botón.</p>'}
        <p style="margin:8px 0 0"><button type="button" class="sub" data-doc="subir" data-contrato="${k}">Adjuntar documento</button></p></div></div>`;
  }).join('');
  const sinCtr=docs.filter(d=>!todos.some(cc=>ms(cc.m0)===d.contrato));
  const tabs=[['cobros','Cobros y facturas'],['aumentos','Aumentos'],['contrato',c.prev.length?'Contratos':'Contrato']];
  const tabCobros=`${viejos>1?`<p style="margin:0 0 12px"><button type="button" class="link" data-act="cargaInicial" data-id="${id}" style="margin-inline-start:-6px">Marcar los ${viejos} meses anteriores sin registrar como cobrados</button></p>`:''}
    <div class="months">${extraRow?MHEAD+extraRow:''}${grupos||`<p class="mut" style="padding:20px 0">El contrato empieza en ${mn(c.m0Contrato!=null?c.m0Contrato:c.m0)}: todavía no hay meses para facturar.</p>`}</div>
    <p class="sm mut" style="margin-top:14px">Para subir una factura también podés arrastrar el archivo sobre su mes. Las facturas se copian a la carpeta de datos de la app (Ajustes › Abrir carpeta de datos › facturas). Las que quitás o reemplazás quedan en facturas\_quitadas.</p>`;
  const tabAum=`${calculoAumHtml(c)}${c.steps.length>1?historialHtml(c):calculoAumHtml(c)?'':'<p class="mut">Todavía no hubo aumentos en este contrato.</p>'}
    ${c.prev.filter(p=>p.m0<c.m0).sort((a,b)=>b.m0-a.m0).map(p=>p.steps.length>1?`<h3 style="font-size:18px;margin:24px 0 4px">Contrato anterior (${mn(p.m0)} – ${mn(p.end-1)})</h3>${historialHtml(p).replace(' open','')}`:'').join('')}`;
  const tabCtr=`${lineaContrato(t,c)}
    <dl class="ficha">${c.gracia?`<dt>Sin cargo</dt><dd>${mn(c.gracia.desde)} a ${mn(c.gracia.hasta)}${c.gracia.motivo?' · '+esc(c.gracia.motivo):''}</dd>`:''}<dt>Alquiler inicial</dt><dd>${ars(c.steps[0].monto)}${c.gracia?' desde '+mn(c.m0):''}</dd><dt>Aumentos</dt><dd>cada ${c.p} ${c.p===1?'mes':'meses'} por IPC, ${+t.rezago===2?'hasta dos meses antes':'hasta el mes anterior'}</dd><dt>Vencimiento</dt><dd>el ${state.prefs.avisos.diaVenc} de cada mes</dd><dt>Factura a nombre de</dt><dd>${esc(t.corto||t.nombre)}</dd>${t.notas?`<dt>Notas</dt><dd>${esc(t.notas)}</dd>`:''}</dl>
    <h3 class="dh3">Documentos</h3>${docsHtml(ms(c.m0))}
    ${contratos?`<h3 class="dh3" style="margin-top:26px">${c.renov?'Otros contratos':'Contratos anteriores'}</h3>${contratos}`:''}
    ${sinCtr.length?`<h3 class="dh3" style="margin-top:26px">Otros documentos</h3><div class="docs">${sinCtr.map(filaDoc).join('')}</div>`:''}
    <p class="sm mut" style="margin-top:10px">Los documentos se copian a la carpeta de datos de la app (Ajustes › Abrir carpeta de datos › contratos). Los que quitás quedan en contratos\_quitados.</p>
    <div class="ctracts"><button type="button" data-act="edit" data-id="${id}">Editar</button>${t.archivado?`<button type="button" data-act="desarchivar" data-id="${id}">Reactivar</button>`:c.renov?`<button type="button" data-act="desrenovar" data-id="${id}">Deshacer renovación</button>`:c.resc==null?`${c.end!=null?`<button type="button" data-act="renovar" data-id="${id}">Renovar contrato</button>`:''}<button type="button" data-act="rescindir" data-id="${id}">Rescindir</button>`:`<button type="button" data-act="desrescindir" data-id="${id}">Deshacer rescisión</button>`}${t.archivado?'':`<button type="button" data-act="archivar" data-id="${id}">Archivar</button>`}<span class="sp"></span><button type="button" class="del" data-act="del" data-id="${id}">Eliminar inquilino</button></div>`;
  box.innerHTML=`<div class="band"><div class="wrap">
    <button type="button" class="back" data-act="volver"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>Volver a inquilinos</button>
    <div class="dhead"><h2>${esc(t.nombre)}</h2><p class="sm mut">${[t.doc,t.local].filter(Boolean).map(esc).join(' · ')||'&nbsp;'}</p></div>
    ${cifrasInq(t,c,dd)}
    <div class="dtabs" role="tablist">${tabs.map(([k,l])=>`<button type="button" role="tab" data-dtab="${k}" aria-selected="${detTab===k}">${l}</button>`).join('')}</div>
    <div class="dpanel">${detTab==='aumentos'?tabAum:detTab==='contrato'?tabCtr:tabCobros}</div>
  </div></div>`;
  $('#vistaLista').hidden=true;box.hidden=false;
}
// ---- Desplazamiento: en pantalla ancha cada panel se desplaza por separado y la vista general recuerda su posición ----
const anchoCompleto=()=>window.innerWidth>1000;
const panelDer=()=>anchoCompleto()?document.querySelector('.mdmain'):document.scrollingElement;
let scrollResumen=0;
function volverResumen(){if(!detalleId)return;detalleId=null;render();const p=panelDer();requestAnimationFrame(()=>{p.scrollTop=scrollResumen})}
function abrirDetalle(idT){const nuevo=detalleId!==idT;if(!detalleId&&!$('#panel-alquileres').hidden)scrollResumen=panelDer().scrollTop;if(nuevo){detTab='cobros';añosAbiertos=new Set()}detalleId=idT;showTab('alquileres');render();if(nuevo)panelDer().scrollTop=0;chequearArchivos()}
async function chequearArchivos(){
  if(!window.api||!detalleId)return;const f=state.facturas[detalleId]||{},rels=Object.values(f).map(x=>x.archivo);if(!rels.length)return;
  try{const r=await window.api.existenFacturas(rels);let cambio=false;for(const k of rels){const v=r[k]===false;if(!!faltanArchivos[k]!==v){faltanArchivos[k]=v;cambio=true}}if(cambio)render()}catch(e){}
}
async function setFactura(tid,ym,res){
  if(!res||!res.ok){if(res&&!res.cancelado)toast('No se pudo subir: '+(res.error||'error'));return}
  const prev=(state.facturas[tid]||{})[ym];delete faltanArchivos[res.factura.archivo];
  state.facturas={...state.facturas,[tid]:{...(state.facturas[tid]||{}),[ym]:res.factura}};
  save();render();toast(`Factura ${ym==='resc'?'del mes extra':'de '+mn(mi(ym))} ${prev?'reemplazada':'guardada'}`);
}
// ---- Texto para facturas ----
function textoFactura(t,m){
  return state.prefs.textoFactura.replace(/\{calle\}/g,String(t.local||'').trim()).replace(/\{mes\}/g,MES[m%12]).replace(/\{Mes\}/g,MES[m%12][0].toUpperCase()+MES[m%12].slice(1)).replace(/\{año\}/g,String(Math.floor(m/12))).replace(/\{inquilino\}/g,t.nombre);
}
async function copiarTextoFactura(t,m){
  if(state.prefs.textoFactura.includes('{calle}')&&!String(t.local||'').trim()){toast(`Falta la calle del local de ${t.nombre}: cargala en Editar, campo "Local".`);return}
  const txt=textoFactura(t,m);
  try{await navigator.clipboard.writeText(txt);toast(`Texto de ${mn(m)} copiado: pegalo en la factura`)}catch(e){toast(txt)}
}
$('#vistaDetalle').addEventListener('click',e=>{const b=e.target.closest('[data-txt]');if(!b||!detalleId)return;const t=state.inquilinos.find(q=>q.id===detalleId);if(t)copiarTextoFactura(t,mi(b.dataset.txt))});
function pintarTxtFac(){$('#txtFac').value=state.prefs.textoFactura;const t=state.inquilinos.find(q=>String(q.local||'').trim())||{local:'Av. San Martín 450',nombre:'Ejemplo'};$('#txtFacEj').textContent='Ejemplo: '+textoFactura(t,NOW)}
$('#txtFac').addEventListener('change',()=>{const v=$('#txtFac').value.trim();state.prefs={...state.prefs,textoFactura:v||TXT_FAC_DEF};save();pintarTxtFac();toast('Texto de factura guardado')});
$('#txtFacReset').addEventListener('click',()=>{state.prefs={...state.prefs,textoFactura:TXT_FAC_DEF};save();pintarTxtFac();toast('Texto original restaurado')});
// ---- Renovación y rescisión ----
let renovT=null,rescT=null;
function sugerido(t,mStart){
  const I0=index(official,state.ipcManual),I=indexProy(I0,mStart),ext={...t,duracion:0,rescision:null,anteriores:[]},c2=calc(ext,I,mStart),last=c2.steps[c2.steps.length-1];
  const est=c2.steps.some(x=>x.b!=null&&x.b>I.real),cur=calcT(t,I0,NOW).vig.monto;
  if(last.monto===cur)return {monto:cur,txt:'mismo alquiler vigente: ese mes no corresponde aumento'};
  const r=last.monto/cur-1;
  return {monto:last.monto,txt:est?`estimado: alquiler vigente + IPC hasta ${mn(mStart)} (+${pc(r)}), suponiendo que los meses sin publicar repiten el último IPC mensual (${pc(I.g)})`:`alquiler vigente + IPC confirmado (+${pc(r)})`};
}
function abrirRenov(t){
  const c=calcT(t,index(official,state.ipcManual),NOW);if(c.resc!=null||c.renov)return;
  renovT=t.id;const ini=c.end!=null?c.end:NOW;
  $('#rnTitle').textContent=`Renovar contrato de ${t.nombre}`;
  $('#rnInicio').value=ms(ini);$('#rnPeriodo').value=String(t.periodo||4);$('#rnRez').value=String(t.rezago||1);$('#rnDur').value=String(+t.duracion||36);
  $('#rnHueco').value='';rnSugerir(true);$('#rnErr').textContent='';$('#mRenov').hidden=false;$('#rnMonto').focus();
}
function rnSugerir(fijar){
  const t=state.inquilinos.find(q=>q.id===renovT),m=mi($('#rnInicio').value);if(!t||m==null)return;
  // Si el contrato ya terminó y el nuevo empieza después, hay que saber qué pasó en el medio.
  const fin=calcT(t,index(official,state.ipcManual),NOW).end,hay=fin!=null&&m>fin;$('#rnHuecoBox').hidden=!hay;
  if(hay)$('#rnHuecoTxt').textContent=`El contrato terminó en ${mn(fin-1)}. ¿Qué pasó ${m-fin===1?`en ${mn(fin)}`:`de ${mn(fin)} a ${mn(m-1)}`}?`;
  const sg=sugerido(t,m);$('#rnSug').textContent=`Sugerido para ${mn(m)}: ${ars(sg.monto)} (${sg.txt}).`;
  if(fijar)$('#rnMonto').value=miles(sg.monto);$('#rnSug').dataset.monto=String(sg.monto);
}
$('#rnInicio').addEventListener('change',()=>rnSugerir(true));
$('#rnUsarSug').addEventListener('click',()=>{$('#rnMonto').value=miles($('#rnSug').dataset.monto||'')});
$('#rnCancel').addEventListener('click',()=>{$('#mRenov').hidden=true});
$('#rnForm').addEventListener('submit',e=>{
  e.preventDefault();const i=state.inquilinos.findIndex(q=>q.id===renovT);if(i<0)return;
  const t=state.inquilinos[i],c=calcT(t,index(official,state.ipcManual),NOW),m=mi($('#rnInicio').value),monto=Number($('#rnMonto').value.replace(/[^\d,]/g,'').replace(',','.'));
  if(m==null||!(monto>0)){$('#rnErr').textContent='Completá el mes de inicio y el alquiler inicial.';return}
  if(m<=c.m0){$('#rnErr').textContent=`El contrato nuevo tiene que empezar después de ${mn(c.m0)}.`;return}
  const hay=c.end!=null&&m>c.end;
  if(hay&&!$('#rnHueco').value){$('#rnErr').textContent='Elegí qué pasó en los meses entre un contrato y el otro.';return}
  const libre=hay&&$('#rnHueco').value==='libre';
  const viejo={inicio:t.inicio,monto:t.monto,periodo:t.periodo,rezago:t.rezago,duracion:(libre?c.end:m)-mi(t.inicio),...(libre?{hueco:true}:{}),durOrig:+t.duracion||0,motivo:'Renovado',...(t.sinCargo?{sinCargo:t.sinCargo}:{})};
  const prev=JSON.parse(JSON.stringify(t));
  state.inquilinos[i]={...t,sinCargo:null,anteriores:[...(t.anteriores||[]),viejo],inicio:ms(m),monto:Math.round(monto),periodo:+$('#rnPeriodo').value,rezago:+$('#rnRez').value,duracion:Math.max(0,parseInt($('#rnDur').value,10)||0)};
  $('#mRenov').hidden=true;save();render();
  toast(`Contrato renovado desde ${mn(m)}`,()=>{const j=state.inquilinos.findIndex(q=>q.id===prev.id);if(j>=0){state.inquilinos[j]=prev;save();render()}});
});
function abrirResc(t){
  const c=calcT(t,index(official,state.ipcManual),NOW);rescT=t.id;
  $('#rsTitle').textContent=`Rescindir contrato de ${t.nombre}`;$('#rsUltimo').value=ms(Math.max(NOW,c.m0));rsCalc();$('#rsErr').textContent='';$('#mResc').hidden=false;
}
function rsCalc(){
  const t=state.inquilinos.find(q=>q.id===rescT),m=mi($('#rsUltimo').value);if(!t||m==null){$('#rsInfo').textContent='';return}
  const c=calcT({...t,rescision:{ultimo:ms(m)}},index(official,state.ipcManual),NOW);
  const mm=montoMes(c,m),q=mm.est?'≈ ':'';$('#rsInfo').textContent=`Último mes: ${mn(m)} (${q}${ars(mm.monto)}). Mes extra a cobrar: ${q}${ars(extraResc(c))}, junto con ese último mes. Los aumentos posteriores se cancelan.${mm.est?' El monto es estimado: se ajusta solo cuando se publique el IPC.':''}`;
}
$('#rsUltimo').addEventListener('change',rsCalc);
$('#rsCancel').addEventListener('click',()=>{$('#mResc').hidden=true});
$('#rsForm').addEventListener('submit',e=>{
  e.preventDefault();const i=state.inquilinos.findIndex(q=>q.id===rescT);if(i<0)return;
  const t=state.inquilinos[i],c=calcT(t,index(official,state.ipcManual),NOW),m=mi($('#rsUltimo').value);
  if(m==null||m<c.m0){$('#rsErr').textContent=`Elegí un mes desde ${mn(c.m0)}.`;return}
  if(c.end!=null&&m>=c.end){$('#rsErr').textContent=`El último mes del contrato es ${mn(c.end-1)}: elegí ese o uno anterior.`;return}
  const aplicar=()=>{
    const k=state.inquilinos.findIndex(q=>q.id===t.id);if(k<0)return;
    state.inquilinos[k]={...state.inquilinos[k],rescision:{ultimo:ms(m),registrada:hoy()}};$('#mResc').hidden=true;save();render();
    toast(`Contrato rescindido: último mes ${mn(m)}`,()=>{const j=state.inquilinos.findIndex(q=>q.id===t.id);if(j>=0){const x={...state.inquilinos[j]};delete x.rescision;state.inquilinos[j]=x;save();render()}});
  };
  // Aviso si ya hay cobros de meses posteriores: dejan de verse y de contarse en el Resumen.
  const co=state.cobros[t.id]||{},post=Object.keys(co).filter(k=>k!=='resc'&&mi(k)>m&&co[k].monto>0).sort();
  if(!post.length)return aplicar();
  const uno=post.length===1;$('#mResc').hidden=true;
  ask(`Ya cobraste ${uno?'un mes posterior':post.length+' meses posteriores'} a ${mn(m)}`,`${post.slice(0,6).map(k=>`${mn(mi(k))}: ${ars(co[k].monto)}`).join(' · ')}${post.length>6?` · y ${post.length-6} más`:''}. Si seguís, ${uno?'ese cobro deja':'esos cobros dejan'} de verse y de sumar en el Resumen (${ars(post.reduce((s,k)=>s+co[k].monto,0))}). No se ${uno?'borra: vuelve':'borran: vuelven'} si deshacés la rescisión.`,'Rescindir igual',aplicar,()=>{$('#mResc').hidden=false});
});
function desrenovar(t){
  ask('¿Deshacer la renovación?','Se borra el contrato nuevo y el anterior vuelve a ser el actual, con su fecha de fin original.','Deshacer renovación',()=>{
    const j=state.inquilinos.findIndex(q=>q.id===t.id);if(j<0)return;const x={...state.inquilinos[j]},ant=[...(x.anteriores||[])],v=ant.pop();if(!v)return;
    state.inquilinos[j]={...x,anteriores:ant,inicio:v.inicio,monto:v.monto,periodo:v.periodo,rezago:v.rezago,duracion:v.durOrig!=null?v.durOrig:v.duracion,sinCargo:v.sinCargo||null};save();render();toast('Renovación deshecha');
  });
}
function desrescindir(t){
  ask('¿Deshacer la rescisión?','El contrato vuelve a su fecha de fin original y se recalculan los aumentos. Si ya registraste el cobro o la factura del mes extra, quedan guardados pero no se muestran.','Deshacer rescisión',()=>{
    const j=state.inquilinos.findIndex(q=>q.id===t.id);if(j<0)return;const x={...state.inquilinos[j]};delete x.rescision;state.inquilinos[j]=x;save();render();toast('Rescisión deshecha');
  });
}
// Si la parte principal de la app es de una versión anterior (falta reiniciar), las funciones nuevas fallan: avisarlo.
const MSG_REINICIO='Falta reiniciar la app para activar esta función: clic derecho en el ícono junto al reloj › Salir, y volvé a abrirla.';
window.addEventListener('unhandledrejection',e=>{const m=String(e.reason&&e.reason.message||e.reason||'');if(/No handler registered/i.test(m)){e.preventDefault();toast(MSG_REINICIO)}});
// ---- Pestañas de la vista del inquilino y documentos ----
$('#vistaDetalle').addEventListener('click',e=>{const b=e.target.closest('[data-dtab]');if(!b)return;detTab=b.dataset.dtab;render()});
$('#vistaDetalle').addEventListener('toggle',e=>{const d=e.target;if(d.matches&&d.matches('details.year')){const y=+d.dataset.y;if(d.open)añosAbiertos.add(y);else añosAbiertos.delete(y)}},true);
function agregarDocs(tid,res){
  if(!res||!res.ok){if(res&&!res.cancelado)toast('No se pudo adjuntar: '+(res.error||'error'));return}
  const inicio=res.inicio,l=[...(state.docs[tid]||[])];
  for(const d of res.docs)l.push({...d,id:Math.random().toString(36).slice(2,9),contrato:inicio});
  state.docs={...state.docs,[tid]:l};save();render();toast(res.docs.length===1?'Documento adjuntado':`${res.docs.length} documentos adjuntados`);
}
$('#vistaDetalle').addEventListener('click',async e=>{
  const b=e.target.closest('[data-doc]');if(!b||!detalleId)return;
  if(!window.api||!window.api.elegirDocs)return toast('Disponible en la app de escritorio');
  const tid=detalleId,t=state.inquilinos.find(q=>q.id===tid),acc=b.dataset.doc;
  if(acc==='subir'){const inicio=b.dataset.contrato;let r;try{r=await window.api.elegirDocs(tid,inicio,etiqueta(t))}catch(err){toast(/No handler registered/i.test(String(err&&err.message))?MSG_REINICIO:'No se pudo adjuntar: '+(err&&err.message||err));return}agregarDocs(tid,{...r,inicio});return}
  const d=(state.docs[tid]||[]).find(x=>x.id===b.dataset.did);if(!d)return;
  if(acc==='abrir'){const r=await window.api.abrirDoc(d.archivo);if(!r.ok)toast('No se pudo abrir: '+r.error)}
  else if(acc==='carpeta')window.api.mostrarDoc(d.archivo);
  else if(acc==='quitar')ask('¿Quitar este documento?',`"${d.nombre}" no se borra: queda guardado en la carpeta contratos\\_quitados.`,'Quitar',async()=>{
    await window.api.quitarDoc(d.archivo);state.docs={...state.docs,[tid]:(state.docs[tid]||[]).filter(x=>x.id!==d.id)};save();render();toast('Documento quitado');
  });
});
// ---- Cobros ----
let cobEdit=null;
// Montos con punto de miles mientras se escriben (548656 → 548.656); la coma queda para decimales
function miles(v){const s=String(v??'').replace(/\./g,'').replace(/[^\d,]/g,'');if(!s)return '';const [e,...d]=s.split(',');const ent=(e.replace(/^0+(?=\d)/,'')||'0').replace(/\B(?=(\d{3})+(?!\d))/g,'.');return d.length?ent+','+d.join('').slice(0,2):ent}
for(const id of ['cobMonto','fMonto','rnMonto']){const el=document.getElementById(id);if(!el)continue;el.addEventListener('input',()=>{
  const pos=el.selectionStart??el.value.length,antes=el.value.slice(0,pos).replace(/[^\d,]/g,'').length,nuevo=miles(el.value);if(nuevo===el.value)return;el.value=nuevo;
  let k=0,i=0;while(i<nuevo.length&&k<antes){if(/[\d,]/.test(nuevo[i]))k++;i++}try{el.setSelectionRange(i,i)}catch(e){}})}
function abrirCobro(tid,ym){
  const t=state.inquilinos.find(q=>q.id===tid);if(!t)return;
  const c=calcT(t,index(official,state.ipcManual),NOW),esp=ym==='resc'?extraResc(c):montoMes(c,mi(ym)).monto,x=(state.cobros[tid]||{})[ym],pe=ym==='resc'?null:pendDe(c,mi(ym));
  cobEdit={tid,ym,esp,sinIpc:!!pe};
  // Aumento sin IPC publicado: avisar antes de cobrar cuánto podría faltar.
  const av=$('#cobAviso');av.hidden=!pe;
  if(pe){const e=pe.proy?pe.proy.montoEst:null;av.textContent=`Desde ${mn(pe.mes)} corresponde un aumento, pero todavía falta el IPC de ${mn(pe.falta)}. ${e?`Se estima en ≈ ${ars(e)}: faltarían ≈ ${ars(Math.max(0,e-esp))}. `:''}Si cobrás ahora el alquiler anterior, la app te avisa la diferencia cuando salga el dato.`}
  const falta=x?esp-x.monto:0,bt=$('#cobTotal');bt.hidden=!(falta>0);bt.dataset.monto=String(esp);bt.textContent=`Ya pagó lo que faltaba: poner ${ars(esp)}`;
  $('#cobTitle').textContent=ym==='resc'?'Cobro del mes extra por rescisión':`Cobro de ${mn(mi(ym))}`;$('#cobEsp').textContent=`${t.nombre} · corresponde ${ars(esp)}${falta>0?` · cobrado ${ars(x.monto)} · ${ym!=='resc'&&difIpc(t,c,mi(ym))?'diferencia por el aumento':'falta'} ${ars(falta)}`:''}`;
  $('#cobMonto').value=miles(x?x.monto:esp);$('#cobFecha').value=x?x.fecha:hoy();$('#cobForma').value=x&&x.forma?x.forma:(ultimaForma(tid)||'Transferencia');$('#cobNota').value=x?x.nota:'';
  if(![...$('#cobForma').options].some(o=>o.value===$('#cobForma').value))$('#cobForma').value='Otra';
  $('#cobQuitar').hidden=!x;$('#cobErr').textContent='';$('#mCobro').hidden=false;$('#cobMonto').focus();$('#cobMonto').select();
}
function ultimaForma(tid){const co=state.cobros[tid]||{};const k=Object.keys(co).filter(k=>co[k].forma&&co[k].forma!=='Carga inicial').sort().pop();return k?co[k].forma:''}
$('#cobTotal').addEventListener('click',()=>{$('#cobMonto').value=miles($('#cobTotal').dataset.monto);$('#cobMonto').focus()});
$('#cobCancel').addEventListener('click',()=>{$('#mCobro').hidden=true});
$('#cobForm').addEventListener('submit',e=>{
  e.preventDefault();if(!cobEdit)return;
  const monto=Number($('#cobMonto').value.replace(/[^\d,]/g,'').replace(',','.'));
  if(!(monto>=0)||$('#cobMonto').value.trim()===''){$('#cobErr').textContent='Ingresá el monto cobrado.';return}
  const {tid,ym,sinIpc}=cobEdit,ant=(state.cobros[tid]||{})[ym];
  state.cobros={...state.cobros,[tid]:{...(state.cobros[tid]||{}),[ym]:{monto:Math.round(monto),fecha:$('#cobFecha').value||'',forma:$('#cobForma').value,nota:$('#cobNota').value.trim(),...(sinIpc||(ant&&ant.sinIpc)?{sinIpc:true}:{})}}};
  $('#mCobro').hidden=true;save();render();toast(ym==='resc'?'Cobro del mes extra registrado':`Cobro de ${mn(mi(ym))} registrado`);
});
$('#cobQuitar').addEventListener('click',()=>{
  if(!cobEdit)return;const {tid,ym}=cobEdit,m={...(state.cobros[tid]||{})},prev=m[ym];delete m[ym];
  state.cobros={...state.cobros,[tid]:m};$('#mCobro').hidden=true;save();render();
  toast(ym==='resc'?'Cobro quitado':`Cobro de ${mn(mi(ym))} quitado`,()=>{state.cobros={...state.cobros,[tid]:{...(state.cobros[tid]||{}),[ym]:prev}};save();render()});
});
function cargaInicial(tid){
  const t=state.inquilinos.find(q=>q.id===tid);if(!t)return;
  const c=calcT(t,index(official,state.ipcManual),NOW),co={...(state.cobros[tid]||{})},nuevos=[];
  for(const m of mesesFacturables(c))if(m<NOW&&!co[ms(m)]){co[ms(m)]={monto:montoMes(c,m).monto,fecha:'',forma:'Carga inicial',nota:''};nuevos.push(ms(m))}
  ask(`¿Marcar ${nuevos.length} meses como cobrados?`,`Se registran los meses anteriores a ${mn(NOW)} que no tienen cobro, con el monto que correspondía en cada uno y sin fecha. Después podés editar cualquiera.`,'Marcar como cobrados',()=>{
    const prev=state.cobros[tid];state.cobros={...state.cobros,[tid]:co};save();render();
    toast(`${nuevos.length} meses marcados como cobrados`,()=>{state.cobros={...state.cobros,[tid]:prev||{}};save();render()});
  });
}
$('#vistaDetalle').addEventListener('click',e=>{const b=e.target.closest('[data-cob]');if(b&&detalleId)abrirCobro(detalleId,b.dataset.cob)});
$('#vistaDetalle').addEventListener('click',e=>{const b=e.target.closest('[data-fac]');if(b&&detalleId)accionFac(b.dataset.fac,detalleId,b.dataset.ym)});
$('#vistaDetalle').addEventListener('click',e=>{const b=e.target.closest('[data-mas]');if(b&&detalleId)menuMes(detalleId,b.dataset.mas,false)});
async function accionFac(accion,tid,ym){
  if(!window.api)return toast('Disponible en la app de escritorio');
  const x=(state.facturas[tid]||{})[ym],b={dataset:{fac:accion}};
  if(b.dataset.fac==='subir')setFactura(tid,ym,await window.api.elegirFactura(tid,ym,etiquetaFac(state.inquilinos.find(q=>q.id===tid),ym),x?x.archivo:undefined));
  else if(b.dataset.fac==='abrir'&&x){const r=await window.api.abrirFactura(x.archivo);if(!r.ok)toast('No se pudo abrir: '+r.error)}
  else if(b.dataset.fac==='carpeta'&&x)window.api.mostrarFactura(x.archivo);
  else if(b.dataset.fac==='quitar'&&x)ask(`¿Quitar la factura ${ym==='resc'?'del mes extra':'de '+mn(mi(ym))}?`,`El archivo "${x.nombre}" no se borra: queda guardado en la carpeta facturas\\_quitadas.`,'Quitar',async()=>{
    await window.api.quitarFactura(x.archivo);const m={...(state.facturas[tid]||{})};delete m[ym];state.facturas={...state.facturas,[tid]:m};save();render();toast('Factura quitada');
  });
}
// Arrastrar y soltar un archivo sobre un mes
$('#vistaDetalle').addEventListener('dragover',e=>{const r=e.target.closest('.mrow,.docdrop');if(!r)return;e.preventDefault();e.dataTransfer.dropEffect='copy';document.querySelectorAll('.mrow.drag,.docdrop.drag').forEach(x=>x!==r&&x.classList.remove('drag'));r.classList.add('drag')});
$('#vistaDetalle').addEventListener('dragleave',e=>{const r=e.target.closest('.mrow,.docdrop');if(r&&!r.contains(e.relatedTarget))r.classList.remove('drag')});
$('#vistaDetalle').addEventListener('drop',async e=>{
  const dz=e.target.closest('.docdrop');
  if(dz){e.preventDefault();dz.classList.remove('drag');if(!window.api)return;const tid=detalleId,t=state.inquilinos.find(q=>q.id===tid),inicio=dz.dataset.contrato,docs=[];
    for(const file of [...(e.dataTransfer.files||[])].slice(0,20)){const src=window.api.rutaDeArchivo(file);if(!src)continue;const r=await window.api.importarDoc(tid,inicio,src,etiqueta(t));if(r&&r.ok)docs.push(...r.docs);else if(r)toast('No se pudo adjuntar: '+r.error)}
    if(docs.length)agregarDocs(tid,{ok:true,docs,inicio});return}
  const r=e.target.closest('.mrow');if(!r)return;e.preventDefault();r.classList.remove('drag');
  const file=e.dataTransfer.files&&e.dataTransfer.files[0];if(!file||!window.api)return;
  const src=window.api.rutaDeArchivo(file);if(!src)return toast('No se pudo leer ese archivo');
  const tid=detalleId,ym=r.dataset.ym,prev=(state.facturas[tid]||{})[ym];
  setFactura(tid,ym,await window.api.importarFactura(tid,ym,src,etiquetaFac(state.inquilinos.find(q=>q.id===tid),ym),prev?prev.archivo:undefined));
});
window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('drop',e=>e.preventDefault());
const puedeRenovar=(t,c)=>!t.archivado&&c.resc==null&&c.end!=null&&!c.renov;
// Detalle del próximo aumento: mes por mes del IPC que se usa (lo que la tarjeta de arriba no muestra)
// Línea de tiempo del contrato actual: aumentos aplicados (●), próximos (○), período sin cargo y "hoy"
function lineaContrato(t,c){
  const ini=c.gracia?c.gracia.desde:c.m0,finC=c.resc!=null?c.resc+1:c.end,fin=finC!=null?finC:Math.max(NOW+12,c.m0+c.p*3),tot=Math.max(1,fin-ini);
  const X=m=>Math.max(0,Math.min(100,(m-ini)/tot*100));
  const aplicados=new Map(c.steps.slice(1).map(s=>[s.desde,s]));
  const marcas=[];for(let m=c.m0+c.p;m<fin;m+=c.p){const s=aplicados.get(m);
    marcas.push(s?`<i class="mk" style="left:${X(m)}%" title="${esc(`Aumento de ${mn(m)}: ${ars(s.monto)} (+${pc(s.r)})`)}"></i>`:`<i class="mk f" style="left:${X(m)}%" title="${esc(`Aumento de ${mn(m)}${c.pend&&c.pend.mes===m?' (esperando IPC)':''}`)}"></i>`)}
  const hoyX=X(NOW+(new Date().getDate()-1)/30),prox=c.pend?c.pend.mes:c.next?c.next.mes:null;
  const etq=[[0,mns(ini),'ini'],[100,finC!=null?mns(finC-1):'sin fin','fin']];
  if(NOW>=ini&&NOW<fin)etq.push([hoyX,'hoy','hoy']);
  if(prox!=null&&X(prox)-hoyX>9&&100-X(prox)>9)etq.push([X(prox),mns(prox),'']);
  const quedan=finC!=null&&finC>NOW?finC-NOW:null;
  const pie=[c.futuro?`empieza en ${mn(ini)}`:quedan!=null?`quedan ${quedan} ${quedan===1?'mes':'meses'}`:finC!=null?'terminado':'sin fecha de fin',
    c.resc!=null?`<span class="no">rescindido: último mes ${mns(c.resc)}</span>`:'',c.renov?`<span class="ac">renovado desde ${mns(c.renov.m0)}</span>`:''].filter(Boolean).join(' · ');
  return `<h3 class="dh3" style="margin-top:0">Contrato actual · ${mn(ini)} – ${finC!=null?mn(finC-1):'sin fecha de fin'}${finC!=null?` <span class="mut sm">(${finC-ini} meses)</span>`:''}</h3>
    <div class="tlinea"><div class="ln"></div>${c.gracia?`<div class="gr" style="left:0;width:${X(c.gracia.hasta+1)}%" title="Sin cargo"></div>`:''}<div class="dn" style="left:${c.gracia?X(c.gracia.hasta+1):0}%;width:${c.futuro||(c.gracia&&NOW<=c.gracia.hasta)?0:Math.max(0,hoyX-(c.gracia?X(c.gracia.hasta+1):0))}%"></div>${marcas.join('')}${NOW>=ini&&NOW<fin?`<i class="hoy" style="left:${hoyX}%"></i>`:''}${etq.map(([x,l,k])=>`<small class="${k}" style="left:${x}%">${l}</small>`).join('')}</div>
    <p class="tley"><span><i class="mk"></i> aumentos aplicados</span><span><i class="mk f"></i> próximos aumentos</span>${c.gracia?'<span><i class="grl"></i> sin cargo</span>':''}<span class="tq">${pie}</span></p>`;
}
function calculoAumHtml(c){
  if(c.end!=null&&c.end<=NOW)return '';
  const x=c.pend||c.next;if(!x||x.a==null)return '';
  const I=index(official,state.ipcManual),prev=c.vig.monto,meses=[];
  for(let m=x.a+1;m<=x.b;m++){const ok=I.v[m]&&I.v[m-1];
    meses.push(`<div class="cm${ok?'':' pend'}"${ok?'':` title="El INDEC lo publica a mediados de ${MES[(m+1)%12]}"`}><span>${MES[m%12]}${Math.floor(m/12)!==Math.floor((x.a+1)/12)||m===x.a+1?' '+Math.floor(m/12):''}</span><b>${ok?pc(I.v[m]/I.v[m-1]-1)+(I.man.has(m)?' *':''):'pendiente'}</b>${ok?'':`<small>sale mediados de ${MES[(m+1)%12].slice(0,3)}</small>`}</div>`)}
  const conf=c.next&&c.next.exacto,p=x.proy;
  const grande=conf?ars(c.next.exacto.monto):'≈ '+ars(p.montoEst),r=conf?c.next.exacto.r:p.est;
  const parcial=conf?'':p.parcial!=null?`<p class="cparc">Con lo publicado hasta ahora (${p.publicados} de ${x.b-x.a} meses): <b>${ars(p.montoParcial)}</b> · +${pc(p.parcial)}</p>`:'<p class="cparc">Todavía no se publicó ningún mes del período.</p>';
  const nota=conf?'':`<p class="cnota"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg><span>Para estimar, ${p.faltan===1?'el mes que falta repite':`los ${p.faltan} meses que faltan repiten`} el último IPC publicado (${pc(p.g)}). El monto definitivo queda cuando el INDEC publica el último mes.</span></p>`;
  return `<div class="aum"><h3 class="dh3" style="margin-top:0">Cálculo del aumento de ${mn(x.mes)}</h3>
    <p class="sm mut" style="margin:0 0 10px">IPC de cada mes del período:</p>
    <div class="cmeses">${meses.join('')}</div>
    <div class="cres"><div><span>Alquiler actual</span><b>${ars(prev)}</b></div><i aria-hidden="true">→</i><div><span>Aumento</span><b>+${pc(r)}</b></div><i aria-hidden="true">→</i><div class="cnuevo"><span>Nuevo alquiler desde ${mns(x.mes)} · ${conf?'<span class="ac">confirmado</span>':'estimado'}</span><b>${grande}</b></div></div>${parcial}${nota}</div>`;
}
function estadoHtml(t,c){
  let st;
  if(c.futuro)st=`<p class="note e">El contrato empieza en ${mn(c.m0)}.</p>`;
  else if(c.end&&c.end<=NOW)st=`<p class="note e">${c.resc!=null?`Contrato rescindido: último mes ${mn(c.resc)}.`:`Contrato finalizado: último mes ${mn(c.end-1)}.`}</p>`;
  else if(c.renov&&!c.next)st=`<p class="note n">Renovado: desde <b>${mn(c.renov.m0)}</b> empieza el contrato nuevo con <b>${ars(c.renov.steps[0].monto)}</b>.</p>`;
  else if(c.resc!=null)st=`<p class="note p">Contrato rescindido: deja el local después de <b>${mn(c.resc)}</b>. Mes extra a cobrar: <b>${montoMes(c,c.resc).est?'≈ ':''}${ars(extraResc(c))}</b>.</p>`;
  else if(c.pend)st=`<p class="note p">Aumento de <b>${mn(c.pend.mes)}</b> pendiente: falta el IPC de ${mn(c.pend.falta)}, que el INDEC publica a mediados de ${mn(c.pend.falta+1)}.</p>${proyHtml(c.pend.proy,c.p)}`;
  else if(c.next&&c.next.exacto)st=`<p class="note n">Desde <b>${mn(c.next.mes)}</b>: <b>${ars(c.next.exacto.monto)}</b> (+${pc(c.next.exacto.r)}, IPC ${mns(c.next.a+1)}–${mns(c.next.b)}${c.next.exacto.manual?', con dato a mano':''}).</p>`;
  else if(c.next)st=`<p class="note n">Próximo aumento: <b>${mn(c.next.mes)}</b> (IPC ${mns(c.next.a+1)}–${mns(c.next.b)}).</p>${proyHtml(c.next.proy,c.p)}`;
  else st=`<p class="note e">No hay más aumentos dentro del contrato${c.end?' (último mes: '+mn(c.end-1)+')':''}.</p>`;
  return st+(c.renov&&c.next?`<p class="sm mut" style="margin-top:6px">Renovado: desde ${mn(c.renov.m0)}, ${ars(c.renov.steps[0].monto)}.</p>`:'');
}
function historialHtml(c){
  const h=c.steps.slice().reverse().map(s=>`<tr><td>${mn(s.desde)}</td><td>${s.r==null?'Inicio':mns(s.a+1)+' – '+mns(s.b)}</td><td class="n">${s.r==null?'':'+'+pc(s.r)+(s.manual?' *':'')}</td><td class="n">${ars(s.monto)}</td></tr>`).join('');
  return `<details class="hist" open><summary>Historial de aumentos (${c.steps.length-1})</summary><table class="stack"><thead><tr><th>Desde</th><th>IPC usado</th><th class="n">Aumento</th><th class="n">Alquiler</th></tr></thead><tbody>${h}</tbody></table></details>`;
}
// Estado en pocas palabras para la columna izquierda (lo más urgente primero)
function estadoCorto(t,c){
  if(t.archivado)return {k:'neu',txt:'archivado'};
  if(c.end!=null&&c.end<=NOW&&c.renov)return {k:'acc',txt:'renueva '+mns(c.renov.m0)};
  if(c.end!=null&&c.end<=NOW)return {k:'neu',txt:c.resc!=null?'rescindido':'finalizado'};
  const d=deuda(t,c);
  if(d.total>0){const n=d.meses.filter(m=>m!=='resc');return {k:'bad',txt:d.meses.length===1?(n.length?(difIpc(t,c,n[0])?'diferencia ':'debe ')+MES[n[0]%12].slice(0,3):'debe mes extra'):`debe ${d.meses.length} meses`}}
  if(c.pend)return {k:'acc',txt:'esperando IPC'};
  const ms_=mesesFacturables(c),f=state.facturas[t.id]||{},fal=ms_.filter(m=>!f[ms(m)]).length;
  if(fal)return {k:'warn',txt:fal===1?'falta 1 factura':`faltan ${fal} facturas`};
  if(c.next&&c.next.mes-NOW<=1)return {k:'acc',txt:'aumenta '+fechaCorta(c.next.mes)};
  if(c.enGracia)return {k:'neu',txt:'sin cargo hasta '+mns(c.gracia.hasta)};
  if(c.futuro)return {k:'neu',txt:'empieza '+mns(c.m0)};
  return {k:'ok',txt:'al día'};
}
// Cuatro cifras fijas del inquilino + avisos que no son cifras (facturas que faltan, período sin cargo)
function cifrasInq(t,c,dd){
  const box=(l,v,sub,col='',subCol='')=>`<div class="cifra"><span>${l}</span><b${col?` style="color:${col}"`:''}>${v}</b><small${subCol?` style="color:${subCol}"`:''}>${sub}</small></div>`;
  const out=[];
  out.push(box('Alquiler vigente',ars(c.vig.monto),c.futuro?'alquiler inicial':'desde '+mns(c.vig.desde)));
  if(dd.total>0){const nums=dd.meses.filter(m=>m!=='resc'),desde=nums.length?Math.min(...nums):null;
    out.push(box('Saldo pendiente',ars(dd.total),dd.meses.length===1?(nums.length?'debe '+mns(nums[0]):'debe el mes extra'):`${dd.meses.length} meses · desde ${mns(desde)}`,'var(--red)'))}
  else out.push(box('Saldo pendiente','$ 0',mesesFacturables(c).length?'cobros al día':'sin meses a cobrar','',mesesFacturables(c).length?'var(--ok)':''));
  if(c.end!=null&&c.end<=NOW)out.push(box('Próximo aumento','—','contrato terminado'));
  else if(c.pend)out.push(box('Próximo aumento',c.pend.proy?'≈ '+ars(c.pend.proy.montoEst):'Pendiente',`${mns(c.pend.mes)} · esperando el IPC de ${MES[c.pend.falta%12]}`,'','var(--blue)'));
  else if(c.next&&c.next.exacto)out.push(box('Próximo aumento',ars(c.next.exacto.monto),`${mns(c.next.mes)} · +${pc(c.next.exacto.r)} · confirmado`,'','var(--blue)'));
  else if(c.next)out.push(box('Próximo aumento','≈ '+ars(c.next.proy.montoEst),`${mns(c.next.mes)} · +${pc(c.next.proy.est)} estimado`));
  else out.push(box('Próximo aumento','—','no hay más dentro del contrato'));
  if(c.futuro)out.push(box('Contrato','Empieza',mn(c.m0)));
  else if(c.end!=null&&c.end<=NOW)out.push(box('Contrato',c.resc!=null?'Rescindido':'Finalizado','último mes '+mns(c.resc!=null?c.resc:c.end-1)));
  else if(c.resc!=null)out.push(box('Contrato','Rescindido',`deja el local tras ${mns(c.resc)}`,'var(--red)'));
  else if(c.renov)out.push(box('Contrato','Renovado',`nuevo desde ${mns(c.renov.m0)} · ${ars(c.renov.steps[0].monto)}`,'','var(--blue)'));
  else if(c.end!=null){const k=c.end-NOW;out.push(box('Contrato',mns(c.end-1),k<=12?`último mes · quedan ${k} ${k===1?'mes':'meses'}`:'último mes','',k<=6?'var(--red)':k<=12?'var(--amb)':''))}
  else out.push(box('Contrato','Sin fin','sin fecha de fin'));
  const av=[];
  if(t.archivado)av.push(`<span class="chip neu">Archivado el ${esc(fdate(String(t.archivado)))}: no genera avisos ni cuenta en el inicio</span>`);
  if(c.enGracia)av.push(`<span class="chip neu">Sin cargo hasta ${mns(c.gracia.hasta)}${c.gracia.motivo?' · '+esc(c.gracia.motivo):''}</span>`);
  return `<div class="cifras">${out.join('')}</div>${av.length?`<div class="chips" style="margin:-8px 0 20px">${av.join('')}</div>`:''}`;
}
// Etiquetas de estado para la fila compacta
function chipsHtml(t,c){
  if(t.archivado)return `<span class="chip neu">Archivado el ${esc(fdate(String(t.archivado)))}</span>`;
  const out=[],ch=(k,x)=>`<span class="chip ${k}">${x}</span>`;
  if(c.enGracia)out.push(ch('neu',`Sin cargo hasta ${mns(c.gracia.hasta)}${c.gracia.motivo?' · '+esc(c.gracia.motivo):''}`));
  else if(c.futuro)out.push(ch('neu',`Empieza ${mns(c.m0)}`));
  else if(c.end!=null&&c.end<=NOW)out.push(ch('neu',c.resc!=null?`Rescindido · último mes ${mns(c.resc)}`:`Finalizado · último mes ${mns(c.end-1)}`));
  else if(c.resc!=null)out.push(ch('bad',`Rescindido · deja el local tras ${mns(c.resc)} · extra ${montoMes(c,c.resc).est?'≈ ':''}${ars(extraResc(c))}`));
  else if(c.pend)out.push(ch('acc',`Aumento ${mns(c.pend.mes)}: esperando IPC de ${MES[c.pend.falta%12]}`));
  else if(c.next&&c.next.exacto)out.push(ch('acc',`${fechaCorta(c.next.mes)}: ${ars(c.next.exacto.monto)} confirmado`));
  else if(c.next)out.push(ch('neu',`${fechaCorta(c.next.mes)}: ≈ ${ars(c.next.proy.montoEst)}`));
  if(c.renov)out.push(ch('acc',`Renueva ${mns(c.renov.m0)}: ${ars(c.renov.steps[0].monto)}`));
  const d=deuda(t,c);
  if(d.total>0){const nums=d.meses.filter(m=>m!=='resc'),desde=nums.length?Math.min(...nums):null;
    out.push(ch('bad',d.meses.length===1?(nums.length?`Debe ${MES[nums[0]%12].slice(0,3)} · ${ars(d.total)}`:`Debe el mes extra · ${ars(d.total)}`):`Debe ${d.meses.length} meses desde ${mns(desde)} · ${ars(d.total)}`))}
  else if(mesesFacturables(c).length)out.push(ch('ok','Cobros al día'));
  const ms_=mesesFacturables(c),f=state.facturas[t.id]||{},faltan=ms_.filter(m=>!f[ms(m)]).length;
  if(ms_.length)out.push(faltan?ch('warn',faltan===1?'Falta 1 factura':`Faltan ${faltan} facturas`):ch('ok','Facturas al día'));
  if(c.end!=null&&c.end>NOW&&!c.renov){const k=c.end-NOW;out.push(ch(k<=3?'warn':'neu',`Último mes: ${mns(c.end-1)}`))}
  return out.join('');
}
function card(t,c){
  const v=c.vig,id=esc(t.id);
  return `<article class="t">
    <div class="t-n"><button type="button" class="tname" data-act="ver" data-id="${id}"><h3>${esc(t.nombre)}</h3></button><p class="sm mut">${esc(t.local||t.doc||'')||'&nbsp;'}</p></div>
      <div class="acts t-l"><button class="link" type="button" data-act="ver" data-id="${id}">Facturas</button><button class="link" type="button" data-act="txtfac" data-id="${id}" title="Copia el texto para la factura de ${MES[NOW%12]}">Texto factura</button><button class="link" type="button" data-act="edit" data-id="${id}">Editar</button>${puedeRenovar(t,c)&&c.end-NOW<=6?`<button class="link" type="button" data-act="renovar" data-id="${id}">Renovar</button>`:''}</div>
    <div class="t-a"><p class="amt">${ars(v.monto)}</p><p class="sm mut">${c.futuro?'alquiler inicial':'desde '+mn(v.desde)}</p></div>
    <div class="chips t-c">${chipsHtml(t,c)}</div>
  </article>`;
}
function aviso(t,c){
  const loc=t.local?` del ${t.local}`:'';
  if(c.next&&c.next.exacto)return `Hola ${t.nombre}: según lo acordado en el contrato, a partir de ${mn(c.next.mes)} el alquiler${loc} se actualiza por IPC (INDEC, ${mn(c.next.a+1)} a ${mn(c.next.b)}) un ${pc(c.next.exacto.r)}, de ${ars(c.vig.monto)} a ${ars(c.next.exacto.monto)}.`;
  const s=c.vig;if(s.r!=null){const prev=c.steps[c.steps.length-2].monto;return `Hola ${t.nombre}: según lo acordado en el contrato, a partir de ${mn(s.desde)} el alquiler${loc} se actualiza por IPC (INDEC, ${mn(s.a+1)} a ${mn(s.b)}) un ${pc(s.r)}, de ${ars(prev)} a ${ars(s.monto)}.`}
  return `Hola ${t.nombre}: el alquiler${loc} vigente es de ${ars(s.monto)}.`;
}
function cuitOk(x){if(x.length!==11)return false;const w=[5,4,3,2,7,6,5,4,3,2];let s=0;for(let i=0;i<10;i++)s+=w[i]*+x[i];let r=11-s%11;if(r===11)r=0;return r!==10&&r===+x[10]}
const etiqueta=t=>String((t&&(t.corto||t.nombre))||'').trim();
$('#fGracia').addEventListener('change',()=>{$('#graciaBox').hidden=!$('#fGracia').checked;if($('#fGracia').checked&&!$('#fGraciaHasta').value){const i0=mi($('#fInicio').value);if(i0!=null)$('#fGraciaHasta').value=ms(i0+11)}});
const etiquetaFac=(t,ym)=>{if(ym!=='resc')return etiqueta(t);const c=calcT(t,index(official,state.ipcManual),NOW);return `${c.resc!=null?ms(c.resc):''} - ${etiqueta(t)} - mes extra rescisión`};
function cortoEj(){const n=$('#fCorto').value.trim()||$('#fNombre').value.trim();$('#fCortoEj').textContent=n?`Las facturas se guardan como: ${ms(NOW)} - ${n}.pdf`:''}
$('#fCorto').addEventListener('input',cortoEj);$('#fNombre').addEventListener('input',cortoEj);
function docCheck(){const x=$('#fDoc').value.replace(/\D/g,'');$('#docWarn').textContent=!x?'':x.length===11?(cuitOk(x)?'':'El CUIT no parece válido (dígito verificador).'):(x.length===7||x.length===8)?'':'Un DNI tiene 7 u 8 dígitos y un CUIT 11.'}
function openForm(t){
  editing=t?t.id:null;const rv=t&&calcT(t,index(official,state.ipcManual),NOW).renov;$('#formTitle').textContent=t?(rv?`Editar inquilino (contrato nuevo desde ${mn(rv.m0)})`:'Editar inquilino'):'Nuevo inquilino';
  $('#fNombre').value=t?t.nombre:'';$('#fDoc').value=t?t.doc||'':'';$('#fLocal').value=t?t.local||'':'';$('#fMonto').value=t?miles(Math.round(t.monto)):'';
  $('#fInicio').value=t?t.inicio:ms(NOW);$('#fPeriodo').value=String(t?t.periodo:4);$('#fDur').value=t?String(t.duracion??36):'36';$('#fRez').value=String(t?t.rezago||1:1);$('#fNotas').value=t?t.notas||'':'';$('#fGracia').checked=!!(t&&t.sinCargo);$('#fGraciaHasta').value=t&&t.sinCargo?t.sinCargo.hasta:'';$('#fGraciaMotivo').value=t&&t.sinCargo?t.sinCargo.motivo||'':'';$('#graciaBox').hidden=!$('#fGracia').checked;$('#fCorto').value=t?t.corto||'':'';cortoEj();
  $('#formErr').textContent='';docCheck();$('#mForm').hidden=false;$('#fNombre').focus();
}
const close=()=>{$('#mForm').hidden=true;$('#mConfirm').hidden=true;$('#mCobro').hidden=true;$('#mRenov').hidden=true;$('#mResc').hidden=true};
let askFn=null,askNo=null;
function ask(title,text,btn,fn,no){askNo=no||null;$('#cTitle').textContent=title;$('#cText').textContent=text;$('#cYes').textContent=btn;askFn=fn;$('#mConfirm').hidden=false;$('#cYes').focus()}
$('#btnAdd').addEventListener('click',()=>openForm(null));
$('#ipcLine').addEventListener('click',()=>{if(detalleId&&window.innerWidth<=1000)detalleId=null;showTab('ipc')});
$('#fCancel').addEventListener('click',close);
$('#fDoc').addEventListener('input',docCheck);
// ---- Atajos de teclado ----
const TABS=['alquileres','resumen','ipc','calculo','ajustes'];
const hayModal=()=>[...document.querySelectorAll('.modal')].some(m=>!m.hidden);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(hayModal())close();else if(detalleId&&!$('#panel-alquileres').hidden)volverResumen();return}
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&detalleId&&!hayModal()&&!e.target.closest('input,textarea,select')&&!$('#panel-alquileres').hidden){
    const ids=[...document.querySelectorAll('#mdList .mditem[data-id],#mdFin[open] .mditem[data-id],#mdArch[open] .mditem[data-id]')].map(b=>b.dataset.id),i=ids.indexOf(detalleId);
    const j=i<0?0:i+(e.key==='ArrowDown'?1:-1);if(ids.length&&j>=0&&j<ids.length){e.preventDefault();const keep=detTab;abrirDetalle(ids[j]);detTab=keep;render();const b=document.querySelector(`.mditem[data-id="${CSS.escape(ids[j])}"]`);if(b)b.scrollIntoView({block:'nearest'})}
    return;
  }
  if(!(e.ctrlKey||e.metaKey)||e.altKey||hayModal())return;
  const k=e.key.toLowerCase();
  if(k==='n'){e.preventDefault();openForm(null)}
  else if(k==='f'){e.preventDefault();if(detalleId&&window.innerWidth<=1000){detalleId=null;render()}showTab('alquileres');const q=$('#q');if(!$('#listbar').hidden){q.focus();q.select()}}
  else if(/^[1-5]$/.test(k)){e.preventDefault();const t=TABS[+k-1];if(t==='alquileres'&&detalleId&&!$('#panel-alquileres').hidden){volverResumen();return}showTab(t);if(!anchoCompleto())window.scrollTo(0,0)}
});
// ---- Menú del clic derecho ----
async function subirFactura(tid,ym){
  if(!window.api)return;const t=state.inquilinos.find(q=>q.id===tid),x=(state.facturas[tid]||{})[ym];
  setFactura(tid,ym,await window.api.elegirFactura(tid,ym,etiquetaFac(t,ym),x?x.archivo:undefined));
}
document.addEventListener('contextmenu',async e=>{
  if(!window.api||!window.api.menuContextual||e.target.closest('input,textarea,select'))return;
  const fila=e.target.closest('#list .t,#finList .t,#archList .t,.mditem[data-id]'),mes=e.target.closest('#vistaDetalle .mrow');
  if(!fila&&!mes)return;
  if(mes&&!mes.dataset.ym||mes&&mes.classList.contains('mhead'))return;
  e.preventDefault();
  if(fila)menuMes(fila.dataset.id||fila.querySelector('[data-act=ver]').dataset.id,ms(NOW),true);else menuMes(detalleId,mes.dataset.ym,false);
});
// Menú de un mes (clic derecho o botón ⋯): todas las acciones del cobro y la factura
async function menuMes(tid,ym,fila){
  if(!window.api||!window.api.menuContextual)return;
  const t=state.inquilinos.find(q=>q.id===tid);if(!t)return;
  const cb=(state.cobros[tid]||{})[ym],fa=(state.facturas[tid]||{})[ym],nm=ym==='resc'?'mes extra':MES[mi(ym)%12];
  const items=[];
  if(fila)items.push({id:'ver',label:'Abrir '+t.nombre},{sep:1});
  items.push({id:'cobro',label:(cb?'Editar cobro de ':'Registrar cobro de ')+nm},{id:'factura',label:(fa?'Reemplazar factura de ':'Subir factura de ')+nm});
  if(fa)items.push({id:'abrirfac',label:'Abrir factura de '+nm});
  if(ym!=='resc')items.push({id:'texto',label:'Copiar texto de factura de '+nm});
  if(fa&&!fila)items.push({sep:1},{id:'carpeta',label:'Ver la factura en la carpeta'},{id:'quitarfac',label:'Quitar factura de '+nm});
  if(fila)items.push({sep:1},{id:'editar',label:'Editar inquilino'});
  let r;try{r=await window.api.menuContextual(items)}catch(err){return toast(MSG_REINICIO)}
  if(r==='ver')abrirDetalle(tid);
  else if(r==='cobro')abrirCobro(tid,ym);
  else if(r==='factura')subirFactura(tid,ym);
  else if(r==='abrirfac'){const x=await window.api.abrirFactura(fa.archivo);if(!x.ok)toast('No se pudo abrir: '+x.error)}
  else if(r==='texto')copiarTextoFactura(t,mi(ym));
  else if(r==='editar')openForm(t);
  else if(r==='carpeta')accionFac('carpeta',tid,ym);
  else if(r==='quitarfac')accionFac('quitar',tid,ym);
}
$('#form').addEventListener('submit',e=>{
  e.preventDefault();
  const nombre=$('#fNombre').value.trim(),monto=Math.round(Number($('#fMonto').value.replace(/[^\d,]/g,'').replace(',','.'))),raw=$('#fInicio').value.trim();
  const mm=/^(\d{1,2})[\/-](\d{4})$/.exec(raw),inicio=mm?`${mm[2]}-${mm[1].padStart(2,'0')}`:raw.slice(0,7);
  if(!nombre||!(monto>0)||mi(inicio)==null){$('#formErr').textContent='Completá nombre, alquiler inicial y mes de inicio (AAAA-MM).';return}
  const t={id:editing||('t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)),nombre,doc:$('#fDoc').value.trim(),local:$('#fLocal').value.trim(),monto,inicio,
    periodo:+$('#fPeriodo').value,duracion:Math.max(0,parseInt($('#fDur').value,10)||0),rezago:+$('#fRez').value,notas:$('#fNotas').value.trim(),corto:$('#fCorto').value.trim(),sinCargo:null};
  if($('#fGracia').checked){const h=mi($('#fGraciaHasta').value.trim().slice(0,7)),i0=mi(inicio),dd=t.duracion;
    if(h==null||h<i0){$('#formErr').textContent='Indicá hasta qué mes es sin cargo (igual o posterior al inicio).';return}
    if(dd&&h>=i0+dd-1){$('#formErr').textContent='El período sin cargo tiene que terminar antes del fin del contrato.';return}
    t.sinCargo={hasta:ms(h),motivo:$('#fGraciaMotivo').value.trim()}}
  const i=state.inquilinos.findIndex(x=>x.id===t.id);
  // Contrato renovado: si cambia el mes de inicio, el contrato anterior se estira o se acorta para que no queden meses sin contrato.
  let msgAnt='';const act0=i>=0?state.inquilinos[i]:null,ants=act0&&Array.isArray(act0.anteriores)?act0.anteriores:[];
  if(ants.length&&mi(act0.inicio)!==mi(inicio)){
    const u=ants[ants.length-1],g=u.sinCargo&&mi(u.sinCargo.hasta),desde=g!=null&&g>=mi(u.inicio)?g+1:mi(u.inicio),n0=mi(inicio);
    if(n0<=desde){$('#formErr').textContent=`Es un contrato renovado: tiene que empezar después de ${mn(desde)}, cuando empieza el anterior.`;return}
    // Si el local estuvo libre entre los dos contratos, el anterior no se estira más allá de su fin.
    const dur=u.hueco?Math.min(+u.durOrig||n0-mi(u.inicio),n0-mi(u.inicio)):n0-mi(u.inicio);
    t.anteriores=[...ants.slice(0,-1),{...u,duracion:dur}];if(dur!==+u.duracion)msgAnt=`. El contrato anterior ahora llega hasta ${mn(mi(u.inicio)+dur-1)}`}
  const guardar=()=>{const j=state.inquilinos.findIndex(x=>x.id===t.id);if(j>=0){
    // Los documentos se guardan con el mes en que empieza su contrato: si ese mes cambia, se pasan al nuevo.
    const I=index(official,state.ipcManual),nuevo={...state.inquilinos[j],...t},k0=ms(calc(state.inquilinos[j],I,NOW).m0),k1=ms(calc(nuevo,I,NOW).m0);
    if(k0!==k1&&state.docs[t.id])state.docs={...state.docs,[t.id]:state.docs[t.id].map(d=>d.contrato===k0?{...d,contrato:k1}:d)};
    state.inquilinos[j]=nuevo}else state.inquilinos.push(t);close();save();render();toast(j>=0?'Cambios guardados'+msgAnt:'Inquilino agregado')};
  if(i<0)return guardar();
  // Protección del historial: avisar si el cambio altera montos de meses ya cobrados
  const I=index(official,state.ipcManual),viejo=state.inquilinos[i],cv=calcT(viejo,I,NOW),cn=calcT({...viejo,...t},I,NOW),co=state.cobros[t.id]||{};
  const cambios=Object.keys(co).filter(k=>k!=='resc'&&mi(k)!=null&&mi(k)<=NOW).sort().map(k=>[k,montoMes(cv,mi(k)).monto,montoMes(cn,mi(k)).monto]).filter(([,a,b])=>a!==b);
  if(!cambios.length)return guardar();
  $('#mForm').hidden=true;
  ask(`Este cambio modifica ${cambios.length} ${cambios.length===1?'mes ya cobrado':'meses ya cobrados'}`,cambios.slice(0,4).map(([k,a,b])=>`${mn(mi(k))}: ${ars(a)} → ${ars(b)}`).join(' · ')+(cambios.length>4?` · y ${cambios.length-4} más`:'')+'. Los cobros registrados no cambian, pero el saldo de esos meses se recalcula.','Guardar igual',guardar,()=>{$('#mForm').hidden=false});
});
$('#cNo').addEventListener('click',()=>{const f=askNo;askNo=null;askFn=null;close();if(f)f()});
$('#cYes').addEventListener('click',()=>{const f=askFn;askFn=null;askNo=null;close();if(f)f()});
// ---- Archivar: sale del inicio, los avisos y las listas, pero sus cobros siguen en el Resumen ----
function setArchivado(id,f){const j=state.inquilinos.findIndex(q=>q.id===id);if(j<0)return;const x={...state.inquilinos[j]};if(f)x.archivado=f;else delete x.archivado;state.inquilinos[j]=x;save();render()}
function archivar(t){
  const c=calcT(t,index(official,state.ipcManual),NOW),d=deuda(t,c),sigue=c.end==null||c.end>NOW||!!c.renov;
  ask(`¿Archivar a ${t.nombre}?`,[sigue?`Su contrato sigue vigente${c.end!=null&&!c.renov?` hasta ${mn(c.end-1)}`:''}: si se fue antes, conviene registrar primero la rescisión. Desde ${mn(NOW+1)} no se le cuentan más meses.`:'',
    d.total>0?`Quedan ${ars(d.total)} sin cobrar: dejan de figurar en "Por cobrar" y el Resumen los muestra aparte.`:'',
    'No vas a recibir más avisos suyos. Sus cobros, facturas y contratos se conservan, y podés reactivarlo cuando quieras.'].filter(Boolean).join(' '),'Archivar',()=>{
    setArchivado(t.id,hoy());toast(`${t.nombre} archivado`,()=>setArchivado(t.id,''))});
}
function desarchivar(t){
  const I=index(official,state.ipcManual),n=mesesFacturables(calcT({...t,archivado:''},I,NOW)).length-mesesFacturables(calcT(t,I,NOW)).length;
  const ok=()=>{const f=t.archivado;setArchivado(t.id,'');toast(`${t.nombre} reactivado`,()=>setArchivado(t.id,f))};
  if(n<=0)return ok();
  ask(`¿Reactivar a ${t.nombre}?`,`Se ${n===1?'vuelve a contar 1 mes':`vuelven a contar ${n} meses`} de alquiler desde que lo archivaste. Si no estuvo alquilando, registrá después una rescisión.`,'Reactivar',ok);
}
function borrarInquilino(id){
  const i=state.inquilinos.findIndex(x=>x.id===id);if(i<0)return;
  const [t]=state.inquilinos.splice(i,1);if(detalleId===id)detalleId=null;save();render();
  toast(`${t.nombre} eliminado`,()=>{state.inquilinos.push(t);save();render()});
}
$('#toastBtn').addEventListener('click',()=>{const u=undo;$('#toast').hidden=true;undo=null;if(u)u()});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act],[data-man]');if(!b)return;
  if(b.dataset.man){delete state.ipcManual[b.dataset.man];save();render();return}
  const t=state.inquilinos.find(x=>x.id===b.dataset.id),a=b.dataset.act;
  if(a==='add')openForm(null);
  else if(a==='demo'){state.inquilinos.push({id:'ej1',nombre:'Panadería La Espiga (ejemplo)',doc:'30-71234567-0',local:'Local 1',monto:450000,inicio:'2026-03',periodo:4,duracion:36,rezago:1,notas:'Ejemplo: podés borrarlo'},{id:'ej2',nombre:'María Gómez (ejemplo)',doc:'27-28765432-1',local:'Local 2',monto:380000,inicio:'2025-08',periodo:4,duracion:36,rezago:2,notas:'Ejemplo: podés borrarlo'});save();render()}
  else if(a==='edit'&&t)openForm(t);
  else if(a==='del'&&t)ask(`¿Eliminar a ${t.nombre}?`,`${t.archivado?'':'Si ya no alquila, conviene archivarlo: sus cobros siguen en el Resumen. '}Al eliminarlo, lo que pagó deja de contarse en los totales de todos los años. Vas a poder deshacerlo durante unos segundos. Sus facturas quedan guardadas en la carpeta de datos.`,'Eliminar',()=>borrarInquilino(t.id));
  else if(a==='archivar'&&t)archivar(t);
  else if(a==='desarchivar'&&t)desarchivar(t);
  else if(a==='ver'&&t)abrirDetalle(t.id);
  else if(a==='cargaInicial'&&t)cargaInicial(t.id);
  else if(a==='renovar'&&t)abrirRenov(t);
  else if(a==='hcob'&&t)abrirCobro(t.id,b.dataset.ym);
  else if(a==='hfac'&&t)subirFactura(t.id,b.dataset.ym);
  else if(a==='rescindir'&&t)abrirResc(t);
  else if(a==='desrescindir'&&t)desrescindir(t);
  else if(a==='desrenovar'&&t)desrenovar(t);
  else if(a==='volver')volverResumen();
  else if(a==='txtfac'&&t)copiarTextoFactura(t,NOW);
  else if(a==='copy'&&t){const txt=aviso(t,calcT(t,index(official,state.ipcManual),NOW));try{await navigator.clipboard.writeText(txt);toast('Aviso copiado: pegalo en WhatsApp o en un mail')}catch(err){toast(txt)}}
});
$('#manForm').addEventListener('submit',e=>{
  e.preventDefault();const p=Number($('#manPct').value.replace(',','.'));if(!isFinite(p)||Math.abs(p)>50)return toast('Ingresá un porcentaje, por ejemplo 2,1');
  const I=index(official,state.ipcManual);state.ipcManual={...state.ipcManual,[ms(I.last+1)]:p};$('#manPct').value='';save();render();
});
let revPend=null;
function applySerie(x){revPend=x&&x.revPendiente&&Array.isArray(x.revPendiente.cambios)&&x.revPendiente.cambios.length?x.revPendiente:null;if(x&&x.informes&&typeof x.informes==='object')for(const [k,u] of Object.entries(x.informes))if(mi(k)!=null&&typeof u==='string'&&/^https:\/\/www\.indec\.gob\.ar\//.test(u))informes[k]=u;const o=series(x);if(Object.keys(o).length>=Object.keys(BASE).length){official={...BASE,...o};offUpd=typeof x.actualizado==='string'?x.actualizado:null}}
async function buscarIpc(manual){
  const btn=$('#btnIpc');btn.disabled=true;btn.textContent='Buscando…';$('#ipcLine').innerHTML='Buscando IPC…';buscandoIpc=true;$('#ipcStatus').hidden=false;$('#ipcStatus').textContent='Consultando la serie oficial del INDEC…';
  const antes=index(official,{}).last;
  try{
    const r=await store.actualizarIpc();
    ultimaBusquedaOk=!!(r&&r.ok);
    if(r&&r.ok){applySerie(r.serie);const ahora=index(official,{}).last;
      $('#ipcStatus').textContent=ahora>antes?`Nuevo dato: ${mn(ahora)}.`:'Ya tenés el último dato publicado.';
      if(manual||ahora>antes)toast(ahora>antes?`IPC actualizado hasta ${mn(ahora)}`:'El IPC ya estaba al día');
      if(ahora>antes)avisoIpc(ahora);}
    else{try{const x=await store.leerIpc();if(x)applySerie(x)}catch(e){}$('#ipcStatus').textContent='Sin conexión con la fuente oficial: se usan los datos guardados.';if(manual)toast('No se pudo consultar el IPC: '+((r&&r.error)||'sin conexión'))}
  }catch(e){ultimaBusquedaOk=false}
  btn.disabled=false;btn.textContent='Buscar IPC ahora';buscandoIpc=false;render();chequearAvisos();
}
$('#btnIpc').addEventListener('click',()=>buscarIpc(true));
const hoy=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const api=window.api;
$('#btnBackup').addEventListener('click',async()=>{
  if(!api)return toast('Disponible en la app de escritorio');
  const f=await api.exportar(`alquileres-copia-${hoy()}.json`,JSON.stringify(state,null,2),{name:'Copia de seguridad',extensions:['json']});
  if(f)toast('Copia guardada en '+f);
});
$('#btnRestore').addEventListener('click',async()=>{
  if(!api)return toast('Disponible en la app de escritorio');
  const o=await api.importar();if(!o)return;
  const n=norm(o);if(!n.inquilinos.length)return toast('El archivo no tiene inquilinos válidos');
  const cant=k=>`${k} ${k===1?'inquilino':'inquilinos'}`,cob=s=>{const q=Object.values(s.cobros).reduce((q,m)=>q+Object.keys(m).length,0);return `${q} ${q===1?'cobro':'cobros'}`};
  ask('¿Reemplazar tus datos por esta copia?',`La copia tiene ${cant(n.inquilinos.length)} y ${cob(n)}. Ahora tenés ${cant(state.inquilinos.length)} y ${cob(state)}: se reemplazan por los de la copia. Los archivos de facturas y contratos no se tocan. Podés deshacerlo enseguida.`,'Reemplazar',()=>{
    const prev=state;state=n;save();render();
    toast(`Copia restaurada: ${cant(n.inquilinos.length)}`,()=>{state=prev;save();render()});
  });
});
$('#btnCsv').addEventListener('click',async()=>{
  if(!api)return toast('Disponible en la app de escritorio');
  const I=index(official,state.ipcManual),q=s=>'"'+String(s??'').replace(/"/g,'""')+'"';
  const rows=[['Nombre','DNI/CUIT','Local','Inicio','Aumenta cada (meses)','Alquiler inicial','Alquiler vigente','Vigente desde','Próximo aumento','Monto próximo','Estado','Saldo pendiente']];
  for(const t of state.inquilinos){const c=calcT(t,I,NOW);
    rows.push([t.nombre,t.doc,t.local,mn(c.m0),c.p,c.steps[0].monto,c.vig.monto,mn(c.vig.desde),c.next?mn(c.next.mes):'',c.next&&c.next.exacto?c.next.exacto.monto:'',t.archivado?'Archivado':c.pend?'Pendiente de IPC':c.end&&c.end<=NOW?'Finalizado':'Al día',deuda(t,c).total]);}
  const csv='﻿'+rows.map(r=>r.map(q).join(';')).join('\r\n');
  const f=await api.exportar(`alquileres-${hoy()}.csv`,csv,{name:'Excel (CSV)',extensions:['csv']});
  if(f)toast('Planilla guardada en '+f);
});
$('#btnFolder').addEventListener('click',()=>{if(api)api.abrirCarpeta();else toast('Disponible en la app de escritorio')});
// Etiquetas de columnas para tablas en pantallas angostas
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document.body,{childList:true,subtree:true});
// Si la app queda abierta y cambia el mes, recalcular
window.addEventListener('focus',()=>{const d=new Date(),n=d.getFullYear()*12+d.getMonth();if(n!==NOW){NOW=n;render()}});
// Pestañas
// ---- Copia mensual por mail ----
async function pintarMail(){
  if(!api||!api.mailEstado){$('#mailForm').hidden=true;return}
  let e;try{e=await api.mailEstado()}catch(err){return}
  $('#mailOn').checked=e.habilitado;$('#mailUser').value=e.usuario||'';$('#mailPara').value=e.para||'';
  $('#mailClave').value='';$('#mailClave').placeholder=e.tieneClave?'Guardada (escribí una nueva solo si querés cambiarla)':'xxxx xxxx xxxx xxxx';
  const [tipo,cuando,det]=String(e.ultimoResultado||'').split('|'),f=cuando?new Date(cuando).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}):'';
  const ult=e.ultimoEnviado?`${MES[+e.ultimoEnviado.slice(5,7)-1]} ${e.ultimoEnviado.slice(0,4)}`:'';
  $('#mailEstado').textContent=!e.habilitado?'Desactivada.':tipo==='error'?`El último intento (${f}) falló: ${det}. Se reintenta cada hora.`:tipo==='ok'?`Última copia enviada: ${ult} (${f}). La próxima sale el último día de este mes.`:`Activada. La primera copia sale el último día de ${MES[NOW%12]}.`;
  $('#mailEstado').style.color=tipo==='error'&&e.habilitado?'var(--red)':'';
}
$('#mailForm').addEventListener('submit',async ev=>{
  ev.preventDefault();$('#mailErr').textContent='';
  const d={habilitado:$('#mailOn').checked,usuario:$('#mailUser').value.trim(),para:$('#mailPara').value.trim(),clave:$('#mailClave').value};
  if(d.habilitado&&!d.usuario){$('#mailErr').textContent='Ingresá tu cuenta de Gmail.';return}
  const r=await api.mailGuardar(d);if(!r.ok){$('#mailErr').textContent=r.error;return}
  if(d.habilitado&&!r.estado.tieneClave){$('#mailErr').textContent='Falta la contraseña de aplicación.';}
  pintarMail();toast('Copia mensual guardada');
});
$('#mailProbar').addEventListener('click',async()=>{
  if(!api||!api.mailProbar)return;const b=$('#mailProbar');b.disabled=true;b.textContent='Enviando…';$('#mailErr').textContent='';
  try{if($('#mailClave').value||$('#mailUser').value){const r0=await api.mailGuardar({habilitado:$('#mailOn').checked,usuario:$('#mailUser').value.trim(),para:$('#mailPara').value.trim(),clave:$('#mailClave').value});if(!r0.ok){$('#mailErr').textContent=r0.error;return}}
    const r=await api.mailProbar();
    if(r.ok)toast(`Prueba enviada${r.partes>1?` en ${r.partes} mails`:''}: datos y ${r.nFact} ${r.nFact===1?'factura':'facturas'}${r.nDocs?` y ${r.nDocs} ${r.nDocs===1?'documento':'documentos'} de contratos`:''}, ${r.mb.toLocaleString('es-AR',{maximumFractionDigits:1})} MB. Revisá tu correo.`);
    else $('#mailErr').textContent=/Invalid login|535|Username and Password not accepted/i.test(r.error)?'Gmail rechazó el acceso: revisá la cuenta y la contraseña de aplicación.':'No se pudo enviar: '+r.error;
  }catch(err){$('#mailErr').textContent=/No handler registered/i.test(String(err&&err.message))?MSG_REINICIO:'No se pudo enviar: '+(err&&err.message||err)}
  finally{b.disabled=false;b.textContent='Enviar una prueba ahora';pintarMail()}
});
if(api&&api.onMailEstado)api.onMailEstado(()=>pintarMail());
// ---- Pestañas de Ajustes ----
function showSub(k){
  if(k==='datos')pintarCopias();
  if(!document.querySelector(`[data-subp="${k}"]`))k='general';
  for(const b of document.querySelectorAll('[data-sub]'))b.setAttribute('aria-selected',String(b.dataset.sub===k));
  for(const p of document.querySelectorAll('[data-subp]'))p.hidden=p.dataset.subp!==k;
  try{localStorage.setItem('alq-sub',k)}catch(e){}
}
for(const b of document.querySelectorAll('[data-sub]'))b.addEventListener('click',()=>showSub(b.dataset.sub));
{let k='general';try{k=localStorage.getItem('alq-sub')||k}catch(e){}showSub(k)}
// ---- Revisión del IPC ----
document.addEventListener('click',e=>{if(!e.target.closest('#btnRevAcepta'))return;
  ask('¿Usar los valores nuevos del IPC?','Se recalculan los aumentos con los índices corregidos por la fuente oficial. Pueden cambiar montos de meses ya cobrados.','Usar valores nuevos',async()=>{
    try{const r=await api.aceptarRevisionIpc();if(r&&r.ok){applySerie(r.serie);render();toast('Se aplicaron los valores nuevos del IPC')}}catch(err){toast(MSG_REINICIO)}});
});
// ---- Copias diarias ----
async function pintarCopias(){
  if(!api||!api.listarCopias){$('#copiasBox').hidden=true;return}
  let l=[];try{l=await api.listarCopias()}catch(e){$('#copiasInfo').textContent=MSG_REINICIO;return}
  $('#copiasInfo').textContent=l.length?`${l.length} ${l.length===1?'copia guardada':'copias guardadas'}. La más reciente es del ${fdate(l[0].fecha)}.`:'Todavía no hay copias: la primera se guarda la próxima vez que cambies algo.';
  $('#copiaSel').innerHTML=l.map(c=>`<option value="${esc(c.nombre)}">${esc(fdate(c.fecha))} · ${c.inquilinos} ${c.inquilinos===1?'inquilino':'inquilinos'}</option>`).join('');
  $('#copiaSel').disabled=$('#btnCopiaRest').disabled=!l.length;
}
$('#btnCopiaRest').addEventListener('click',async()=>{
  const n=$('#copiaSel').value;if(!n)return;const o=await api.leerCopia(n);const nn=norm(o);
  if(!o||!nn.inquilinos.length)return toast('Esa copia no tiene inquilinos válidos');
  ask(`¿Restaurar la copia del ${fdate(n.slice(6,16))}?`,`Se reemplazan los datos actuales por los de esa copia (${nn.inquilinos.length} inquilinos). Los archivos de facturas y contratos no se tocan. Podés deshacerlo enseguida.`,'Restaurar',()=>{
    const prev=state;state=nn;save();render();toast('Copia restaurada',()=>{state=prev;save();render()});
  });
});
$('#btnCopiasCarpeta').addEventListener('click',()=>{if(api&&api.abrirCopias)api.abrirCopias()});
// ---- Búsqueda y orden ----
const normTxt=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim();
try{const o=localStorage.getItem('alq-orden');if(o)$('#orden').value=o}catch(e){}
$('#q').addEventListener('input',()=>render());
$('#orden').addEventListener('change',()=>{try{localStorage.setItem('alq-orden',$('#orden').value)}catch(e){}render()});
// ---- Gráficos (SVG dibujado al tamaño real) ----
const fmtCorto=n=>n>=1e6?(n/1e6).toLocaleString('es-AR',{maximumFractionDigits:1})+' M':n>=1e3?Math.round(n/1e3)+' mil':String(Math.round(n));
function ejeY(max){const p=Math.pow(10,Math.floor(Math.log10(max||1))),st=[1,2,2.5,5,10].map(k=>k*p).find(k=>max/k<=4)||p*10;const t=[];for(let v=0;v<=max+1e-9;v+=st)t.push(v);if(t[t.length-1]<max)t.push(t[t.length-1]+st);return t}
function dibujarBarras(svg,datos,o){
  const W=svg.clientWidth,H=svg.clientHeight;if(!W||!H)return;
  const ml=o.ml||64,mr=8,mt=14,mb=28,iw=W-ml-mr,ih=H-mt-mb,n=datos.length;
  const max=Math.max(...datos.map(d=>Math.max(d.a||0,d.b||0)),o.min||0)||1,ticks=ejeY(max),top=ticks[ticks.length-1];
  const y=v=>mt+ih-(v/top)*ih,bw=iw/n,paso=Math.max(1,Math.ceil(n*(o.lw||40)/iw));
  let g=ticks.map(v=>`<line x1="${ml}" x2="${W-mr}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${ml-8}" y="${y(v)+4}" text-anchor="end" class="ax">${esc(o.fy(v))}</text>`).join('');
  datos.forEach((d,i)=>{const x=ml+i*bw,w=Math.max(2,bw*(o.doble?0.36:0.62)),pad=(bw-(o.doble?w*2+2:w))/2;
    if(o.doble){if(d.a)g+=`<rect x="${x+pad}" y="${y(d.a)}" width="${w}" height="${ih+mt-y(d.a)}" class="b1" rx="2"><title>${esc(d.t)}: esperado ${ars(d.a)}</title></rect>`;
      if(d.b)g+=`<rect x="${x+pad+w+2}" y="${y(d.b)}" width="${w}" height="${ih+mt-y(d.b)}" class="b2" rx="2"><title>${esc(d.t)}: cobrado ${ars(d.b)}</title></rect>`}
    else g+=`<rect x="${x+pad}" y="${y(d.b)}" width="${w}" height="${ih+mt-y(d.b)}" class="${d.hi?'b2':'b3'}" rx="2"><title>${esc(d.t)}: ${esc(o.fv(d.b))}</title></rect>`+(d.hi?`<text x="${x+bw/2}" y="${y(d.b)-5}" text-anchor="middle" class="vl">${esc(o.fv(d.b))}</text>`:'');
    if((n-1-i)%paso===0)g+=`<text x="${x+bw/2}" y="${H-8}" text-anchor="middle" class="ax">${esc(d.l)}</text>`;});
  svg.innerHTML=g;
}
let datosIpc=[];
const svgIpc=document.getElementById('ipcChart');
function dibujarIpc(I){datosIpc=[];for(let m=I.last-23;m<=I.last;m++)if(I.v[m]&&I.v[m-1])datosIpc.push({l:`${MES[m%12].slice(0,3)}'${String(Math.floor(m/12)).slice(2)}`.replace(/^(\w)/,x=>x.toUpperCase()),t:mn(m),b:(I.v[m]/I.v[m-1]-1)*100,hi:m===I.last});
  dibujarBarras(svgIpc,datosIpc,{lw:56,ml:44,fy:v=>v.toLocaleString('es-AR',{maximumFractionDigits:1})+' %',fv:v=>v.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})+' %'});}
const roIpc=new ResizeObserver(()=>dibujarBarras(svgIpc,datosIpc,{lw:56,ml:44,fy:v=>v.toLocaleString('es-AR',{maximumFractionDigits:1})+' %',fv:v=>v.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})+' %'}));roIpc.observe(svgIpc);
// ---- Resumen de ingresos ----
let añoRes=null,datosRes=[];
const svgRes=document.getElementById('resChart');
function resumenAño(y,I){
  const porMes=Array.from({length:12},()=>({esp:0,cob:0})),porInq=[];let sobra=0,sinCobrarArch=0; // sobra: lo cobrado por encima de lo que correspondía en cada mes
  for(const t of state.inquilinos){const c=calcT(t,I,NOW),co=state.cobros[t.id]||{};let e=0,k=0;
    // Pendiente: igual que "Por cobrar" del inicio (mes por mes; lo pagado de más en uno no tapa la deuda de otro).
    const p=deuda(t,c).det.reduce((s,[m,f])=>Math.floor(m/12)===y?s+f:s,0);
    if(t.archivado)sinCobrarArch+=p;
    for(const m of mesesFacturables(c)){if(Math.floor(m/12)!==y)continue;const esp=montoMes(c,m).monto,cb=co[ms(m)]?co[ms(m)].monto:0;porMes[m%12].esp+=esp;porMes[m%12].cob+=cb;e+=esp;k+=cb;sobra+=Math.max(0,cb-esp)}
    if(c.resc!=null&&Math.floor(c.resc/12)===y&&c.resc<=hastaMes(c)){const esp=extraResc(c),cb=co.resc?co.resc.monto:0;porMes[c.resc%12].esp+=esp;porMes[c.resc%12].cob+=cb;e+=esp;k+=cb;sobra+=Math.max(0,cb-esp)}
    if(e||k)porInq.push({t,esp:e,cob:k,pen:t.archivado?0:p})}
  return {porMes,porInq,sobra,sinCobrarArch};
}
function añosDisponibles(I){const s=new Set([Math.floor(NOW/12)]);for(const t of state.inquilinos){const c=calcT(t,I,NOW);for(const m of mesesFacturables(c))s.add(Math.floor(m/12))}return [...s].sort((a,b)=>a-b)}
function renderResumen(I){
  const años=añosDisponibles(I);if(añoRes==null||!años.includes(añoRes))añoRes=Math.floor(NOW/12);
  $('#resAño').textContent=String(añoRes);$('#resPrev').disabled=añoRes<=años[0];$('#resNext').disabled=añoRes>=años[años.length-1];
  const {porMes,porInq,sobra,sinCobrarArch}=resumenAño(añoRes,I),esp=porMes.reduce((s,x)=>s+x.esp,0),cob=porMes.reduce((s,x)=>s+x.cob,0),pen=porInq.reduce((s,x)=>s+x.pen,0),sinVencer=añoRes===Math.floor(NOW/12)&&new Date().getDate()<state.prefs.avisos.diaVenc,conDatos=porMes.filter(x=>x.esp).length;
  $('#resFigs').innerHTML=`<div class="fig1"><span>Cobrado en ${añoRes}</span><b>${ars(cob)}</b><span>de ${ars(esp)} esperado${sobra?` · incluye ${ars(sobra)} de más`:''}</span></div>`+
    `<div class="fig1"><span>Pendiente de ${añoRes}</span><b style="color:${pen>0?'var(--red)':'inherit'}">${ars(pen)}</b><span>${esp?Math.floor((cob-sobra)/esp*100)+' % cobrado'+(sinVencer?` · ${MES[NOW%12]} vence el ${state.prefs.avisos.diaVenc}`:''):'—'}${sinCobrarArch?` · aparte, ${ars(sinCobrarArch)} de archivados`:''}</span></div>`+
    `<div class="fig1"><span>Promedio mensual cobrado</span><b>${ars(conDatos?cob/conDatos:0)}</b><span>${conDatos} ${conDatos===1?'mes':'meses'} con alquileres</span></div>`;
  datosRes=porMes.map((x,i)=>({l:MES[i].slice(0,3),t:`${MES[i]} ${añoRes}`,a:x.esp,b:x.cob}));
  dibujarBarras(svgRes,datosRes,{doble:true,fy:v=>'$ '+fmtCorto(v),fv:v=>ars(v)});
  porInq.sort((a,b)=>b.cob-a.cob);
  $('#resTabla').innerHTML=porInq.length?`<thead><tr><th>Inquilino</th><th class="n">Esperado</th><th class="n">Cobrado</th><th class="n">Pendiente</th></tr></thead><tbody>${porInq.map(x=>`<tr><td><button type="button" class="link" data-act="ver" data-id="${esc(x.t.id)}" style="margin-inline-start:-6px">${esc(x.t.nombre)}</button>${x.t.archivado?' <small class="mut">archivado</small>':''}</td><td class="n">${ars(x.esp)}</td><td class="n">${ars(x.cob)}</td><td class="n" style="color:${x.pen>0?'var(--red)':'inherit'}">${ars(x.pen)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td class="n">${ars(esp)}</td><td class="n">${ars(cob)}</td><td class="n">${ars(pen)}</td></tr></tbody>`:'<tbody><tr><td class="mut">No hay alquileres en este año.</td></tr></tbody>';
}
const roRes=new ResizeObserver(()=>dibujarBarras(svgRes,datosRes,{doble:true,fy:v=>'$ '+fmtCorto(v),fv:v=>ars(v)}));roRes.observe(svgRes);
$('#resPrev').addEventListener('click',()=>{añoRes--;renderResumen(index(official,state.ipcManual))});
$('#resNext').addEventListener('click',()=>{añoRes++;renderResumen(index(official,state.ipcManual))});
$('#resCsv').addEventListener('click',async()=>{
  if(!api)return toast('Disponible en la app de escritorio');
  const I=index(official,state.ipcManual),q=x=>'"'+String(x??'').replace(/"/g,'""')+'"',rows=[['Inquilino','Local',...MES.map(m=>m+' esperado').flatMap((x,i)=>[x,MES[i]+' cobrado']),'Total esperado','Total cobrado']];
  for(const t of state.inquilinos){const c=calcT(t,I,NOW),co=state.cobros[t.id]||{},r=[t.nombre,t.local||''];let te=0,tc=0;
    for(let i=0;i<12;i++){const m=añoRes*12+i,ok=mesesFacturables(c).includes(m),e=ok?montoMes(c,m).monto:0,k=ok&&co[ms(m)]?co[ms(m)].monto:0;r.push(e||'',k||'');te+=e;tc+=k}
    if(te||tc)rows.push([...r,te,tc])}
  const f=await api.exportar(`resumen-${añoRes}.csv`,'﻿'+rows.map(r=>r.map(q).join(';')).join('\r\n'),{name:'Excel (CSV)',extensions:['csv']});
  if(f)toast('Resumen guardado en '+f);
});
function showTab(t){
  if(!document.getElementById('panel-'+t))t='alquileres';
  for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===t));
  for(const p of document.querySelectorAll('.panel'))p.hidden=p.id!=='panel-'+t;
  if(t==='resumen')renderResumen(index(official,state.ipcManual));if(t==='ipc')requestAnimationFrame(()=>dibujarIpc(index(official,state.ipcManual)));
  try{localStorage.setItem('alq-tab',t)}catch(e){}
}
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{const t=b.dataset.tab,ya=!document.getElementById('panel-'+t).hidden;if(t==='alquileres'&&detalleId&&ya){volverResumen();return}showTab(t);if(!anchoCompleto())window.scrollTo(0,0)});
let tab0='alquileres';try{tab0=localStorage.getItem('alq-tab')||tab0}catch(e){}
showTab(tab0);
// Tema (oscuro por defecto)
function applyTema(t){
  document.documentElement.dataset.theme=t==='claro'?'light':t==='sistema'?'system':'dark';
  for(const b of document.querySelectorAll('[data-tema]'))b.setAttribute('aria-checked',String(b.dataset.tema===t));
  try{localStorage.setItem('alq-tema',t)}catch(e){}
  if(window.api&&window.api.setTema)window.api.setTema(t);
}
try{applyTema(localStorage.getItem('alq-tema')||'oscuro')}catch(e){applyTema('oscuro')}
for(const b of document.querySelectorAll('[data-tema]'))b.addEventListener('click',()=>{state.prefs={...state.prefs,tema:b.dataset.tema};applyTema(b.dataset.tema);save()});
// IPC: tocar una fila abre el informe oficial de ese mes
$('#ipcTable').addEventListener('click',e=>{
  if(e.target.closest('a'))return;
  const tr=e.target.closest('tr[data-url]');const u=tr&&tr.dataset.url;
  if(u&&/^https:\/\//.test(u)){if(window.api)window.api.abrirLink(u);else window.open(u,'_blank','noopener')}
});
$('#btnMasIpc').addEventListener('click',()=>{ipcRows+=24;render()});
$('#btnProx').addEventListener('click',()=>{verTodosProx=!verTodosProx;render()});
// ---- Avisos (notificaciones de Windows) ----
function notificar(lista){
  if(!api||!api.aviso||!lista.length)return;
  if(lista.length>3){api.aviso(`Tenés ${lista.length} avisos`,lista.slice(0,4).map(x=>'• '+x.corto).join('\n')+(lista.length>4?'\n…':''),null)}
  else for(const x of lista)api.aviso(x.titulo,x.cuerpo,x.tid);
}
function avisoIpc(m){
  const A=state.prefs.avisos,key='ipc:'+ms(m);if(!A.ipc||state.avisados[key])return;
  const I=index(official,state.ipcManual);let conf=0;
  for(const t of state.inquilinos){if(t.archivado)continue;const c=calcT(t,I,NOW);if(c.next&&c.next.exacto&&c.next.b===m)conf++;else if(!c.pend&&c.steps.some(s=>s.b===m))conf++}
  state.avisados={...state.avisados,[key]:hoy()};save();
  notificar([{titulo:`Salió el IPC de ${mn(m)}: ${pc(I.v[m]/I.v[m-1]-1)}`,cuerpo:conf?`Se ${conf===1?'confirmó 1 aumento':'confirmaron '+conf+' aumentos'} con este dato. Abrí la app para ver los montos.`:'No cambia ningún aumento próximo.',corto:`IPC de ${mn(m)} publicado`,tid:null}]);
}
function chequearAvisos(){
  const A=state.prefs.avisos,I=index(official,state.ipcManual),hoyD=new Date().getDate(),nuevos=[],marcar={};
  const dias=m=>{const d=new Date(),t0=new Date(d.getFullYear(),d.getMonth(),d.getDate());return Math.round((new Date(Math.floor(m/12),m%12,1)-t0)/864e5)};
  for(const t of state.inquilinos){
    if(t.archivado)continue;
    const c=calcT(t,I,NOW),nom=t.corto||t.nombre;
    if(A.aumentos&&c.next){const n=dias(c.next.mes),key=`aum:${t.id}:${ms(c.next.mes)}`;
      if(n>=0&&n<=A.diasAntes&&!state.avisados[key]){marcar[key]=1;
        const ex=c.next.exacto,pr=c.next.proy;
        nuevos.push({tid:t.id,titulo:`Aumento de ${nom}: 1 de ${MES[c.next.mes%12]}`,cuerpo:ex?`Pasa de ${ars(c.vig.monto)} a ${ars(ex.monto)} (+${pc(ex.r)}).`:`Estimado: ≈ ${ars(pr.montoEst)} (+${pc(pr.est)}). El monto final sale cuando el INDEC publique el IPC de ${MES[c.next.b%12]}.`,corto:`${nom}: aumento el 1 de ${MES[c.next.mes%12]}`})}}
    if(A.cobros&&hoyD>=A.diaVenc&&mesesFacturables(c).includes(NOW)&&!(state.cobros[t.id]||{})[ms(NOW)]){const key=`cob:${t.id}:${ms(NOW)}`;
      if(!state.avisados[key]){marcar[key]=1;nuevos.push({tid:t.id,titulo:`Cobro sin registrar: ${nom}`,cuerpo:`Todavía no registraste el cobro de ${mn(NOW)} (${ars(montoMes(c,NOW).monto)}).`,corto:`${nom}: cobro de ${MES[NOW%12]} sin registrar`})}}
    // Salió el IPC de un aumento y el mes ya se había cobrado con el alquiler anterior: avisar la diferencia una sola vez.
    if(A.cobros)for(const m of mesesFacturables(c))if(m>=NOW-2){const d=difIpc(t,c,m),key=`dif:${t.id}:${ms(m)}`;
      if(d>0&&!state.avisados[key]){marcar[key]=1;nuevos.push({tid:t.id,titulo:`Diferencia a cobrar: ${nom}`,cuerpo:`Con el IPC publicado, ${mn(m)} pasó a ${ars(montoMes(c,m).monto)}. Ya cobraste ${ars(state.cobros[t.id][ms(m)].monto)}: faltan ${ars(d)}.`,corto:`${nom}: faltan ${ars(d)} de ${MES[m%12]} por el aumento`})}}
    if(A.facturas)for(const m of mesesFacturables(c))if(m<NOW&&m>=NOW-2&&!(state.facturas[t.id]||{})[ms(m)]){const key=`fac:${t.id}:${ms(m)}`;
      if(!state.avisados[key]){marcar[key]=1;nuevos.push({tid:t.id,titulo:`Falta la factura de ${mn(m)}`,cuerpo:`${nom} no tiene cargada la factura de ${mn(m)}.`,corto:`${nom}: falta factura de ${MES[m%12]}`})}}
  }
  if(!nuevos.length)return;
  const f=hoy();for(const k in marcar)marcar[k]=f;
  state.avisados={...state.avisados,...marcar};save();notificar(nuevos);
}
// Ajustes de avisos y segundo plano
function pintarAvisos(){const A=state.prefs.avisos;$('#avAum').checked=A.aumentos;$('#avDias').value=String(A.diasAntes);$('#avIpc').checked=A.ipc;$('#avCob').checked=A.cobros;$('#avVenc').value=String(A.diaVenc);$('#avFac').checked=A.facturas}
for(const id of ['avAum','avDias','avIpc','avCob','avVenc','avFac'])$('#'+id).addEventListener('change',()=>{
  state.prefs={...state.prefs,avisos:normAv({aumentos:$('#avAum').checked,diasAntes:+$('#avDias').value,ipc:$('#avIpc').checked,cobros:$('#avCob').checked,diaVenc:$('#avVenc').value,facturas:$('#avFac').checked})};
  pintarAvisos();save();render();
});
function pintarCfg(c){$('#cfgBg').checked=!!c.segundoPlano;$('#cfgIni').checked=!!c.inicioWindows;$('#cfgMin').checked=c.iniciarMinimizada!==false;$('#cfgMin').disabled=!c.inicioWindows;$('#cfgMin').closest('label').style.opacity=c.inicioWindows?'':'.5'}
for(const id of ['cfgBg','cfgIni','cfgMin'])$('#'+id).addEventListener('change',async()=>{if(!api||!api.setConfig)return;const c=await api.setConfig({segundoPlano:$('#cfgBg').checked,inicioWindows:$('#cfgIni').checked,iniciarMinimizada:$('#cfgMin').checked});pintarCfg(c);toast('Ajuste guardado')});
$('#btnProbarAviso').addEventListener('click',async()=>{if(!api||!api.aviso)return toast('Disponible en la app de escritorio');const ok=await api.aviso('Aviso de prueba','Así vas a ver los avisos de aumentos, IPC, cobros y facturas.',null);if(!ok)toast('Windows no permite mostrar notificaciones: revisá Configuración › Sistema › Notificaciones')});
$('#btnEscritorio').addEventListener('click',async()=>{if(!api||!api.accesoEscritorio)return;const r=await api.accesoEscritorio();toast(r&&r.ok?'Acceso directo creado en el Escritorio':'No se pudo crear el acceso directo'+(r&&r.error?': '+r.error:''))});
if(api&&api.onAbrirInquilino)api.onAbrirInquilino(tid=>{if(state.inquilinos.some(t=>t.id===tid))abrirDetalle(tid)});
if(api&&api.onBuscarIpc)api.onBuscarIpc(()=>buscarIpc(true));

/* ---- Versión y actualizaciones ---- */
let upd=null,updManual=false;
function fechaHora(ms){const d=new Date(ms);return d.toLocaleDateString('es-AR',{day:'numeric',month:'long'})+' a las '+d.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})}
function pintarUpd(){
  const u=upd||{};const pill=$('#updPill');
  if(u.actual){$('#verTop').textContent='v'+u.actual;$('#verAj').textContent=u.actual}
  const v=esc(u.version||'');
  pill.className='hchip upd';pill.hidden=false;
  if(u.estado==='lista'){pill.dataset.upd='preguntar';pill.title='Versión nueva descargada. Tocá para ver qué cambió y actualizar.';pill.innerHTML=`<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>${v} lista · Actualizar`}
  else if(u.estado==='disponible'){pill.dataset.upd='pagina';pill.title='Esta copia es la portable: la versión nueva se baja desde la página de versiones.';pill.textContent=`${u.version} disponible · Descargar`}
  else if(u.estado==='descargando'){pill.dataset.upd='';pill.classList.add('neu');pill.title='';pill.textContent=`Bajando ${u.version}… ${u.progreso||0} %`}
  else{pill.hidden=true;pill.dataset.upd=''}
  const L=$('#updLinea');const base='Tus datos no se tocan al actualizar.';
  L.style.color='';
  if(u.estado==='buscando')L.textContent='Buscando versiones nuevas…';
  else if(u.estado==='descargando')L.textContent=`Descargando la versión ${u.version} (${u.progreso||0} %)…`;
  else if(u.estado==='lista')L.textContent=`La versión ${u.version} ya está descargada: tocá la etiqueta azul junto a la versión, arriba. `+base;
  else if(u.estado==='disponible')L.textContent=`Hay una versión nueva (${u.version}). `+base;
  else if(u.estado==='aldia')L.textContent=`Tenés la última versión${u.ultima?` (revisado el ${fechaHora(u.ultima)})`:''}. La app vuelve a revisar sola cada 6 horas.`;
  else if(u.estado==='error'){L.textContent=updManual?'No se pudo revisar si hay versiones nuevas. Revisá la conexión a internet y probá más tarde.':'La app revisa sola si hay una versión nueva al abrirse y cada 6 horas. '+base;if(updManual)L.style.color='var(--amb)'}
  else L.textContent=u.disponibleSistema===false?'Las actualizaciones automáticas funcionan en la versión instalada.':'La app revisa sola si hay una versión nueva al abrirse y cada 6 horas. '+base;
  $('#btnUpdBuscar').disabled=u.estado==='buscando'||u.estado==='descargando';
  const na=$('#updNotasAj');if(u.notas&&(u.estado==='lista'||u.estado==='disponible'||u.estado==='descargando')){na.hidden=false;na.innerHTML=`<b>Qué cambió en la ${v}:</b><p class="updnotas mut">${esc(u.notas)}</p>`}else{na.hidden=true;na.innerHTML=''}
}
async function cargarUpd(){if(!api||!api.updEstado)return;try{upd=await api.updEstado()}catch{upd=null}pintarUpd()}
if(api&&api.onUpdEstado)api.onUpdEstado(u=>{upd={...(upd||{}),...u};pintarUpd()});
function preguntarActualizar(){const u=upd||{};if(u.estado!=='lista')return;$('#cText').style.whiteSpace='pre-line';
  ask(`Actualizar a la versión ${u.version}`,(u.notas?'Qué cambió:\n'+u.notas+'\n\n':'')+'La app se cierra un momento y vuelve a abrirse sola. Tus datos no se tocan.','Actualizar ahora',async()=>{const p=$('#updPill');p.textContent='Actualizando…';const ok=await api.updInstalar();if(!ok)pintarUpd()})}
if(api&&api.onUpdMostrar)api.onUpdMostrar(()=>{if(upd&&upd.estado==='lista')preguntarActualizar();else{showTab('ajustes');showSub('general')}});
document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-upd]');if(!b)return;const a=b.dataset.upd;
  if(a==='preguntar'){preguntarActualizar();return}
  if(a==='instalar'){b.disabled=true;b.textContent='Actualizando…';const ok=await api.updInstalar();if(!ok){b.disabled=false;b.textContent='Actualizar ahora'}}
  else if(a==='pagina')api.abrirLink(upd&&upd.pagina);
  else if(a==='notas'){showTab('ajustes');showSub('general');$('#updNotasAj').scrollIntoView({block:'center'})}
});
$('#btnUpdBuscar').addEventListener('click',async()=>{updManual=true;if(!api||!api.updBuscar)return;upd={...(upd||{}),estado:'buscando'};pintarUpd();const r=await api.updBuscar();if(!r.ok){upd={...upd,estado:'error'};pintarUpd()}});
$('#btnUpdPagina').addEventListener('click',()=>api&&api.abrirLink(upd&&upd.pagina||'https://github.com/MauroRobFuentes/Alquileres-IPC/releases'));
cargarUpd();
// Revisión periódica: cada 3 horas busca IPC y revisa avisos; si cambia el mes, recalcula.
setInterval(()=>{const d=new Date(),n=d.getFullYear()*12+d.getMonth();if(n!==NOW)NOW=n;buscarIpc(false)},3*3600*1000);
(async()=>{
  try{const s=await store.leer();if(s){state=norm(s);applyTema(state.prefs.tema)}}catch(e){}
  pintarAvisos();pintarTxtFac();pintarMail();pintarCopias();
  try{if(api&&api.getConfig){const c=await api.getConfig();pintarCfg(c)}}catch(e){}
  try{const x=await store.leerIpc();if(x)applySerie(x)}catch(e){}
  render();
  buscarIpc(false);
})();
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="https://"]');if(a&&window.api){e.preventDefault();window.api.abrirLink(a.href)}});
}
