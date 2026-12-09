/* Pruebas de la app (index.html) con cuentas, usando un Supabase "de mentira" en memoria.
   No usan internet ni la base de datos real. Ejecutar:  cd tests && npm install && npm test   */
const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('fs');
const path=require('path');
const FDB=require('fake-indexeddb');

const HTML=fs.readFileSync(process.env.APP_HTML||path.join(__dirname,'..','index.html'),'utf8')
  .replace(/<script src="https:\/\/cdn[^>]*><\/script>\n?/,'');   /* la librería real de Supabase se sustituye por la de mentira */
const URL_APP='https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/';

/* ---------- Supabase de mentira: datos en memoria, con RLS simulada por usuario ---------- */
const SERVER={docs:[],files:{},users:{},tick:0,log:[],caido:false,confirmar:true,siguienteFallo:null};
function usuario(email,id,pw){SERVER.users[email]={id,email,pw:pw||'12345678',confirmado:true};}
usuario('a@x.com','11111111-1111-4111-8111-111111111111');
usuario('b@x.com','22222222-2222-4222-8222-222222222222');
const UA=SERVER.users['a@x.com'].id, UB=SERVER.users['b@x.com'].id;
const ahora=()=>new Date(Date.now()+(++SERVER.tick)).toISOString();
const red=()=>new Promise(r=>setTimeout(r,2));
const ERR_RED={message:'TypeError: Failed to fetch',name:'AuthRetryableFetchError'};

function fakeClient(dev){
  let current=dev.session||null;const subs=[];
  const uid=()=>current&&current.user.id;
  const emit=(ev,s)=>subs.forEach(cb=>cb(ev,s));
  function builder(){
    const b={_m:'select',_f:[],_ord:[],_r:null,_lim:null,_count:false,_rows:null,_gte:null};
    b.select=(c,o)=>{b._count=!!(o&&o.count);return b;};
    b.order=(c,o)=>{b._ord.push([c,o&&o.ascending===false?-1:1]);return b;};
    b.range=(a,z)=>{b._r=[a,z];return b;};
    b.limit=n=>{b._lim=n;return b;};
    b.eq=(k,v)=>{b._f.push([k,v]);return b;};
    b.gte=(k,v)=>{b._gte=[k,v];return b;};
    b.upsert=rows=>{b._m='upsert';b._rows=Array.isArray(rows)?rows:[rows];return b;};
    b.delete=()=>{b._m='delete';return b;};
    b.then=(res,rej)=>red().then(()=>{
      if(SERVER.caido)return {data:null,error:ERR_RED};
      if(!uid())return {data:null,error:{message:'JWT expired',code:'PGRST301'}};
      if(b._m!=='select'&&SERVER.siguienteFallo){const e=SERVER.siguienteFallo;SERVER.siguienteFallo=null;return {error:e};}
      if(b._m==='upsert'){
        for(const row of b._rows){
          if(row.user_id!==uid())return {error:{message:'new row violates row-level security policy',code:'42501'}};
          if(!['articulos','ventas','cierres','materias','productos','encargos','historico','config'].includes(row.col))return {error:{message:'check',code:'23514'}};
        }
        for(const row of b._rows){
          const i=SERVER.docs.findIndex(d=>d.user_id===row.user_id&&d.col===row.col&&d.id===row.id);
          const n={user_id:row.user_id,col:row.col,id:row.id,data:JSON.parse(JSON.stringify(row.data)),updated_at:ahora()};
          if(i>=0)SERVER.docs[i]=n;else SERVER.docs.push(n);
        }
        SERVER.log.push(['upsert',b._rows.length]);
        return {error:null};
      }
      if(b._m==='delete'){
        SERVER.docs=SERVER.docs.filter(d=>!(d.user_id===uid()&&b._f.every(([k,v])=>d[k]===v)));
        return {error:null};
      }
      let rows=SERVER.docs.filter(d=>d.user_id===uid());
      if(b._gte)rows=rows.filter(d=>d[b._gte[0]]>=b._gte[1]);
      rows.sort((x,y)=>{for(const [c,dir] of b._ord){if(x[c]<y[c])return -dir;if(x[c]>y[c])return dir;}return 0;});
      const total=rows.length;
      if(b._r)rows=rows.slice(b._r[0],b._r[1]+1);
      if(b._lim)rows=rows.slice(0,b._lim);
      SERVER.log.push(['select',b._gte?'cambios':(b._count?'firma':'todo'),rows.length]);
      return {data:rows.map(r=>JSON.parse(JSON.stringify(r))),error:null,count:b._count?total:null};
    }).then(res,rej);
    return b;
  }
  /* al abrir la página: enlace de recuperación en la dirección (#access_token=...&type=recovery) */
  const hash=dev.hash||'';
  let recovery=false;
  if(/type=recovery/.test(hash)&&/access_token=ok/.test(hash)){const u=SERVER.users[dev.recoveryEmail];current={user:{id:u.id,email:u.email}};recovery=true;}
  setTimeout(()=>{if(recovery)emit('PASSWORD_RECOVERY',current);},1);
  return {
    from:t=>{if(t!=='docs')throw new Error('tabla '+t);return builder();},
    rpc:(n,a)=>red().then(()=>{
      if(SERVER.caido)return {error:ERR_RED};
      if(!uid())return {error:{message:'JWT expired'}};
      if(SERVER.siguienteFallo){const e=SERVER.siguienteFallo;SERVER.siguienteFallo=null;return {error:e};}
      const d=SERVER.docs.find(x=>x.user_id===uid()&&x.col===a.p_col&&x.id===a.p_id);
      if(d){d.data=Object.assign({},d.data,JSON.parse(JSON.stringify(a.p_campos)));d.updated_at=ahora();}   /* como docs_merge: solo si existe */
      return {error:null};
    }),
    storage:{from:()=>({upload:(ruta,blob,o)=>red().then(()=>{
      if(SERVER.caido||SERVER.storageCaido)return {error:ERR_RED};
      if(SERVER.alSubir)SERVER.alSubir(ruta);   /* para simular lo que hace otro dispositivo mientras se sube una foto */
      if(!ruta.startsWith(uid()+'/'))return {error:{message:'new row violates row-level security policy',statusCode:'403'}};
      if(SERVER.files[ruta])return {error:{message:'The resource already exists',statusCode:'409'}};
      SERVER.files[ruta]={size:blob.size,tipo:o&&o.contentType};return {data:{path:ruta},error:null};
    })})},
    auth:{
      onAuthStateChange:cb=>{subs.push(cb);setTimeout(()=>cb('INITIAL_SESSION',current),3);return {data:{subscription:{unsubscribe(){}}}};},
      getSession:()=>red().then(()=>({data:{session:current},error:null})),
      signInWithPassword:({email,password})=>red().then(()=>{
        if(SERVER.caido)return {data:{},error:ERR_RED};
        const u=SERVER.users[email];
        if(!u||u.pw!==password)return {data:{},error:{message:'Invalid login credentials',code:'invalid_credentials'}};
        if(!u.confirmado)return {data:{},error:{message:'Email not confirmed',code:'email_not_confirmed'}};
        current={user:{id:u.id,email:u.email}};dev.session=current;emit('SIGNED_IN',current);
        return {data:{session:current,user:current.user},error:null};
      }),
      signUp:({email,password,options})=>red().then(()=>{
        SERVER.log.push(['signUp',email,options&&options.emailRedirectTo]);
        if(SERVER.users[email]){   /* Supabase no da error: devuelve un usuario sin identidades */
          return SERVER.confirmar?{data:{user:{id:'ofuscado',identities:[]},session:null},error:null}
                                 :{data:{},error:{message:'User already registered',code:'user_already_exists'}};
        }
        const id='33333333-3333-4333-8333-'+String(Object.keys(SERVER.users).length).padStart(12,'0');
        SERVER.users[email]={id,email,pw:password,confirmado:!SERVER.confirmar};
        if(SERVER.confirmar)return {data:{user:{id,identities:[{}]},session:null},error:null};
        current={user:{id,email}};dev.session=current;emit('SIGNED_IN',current);
        return {data:{user:current.user,session:current},error:null};
      }),
      signOut:o=>{SERVER.log.push(['signOut',o&&o.scope]);current=null;dev.session=null;emit('SIGNED_OUT',null);return Promise.resolve({error:null});},
      updateUser:({password})=>red().then(()=>{
        if(!current)return {data:{},error:{message:'Auth session missing!'}};
        const u=Object.values(SERVER.users).find(x=>x.id===current.user.id);u.pw=password;emit('USER_UPDATED',current);
        return {data:{user:current.user},error:null};
      }),
      resetPasswordForEmail:(e,o)=>{SERVER.log.push(['reset',e,o&&o.redirectTo]);return Promise.resolve({data:{},error:null});}
    }
  };
}

/* un "dispositivo" = una pestaña con su propia sesión guardada y su propio almacén del navegador */
function abrir(dev){
  dev.idb=dev.idb||new FDB.IDBFactory();
  const errs=[];
  const vc=new VirtualConsole();
  vc.on('jsdomError',e=>{if(/navigation/.test(e.message))dev.recargas=(dev.recargas||0)+1;else errs.push('JSDOM '+e.message);});   /* location.reload() */
  vc.on('error',m=>errs.push('console.error '+m));
  const dom=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP+(dev.hash||''),pretendToBeVisual:true,virtualConsole:vc,
    beforeParse(w){
      w.supabase={createClient:()=>fakeClient(dev)};
      w.indexedDB=dev.idb;
      w.addEventListener('error',e=>errs.push('ERR '+e.message));
      w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
      w.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/jpeg;base64,'+Buffer.from('miniaturafalsa').toString('base64');
      w.Image=function(){const o={naturalWidth:800,naturalHeight:600,width:800,height:600};let u='';Object.defineProperty(o,'src',{get:()=>u,set:v=>{u=v;setTimeout(()=>{if(o.onload)o.onload();},1);}});return o;};   /* una foto "se abre" al momento */
      w.scrollTo=()=>{};
      w.URL.createObjectURL=()=>'blob:x';
      w.HTMLAnchorElement.prototype.click=function(){dev.descargas=(dev.descargas||0)+1;};
    }});
  dom.errs=errs;dom.dev=dev;return dom;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const txt=d=>d.window.document.getElementById('app').textContent.replace(/\s+/g,' ');
function set(d,id,v){const el=d.window.document.getElementById(id);if(!el)throw new Error('no hay #'+id+' en: '+txt(d).slice(0,200));el.value=v;el.dispatchEvent(new d.window.Event('input',{bubbles:true}));}
function click(d,sel){const el=d.window.document.querySelector(sel);if(!el)throw new Error('no hay '+sel+' en: '+txt(d).slice(0,300));el.click();}
function hay(d,sel){return !!d.window.document.querySelector(sel);}
function enter(d,id){const el=d.window.document.getElementById(id);el.dispatchEvent(new d.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}
function cargarArchivo(d,obj){
  const inp=d.window.document.getElementById('restaurar');
  Object.defineProperty(inp,'files',{value:[new d.window.File([JSON.stringify(obj)],'c.json')],configurable:true});
  inp.dispatchEvent(new d.window.Event('change',{bubbles:true}));
}
const docsDe=(u,col)=>SERVER.docs.filter(x=>x.user_id===u&&(!col||x.col===col));
const doc=(u,col,id)=>{const x=SERVER.docs.find(y=>y.user_id===u&&y.col===col&&y.id===id);return x&&x.data;};
async function entrar(d,email,pw){set(d,'f-email',email);set(d,'f-clave',pw||'12345678');click(d,'[data-a="auth-entrar"]');await sleep(120);}
async function irA(d,p){click(d,'[data-a="nav"][data-p="'+p+'"], [data-a="ir"][data-p="'+p+'"]');await sleep(10);}
async function aInicio(d){if(hay(d,'[data-a="nav"][data-p="inicio"]'))click(d,'[data-a="nav"][data-p="inicio"]');else{for(let i=0;i<4&&!/Vendido hoy/.test(txt(d));i++){if(hay(d,'[data-a="atras"]'))click(d,'[data-a="atras"]');await sleep(5);}}await sleep(5);}
let fallos=0,total=0;
function ok(c,m){total++;console.log((c?'  OK     ':'  FALLA  ')+m);if(!c)fallos++;}
function seccion(t){console.log('\n— '+t);}

const FOTO='data:image/jpeg;base64,'+Buffer.from('fotofalsa'.repeat(20)).toString('base64');
const PREF='https://zttoihlzhkaljbahhpjp.supabase.co/storage/v1/object/public/fotos/';
const COPIA3={version:3,fecha:Date.now(),cats:['Beanies','Bandanas','Chaquetas'],colExtra:[['Mostaza','#cc9900']],estExtra:['Cuadros'],
  articulos:[{id:'a1',cat:'Beanies',nombre:'Beanie pana',precio:16,stock:5,creado:3,img:FOTO,color:'verde'},
             {id:'a2',cat:'Bandanas',nombre:'Bandana',precio:8,stock:3,creado:2,mini:FOTO},
             {id:'a3',cat:'Chaquetas',nombre:'Chaqueta <b>roja</b>',precio:70,stock:1,creado:1,foto:'blobdeclaude123',mini:FOTO}],
  ventas:[{id:'v1',ts:5,dia:'2026-12-01',tipo:'venta',total:8,efectivo:8,tarjeta:0,descuento:0,subtotal:8,lineas:[{articulo:'a2',cat:'Bandanas',precio:8}]}],
  cierres:[{id:'2026-12-01',dia:'2026-12-01',fondo:50,contado:58,esperado:58,descuadre:0,total:8,efectivo:8,tarjeta:0,n:1,ts:6}],
  materias:[{id:'m1',nombre:'Pana',unidad:'m2',stock:3,coste:5}],
  productos:[{id:'p1',tipo:'Beanies',nombre:'Gorro pana',materiales:[{mpId:'m1',cantidad:1}],horas:1,precioVenta:20,foto:PREF+UA+'/prod.jpg'}],
  encargos:[],historico:[],msgEnc:'Hola {cliente}, tu encargo está listo',calc:{hh:12,unidades:['ud','m','m2'],categorias:[]}};
/* copia antigua v2 (sin versión de Laboratorio ni encargos) */
const COPIA2={version:2,fecha:Date.now(),cats:['Beanies'],articulos:[{id:'old1',cat:'Beanies',nombre:'Beanie viejo',precio:15,stock:2,creado:0,img:FOTO}],
  ventas:[{id:'oldv',ts:1,dia:'2025-01-01',articulo:'old1',cat:'Beanies',precio:15,pago:'efectivo'}],cierres:[]};

(async()=>{
  /* ================= entrar ================= */
  seccion('Entrar, crear cuenta, errores');
  const A1={};let d=abrir(A1);await sleep(60);
  ok(/Entra en tu cuenta/.test(txt(d)),'sin sesión la app pide entrar');
  ok(!/Piezas en tienda/.test(txt(d)),'sin cuenta no se ve ningún dato');
  const em=d.window.document.getElementById('f-email');
  ok(em.getAttribute('autocapitalize')==='none'&&em.getAttribute('autocomplete')==='email'&&em.type==='email','correo: sin mayúscula automática y con autocompletar (teclado del iPad)');
  set(d,'f-email','a@x.com');set(d,'f-clave','mala');enter(d,'f-clave');await sleep(40);
  ok(/no son correctos/.test(txt(d)),'contraseña mala (con Enter): mensaje claro');
  SERVER.caido=true;set(d,'f-clave','12345678');click(d,'[data-a="auth-entrar"]');await sleep(40);
  ok(/No hay conexión/.test(txt(d)),'sin conexión al entrar: lo dice claramente');
  SERVER.caido=false;
  /* doble clic: solo un intento */
  const antes=SERVER.log.length;
  click(d,'[data-a="auth-entrar"]');enter(d,'f-clave');await sleep(150);
  ok(/Vendido hoy/.test(txt(d)),'entra con la cuenta A');
  ok(/Tus datos se guardan en tu cuenta/.test(txt(d)),'el inicio explica dónde se guardan los datos');
  ok(SERVER.log.slice(antes).filter(x=>x[0]==='select'&&x[1]==='todo').length===1,'doble clic / Enter repetido: los datos se cargan una sola vez');

  seccion('Crear cuenta');
  const N={};let dn=abrir(N);await sleep(50);
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','a@x.com');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(40);
  ok(/Ya hay una cuenta con ese correo/.test(txt(dn)),'correo ya registrado (con confirmación activa, Supabase no da error): se avisa igualmente');
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','Nueva@X.com ');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgX');click(dn,'[data-a="auth-crear"]');await sleep(10);
  ok(/no coinciden/.test(txt(dn)),'contraseñas distintas: no se envía');
  set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(40);
  ok(/Cuenta creada. Te hemos enviado un correo/.test(txt(dn)),'con confirmación por correo: pide confirmar');
  ok(SERVER.users['nueva@x.com']&&SERVER.log.some(x=>x[0]==='signUp'&&x[2]===URL_APP),'correo en minúsculas y enlace de vuelta a la app');
  SERVER.confirmar=false;
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','directa@x.com');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(150);
  ok(/Vendido hoy/.test(txt(dn)),'sin confirmación por correo: entra directamente');
  ok(/[^0-9]0Piezas en tienda/.test(txt(dn)),'una cuenta nueva empieza vacía');
  SERVER.confirmar=true;

  seccion('Contraseña olvidada y enlace de recuperación');
  const R={};let dr=abrir(R);await sleep(50);
  click(dr,'[data-a="auth-modo"][data-m="olvide"]');await sleep(5);
  set(dr,'f-email','b@x.com');click(dr,'[data-a="auth-olvide"]');await sleep(20);
  ok(/Si ese correo tiene cuenta/.test(txt(dr))&&SERVER.log.some(x=>x[0]==='reset'&&x[2]===URL_APP),'pide el enlace sin desvelar si el correo existe');
  const R2={hash:'#access_token=ok&refresh_token=r&type=recovery',recoveryEmail:'b@x.com'};const dr2=abrir(R2);await sleep(60);
  ok(/Elige una contraseña nueva/.test(txt(dr2)),'al abrir el enlace del correo pide la contraseña nueva (no entra directamente)');
  set(dr2,'f-clave','nuevaclave1');set(dr2,'f-clave2','nuevaclave1');click(dr2,'[data-a="auth-nueva"]');await sleep(150);
  ok(SERVER.users['b@x.com'].pw==='nuevaclave1','la contraseña nueva se guarda');
  ok(/Vendido hoy/.test(txt(dr2))&&/Contraseña cambiada/.test(txt(dr2)),'después entra en la cuenta');
  SERVER.users['b@x.com'].pw='12345678';
  const R3={hash:'#access_token=caducado&type=recovery',recoveryEmail:'b@x.com'};const dr3=abrir(R3);await sleep(60);
  ok(/ya no es válido/.test(txt(dr3))&&/Entra en tu cuenta/.test(txt(dr3)),'enlace de recuperación sin sesión válida: lo explica');
  const R4={hash:'#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'};const dr4=abrir(R4);await sleep(60);
  ok(/ha caducado o ya se ha usado/.test(txt(dr4)),'enlace del correo caducado: mensaje claro');

  /* ================= copias ================= */
  seccion('Cargar copias de seguridad v3 y v2');
  click(d,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  ok(/Tu cuenta/.test(txt(d))&&/a@x.com/.test(txt(d)),'Ajustes muestra la cuenta y Cerrar sesión');
  cargarArchivo(d,COPIA3);await sleep(60);
  ok(/¿Cargar esta copia\?/.test(txt(d)),'lee la copia v3');
  click(d,'[data-a="rest-si"]');await sleep(400);
  ok(/Copia de seguridad cargada: 3 artículos, 1 ventas y 1 cierres, 1 materias primas y 1 productos/.test(txt(d)),'importa: '+(txt(d).match(/Copia de seguridad cargada[^.]*/)||['(nada)'])[0]);
  ok(docsDe(UA,'articulos').length===3,'3 artículos en la cuenta A');
  const a1=doc(UA,'articulos','a1');
  ok(a1.foto&&a1.foto.startsWith(UA+'/copia-a1-')&&!a1.img,'la foto base64 se sube a Storage (carpeta de A, nombre fijo) y sale del documento');
  ok(Object.keys(SERVER.files).length===4,'se suben 4 archivos: a1 (foto grande + miniatura) y la miniatura de a2 y de a3 ('+Object.keys(SERVER.files).length+')');
  ok(a1.fm&&a1.fm.startsWith(UA+'/copia-a1-')&&a1.fm!==a1.foto,'a1 tiene también su miniatura (fm) en Storage');
  const a3=doc(UA,'articulos','a3');
  ok(a3.fotoAntigua==='blobdeclaude123'&&a3.foto&&a3.foto===a3.fm&&!a3.mini,'foto de la cuenta de Claude (no existe aquí): se aparta y su miniatura pasa a ser la foto, ya en Storage');
  ok(doc(UA,'config','categorias').lista.indexOf('Chaquetas')>=0,'tipos guardados');
  ok(doc(UA,'config','colores').lista[0][0]==='Mostaza'&&doc(UA,'config','estampados').lista[0]==='Cuadros','colores y estampados guardados');
  ok(/listo/.test(doc(UA,'config','encargos').mensaje),'mensaje de encargos (config/encargos) guardado');
  ok(doc(UA,'config','calc').hh===12,'configuración de la calculadora guardada');
  /* repetir la misma copia: no duplica nada */
  const nf=Object.keys(SERVER.files).length,nd=docsDe(UA).length;
  cargarArchivo(d,COPIA3);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(400);
  ok(Object.keys(SERVER.files).length===nf&&docsDe(UA).length===nd,'cargar dos veces la misma copia no duplica fotos ni documentos');
  ok(doc(UA,'articulos','a1').foto===a1.foto,'y la foto sigue apuntando al mismo archivo');
  cargarArchivo(d,COPIA2);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(300);
  ok(/Copia de seguridad cargada: 1 artículos, 1 ventas/.test(txt(d)),'importa una copia v2');
  ok(doc(UA,'ventas','oldv')&&doc(UA,'articulos','old1').foto,'venta antigua (formato v2) y su artículo con foto guardados');

  seccion('Todas las fotos van a la nube (artículos, histórico, productos, encargos)');
  const FOTO2='data:image/jpeg;base64,'+Buffer.from('otrafoto'.repeat(25)).toString('base64');
  const COPIA4={version:3,fecha:Date.now(),articulos:[{id:'f1',cat:'Beanies',nombre:'Con foto',precio:10,stock:1,creado:9,img:FOTO2}],
    historico:[{id:'h1',cat:'Beanies',nombre:'Borrado',precio:9,creado:1,borrado:2,img:FOTO2}],
    productos:[{id:'p9',tipo:'Beanies',nombre:'Prod foto',materiales:[],horas:1,precioVenta:9,foto:FOTO2}],
    encargos:[{id:'e9',cliente:'Marta',estado:'pendiente',creado:9,cambiado:9,lineas:[{tipo:'medida',nombre:'A medida',cat:'Beanies',precio:30,fotos:[FOTO,FOTO2]}]}],ventas:[],cierres:[]};
  const ficheros0=Object.keys(SERVER.files).length;
  cargarArchivo(d,COPIA4);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(600);
  ok(/Copia de seguridad cargada: 1 artículos/.test(txt(d)),'importa una copia con fotos en artículos, histórico, productos y encargos');
  const conBase64=docsDe(UA).filter(x=>JSON.stringify(x.data).indexOf('data:image')>=0);
  ok(conBase64.length===0,'ningún documento de la cuenta lleva fotos dentro ('+conBase64.map(x=>x.col+'/'+x.id).join(', ')+')');
  const f1=doc(UA,'articulos','f1');
  ok(f1.foto&&f1.fm&&f1.foto!==f1.fm&&!f1.img&&!f1.mini,'artículo: foto grande y miniatura en Storage');
  ok(doc(UA,'historico','h1').foto&&doc(UA,'historico','h1').fm&&!doc(UA,'historico','h1').img,'histórico: foto y miniatura en Storage');
  ok(doc(UA,'productos','p9').foto.indexOf(PREF+UA+'/')===0,'producto: la foto es una dirección de Storage');
  const e9=doc(UA,'encargos','e9').lineas[0].fotos;
  ok(e9.length===2&&e9.every(f=>f.indexOf(PREF+UA+'/')===0),'encargo a medida: sus 2 fotos están en Storage');
  ok(Object.keys(SERVER.files).length===ficheros0+7,'7 archivos nuevos (2 del artículo, 2 del histórico, 1 del producto, 2 del encargo): '+(Object.keys(SERVER.files).length-ficheros0));
  const peso=x=>JSON.stringify(x.data).length;
  ok(docsDe(UA).every(x=>peso(x)<2000),'ningún documento pesa más de 2 KB (antes, una foto sola pesaba decenas de KB)');
  cargarArchivo(d,COPIA4);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(600);
  ok(Object.keys(SERVER.files).length===ficheros0+7,'repetir la copia no duplica fotos');
  ok(!hay(d,'[data-a="fotos-mover"]'),'en Ajustes no sale «Mover las fotos» si no hay fotos pendientes');

  seccion('Datos antiguos con fotos dentro: botón «Mover las fotos a la nube»');
  SERVER.docs.push({user_id:UA,col:'articulos',id:'leg1',data:{cat:'Beanies',nombre:'Legado',precio:5,stock:1,creado:1,img:FOTO},updated_at:new Date(Date.now()+99999).toISOString()});
  const A5={session:{user:{id:UA,email:'a@x.com'}}};const d5=abrir(A5);await sleep(200);
  click(d5,'[data-a="ir"][data-p="ajustes"]');await sleep(10);
  ok(hay(d5,'[data-a="fotos-mover"]')&&/Hay 1 ficha con fotos/.test(txt(d5)),'Ajustes avisa de que hay 1 ficha con foto dentro de los datos');
  click(d5,'[data-a="fotos-mover"]');await sleep(400);
  const leg=doc(UA,'articulos','leg1');
  ok(leg.foto&&leg.fm&&!leg.img&&/ya tiene sus fotos en la nube|ya tienen sus fotos/.test(txt(d5)),'las mueve a Storage y lo dice');
  ok(leg.nombre==='Legado'&&leg.precio===5&&leg.stock===1,'el resto de la ficha queda igual');
  ok(!hay(d5,'[data-a="fotos-mover"]'),'y el aviso desaparece');

  seccion('Pantallas con los datos importados');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  const imgs=[...d.window.document.querySelectorAll('#app img')].map(i=>i.getAttribute('src'));
  ok(imgs.some(s=>s.indexOf(PREF+UA+'/')===0),'las fotos se piden a Storage');
  const a1d=doc(UA,'articulos','a1');
  ok(imgs.indexOf(PREF+a1d.fm)>=0&&imgs.indexOf(PREF+a1d.foto)<0,'la lista pide la miniatura, no la foto grande');
  ok([...d.window.document.querySelectorAll('#app img')].every(i=>i.getAttribute('loading')==='lazy'&&i.getAttribute('decoding')==='async'),'todas las imágenes se cargan de forma diferida (lazy)');
  ok(!d.window.document.querySelector('#app b')||![...d.window.document.querySelectorAll('#app b')].some(b=>b.textContent==='roja'),'un nombre con <b> se muestra como texto (no se interpreta como HTML)');
  ok(/Chaqueta <b>roja<\/b>/.test(txt(d)),'… y se ve tal cual');

  /* ================= venta, devolución, cierre ================= */
  seccion('Venta con ticket, devolución y cierre de caja');
  await aInicio(d);
  click(d,'[data-a="modo"][data-m="venta"]');await sleep(5);
  const iBeanies=[...d.window.document.querySelectorAll('[data-a="cat"]')].findIndex(b=>/Beanies/.test(b.textContent));
  d.window.document.querySelectorAll('[data-a="cat"]')[iBeanies].click();await sleep(5);
  click(d,'[data-a="art"][data-id="a1"]');await sleep(5);
  click(d,'[data-a="precio-ok"]');await sleep(5);
  ok(/Beanie pana/.test(txt(d)),'el ticket lleva el artículo');
  click(d,'[data-a="ir"][data-p="pago"]');await sleep(5);
  click(d,'[data-a="pago"][data-p="efectivo"]');await sleep(80);
  ok(/Venta anotada: 16,00 €/.test(txt(d)),'venta anotada');
  const vs=docsDe(UA,'ventas').filter(v=>v.id!=='v1'&&v.id!=='oldv');
  ok(vs.length===1&&vs[0].data.total===16&&vs[0].data.lineas[0].articulo==='a1','la venta está en el servidor con su línea');
  ok(doc(UA,'articulos','a1').stock===4&&doc(UA,'articulos','a1').nombre==='Beanie pana','stock 5→4 sin perder el resto del artículo');
  const vid=vs[0].id;
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ver"][data-id="'+vid+'"]');await sleep(5);
  click(d,'[data-a="dev"][data-i="0"]');await sleep(5);
  click(d,'[data-a="dev-si"][data-m="tarjeta"]');await sleep(80);
  ok(/Devolución anotada/.test(txt(d)),'devolución anotada');
  ok(doc(UA,'ventas',vid).lineas[0].devuelta===true&&docsDe(UA,'ventas').some(v=>v.data.tipo==='devolucion'&&v.data.origen===vid),'la venta queda marcada y existe la devolución');
  ok(doc(UA,'articulos','a1').stock===5,'la pieza vuelve al stock (5)');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="cierre"]');await sleep(5);
  set(d,'f-fondo','50');set(d,'f-contado','66');
  d.window.document.activeElement&&d.window.document.activeElement.blur&&d.window.document.activeElement.blur();
  click(d,'[data-a="cerrar"]');await sleep(60);
  const hoy=(()=>{const x=new Date();return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');})();
  ok(doc(UA,'cierres',hoy)&&doc(UA,'cierres',hoy).contado===66,'cierre de caja guardado con el día como código');

  /* ================= encargo ================= */
  seccion('Encargo: crear y cobrar');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="encargos"]');await sleep(5);
  click(d,'[data-a="enc-nuevo"]');await sleep(5);
  set(d,'f-cliente','Lucía');
  click(d,'[data-a="enc-elegir"]');await sleep(5);
  click(d,'[data-a="enc-art"][data-id="a2"]');await sleep(5);
  click(d,'[data-a="enc-guardar"]');await sleep(80);
  const enc=docsDe(UA,'encargos').find(x=>x.data.cliente==='Lucía');
  click(d,'[data-a="enc-cobrar"]');await sleep(80);
  ok(enc&&enc.data.cliente==='Lucía','encargo guardado');
  ok(doc(UA,'articulos','a2').stock===2,'la pieza del stock queda reservada (3→2)');
  click(d,'[data-a="enc-pago"][data-p="efectivo"]');await sleep(100);
  ok(doc(UA,'encargos',enc.id).estado==='entregado'&&doc(UA,'encargos',enc.id).venta,'cobrar el encargo lo marca entregado y crea la venta');

  /* ================= laboratorio ================= */
  seccion('Laboratorio: fabricar un producto');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="calculo"]');await sleep(5);
  click(d,'[data-a="c3-tab"][data-t="prod"]');await sleep(5);
  click(d,'[data-a="c3-prod-abrir"][data-id="p1"]');await sleep(5);
  click(d,'[data-a="c3-fab"]');await sleep(100);
  const fab=docsDe(UA,'articulos').find(x=>x.data.producto==='p1');
  ok(fab&&fab.data.stock===1&&fab.data.precio===20,'fabricar crea la pieza en Stock');
  ok(fab&&fab.data.foto===UA+'/prod.jpg','la foto del producto (URL de Storage) se guarda como código de foto');
  ok(doc(UA,'materias','m1').stock===2,'y descuenta la materia prima (3→2)');

  /* ================= borrar artículo vendido -> histórico ================= */
  seccion('Borrar un artículo vendido lo pasa al Histórico');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d,'[data-a="art-borrar"][data-id="a2"]');await sleep(5);
  click(d,'[data-a="art-borrar"][data-id="a2"]');await sleep(80);
  ok(!doc(UA,'articulos','a2')&&doc(UA,'historico','a2'),'a2 sale de artículos y queda en el histórico');

  /* ================= tipos y colores ================= */
  seccion('Tipos de artículo y colores');
  await aInicio(d);
  click(d,'[data-a="modo"][data-m="nuevo"]');await sleep(5);
  click(d,'[data-a="cat-nueva"]');await sleep(5);
  set(d,'f-catNombre','Mochilas');click(d,'[data-a="cat-guardar"]');await sleep(60);
  ok(doc(UA,'config','categorias').lista.indexOf('Mochilas')>=0,'tipo nuevo guardado en la cuenta');

  /* ================= error de red con vuelta atrás ================= */
  seccion('Fallo al guardar: se vuelve a lo guardado');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  SERVER.siguienteFallo={message:'TypeError: Failed to fetch'};
  click(d,'[data-a="uds-art"][data-id="a1"][data-d="1"]');await sleep(10);
  await sleep(80);
  ok(/No se ha podido guardar/.test(txt(d)),'avisa de que no se ha guardado');
  ok(doc(UA,'articulos','a1').stock===5,'el servidor sigue con 5');
  const vis=[...d.window.document.querySelectorAll('#app li, #app .ficha, #app tr')].map(x=>x.textContent).join('|');
  ok(!/Beanie pana[^|]*6 uds/.test(vis),'y la pantalla vuelve a 5 (no se queda con un dato que no existe)');

  /* ================= dos dispositivos ================= */
  seccion('Dos dispositivos con la misma cuenta');
  const A2={session:{user:{id:UA,email:'a@x.com'}}};const d2=abrir(A2);await sleep(150);
  ok(/Vendido hoy/.test(txt(d2)),'el segundo dispositivo entra solo (sesión guardada)');
  const piezas=t=>Number((t.match(/(\d+)Piezas en tienda/)||[])[1]);
  await aInicio(d);
  ok(piezas(txt(d2))===piezas(txt(d)),'los dos ven las mismas piezas ('+piezas(txt(d))+')');
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d,'[data-a="uds-art"][data-id="a1"][data-d="1"]');await sleep(60);
  ok(doc(UA,'articulos','a1').stock===6,'dispositivo 1 sube el stock a 6');
  const marca=SERVER.log.length;
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(120);
  const pedidas=SERVER.log.slice(marca).filter(x=>x[0]==='select');
  ok(pedidas.some(x=>x[1]==='cambios')&&!pedidas.some(x=>x[1]==='todo'),'el dispositivo 2 baja solo lo cambiado, no todo ('+pedidas.map(x=>x[1]+':'+x[2]).join(', ')+')');
  await aInicio(d);
  ok(piezas(txt(d2))===piezas(txt(d)),'el dispositivo 2 se entera sin recargar ('+piezas(txt(d2))+')');
  /* borrado en el 2 -> el 1 se entera */
  const fabId=fab.id;
  click(d2,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d2,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d2,'[data-a="art-borrar"][data-id="'+fabId+'"]');await sleep(5);click(d2,'[data-a="art-borrar"][data-id="'+fabId+'"]');await sleep(60);
  ok(!doc(UA,'articulos',fabId),'dispositivo 2 borra la pieza fabricada');
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  ok(/Gorro pana/.test(txt(d)),'(el dispositivo 1 aún muestra la pieza fabricada)');
  d.window.dispatchEvent(new d.window.Event('focus'));await sleep(150);
  ok(!/Gorro pana/.test(txt(d)),'el dispositivo 1 se entera del borrado al volver a la app');
  /* el 1 no puede "resucitar" a medias la pieza borrada al cambiarle el stock */
  ok(!hay(d,'[data-a="uds-art"][data-id="'+fabId+'"]'),'(y ya no ofrece tocar su stock)');
  /* sin escrituras: el sondeo solo hace una consulta pequeña */
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(80);
  const m2=SERVER.log.length;
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(80);
  ok(SERVER.log.slice(m2).length>0&&SERVER.log.slice(m2).every(x=>x[1]==='firma'),'sin cambios nuevos, cada comprobación es solo una consulta pequeña');

  /* ================= cuenta B ================= */
  seccion('Cuenta B: aislada');
  const B={session:{user:{id:UB,email:'b@x.com'}}};const d3=abrir(B);await sleep(150);
  ok(/Vendido hoy/.test(txt(d3))&&piezas(txt(d3))===0,'la cuenta B entra y ve 0 piezas');
  click(d3,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(d3,'[data-a="copia"]');await sleep(10);
  const exp=d3.window.document.getElementById('exp-texto');
  const copiaB=exp?JSON.parse(exp.value):null;
  ok(copiaB&&copiaB.articulos.length===0&&copiaB.ventas.length===0,'la copia de B no contiene nada de A');
  ok(docsDe(UB).every(x=>x.user_id===UB)&&docsDe(UA).length>0,'en el servidor cada fila es de su cuenta');

  seccion('Copia de seguridad completa (más de 1000 ventas)');
  const muchas=[];for(let i=0;i<1205;i++)muchas.push({id:'mv'+i,ts:1000+i,dia:'2026-01-01',tipo:'venta',total:1,efectivo:1,tarjeta:0,descuento:0,subtotal:1,lineas:[{articulo:'x',cat:'Beanies',precio:1}]});
  await aInicio(d);
  click(d,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  cargarArchivo(d,{version:3,articulos:[],ventas:muchas,cierres:[]});await sleep(60);click(d,'[data-a="rest-si"]');await sleep(400);
  ok(/1205 ventas/.test(txt(d)),'1205 ventas importadas por lotes');
  ok(SERVER.log.filter(x=>x[0]==='upsert'&&x[1]>1).length>=7,'en lotes de 200');
  click(d,'[data-a="copia"]');await sleep(10);
  const cA=JSON.parse(d.window.document.getElementById('exp-texto').value);
  ok(cA.ventas.length>=1205+4,'la copia descargada incluye TODAS las ventas ('+cA.ventas.length+'), no solo las 1000 últimas');
  const dRec={session:{user:{id:UA,email:'a@x.com'}}};const d4=abrir(dRec);await sleep(250);
  ok(SERVER.log.some(x=>x[0]==='select'&&x[1]==='todo'&&x[2]===1000),'la carga inicial va de 1000 en 1000');

  /* ================= datos de la versión anterior en el dispositivo ================= */
  seccion('Datos de la app anterior guardados en el dispositivo');
  const viejo={};viejo.idb=new FDB.IDBFactory();
  await new Promise((res,rej)=>{const r=viejo.idb.open('labo-nuiblanche',4);
    r.onupgradeneeded=()=>{const x=r.result;['articulos','ventas','cierres','config','materias','productos','encargos','historico'].forEach(n=>x.createObjectStore(n,{keyPath:'id'}));};
    r.onsuccess=()=>{const x=r.result,tx=x.transaction(['articulos','ventas','config'],'readwrite');
      tx.objectStore('articulos').put({id:'loc1',cat:'Bandanas',nombre:'Bandana local',precio:9,stock:4,creado:1,img:FOTO});
      tx.objectStore('ventas').put({id:'locv',ts:2,dia:'2026-11-01',tipo:'venta',total:9,efectivo:9,tarjeta:0,lineas:[{articulo:'loc1',precio:9}]});
      tx.objectStore('config').put({id:'categorias',lista:['Bandanas','Gorros']});
      tx.objectStore('config').put({id:'pin',v:'h123'});
      tx.oncomplete=()=>{x.close();res();};tx.onerror=rej;};r.onerror=rej;});
  const dv=abrir(viejo);await sleep(60);
  ok(/Entra en tu cuenta/.test(txt(dv)),'con la versión nueva, el dispositivo pide cuenta');
  await entrar(dv,'b@x.com');
  click(dv,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(dv,'[data-a="local-traer"]');await sleep(80);
  ok(/¿Cargar esta copia\?/.test(txt(dv))&&/Artículos1/.test(txt(dv)),'encuentra los datos antiguos del dispositivo y los enseña antes de cargarlos');
  click(dv,'[data-a="rest-si"]');await sleep(300);
  ok(doc(UB,'articulos','loc1')&&doc(UB,'ventas','locv')&&doc(UB,'config','categorias').lista.indexOf('Gorros')>=0,'los sube a la cuenta B (artículos, ventas y tipos)');
  ok(!doc(UB,'config','pin'),'el PIN antiguo no se copia');
  const sinDatos={};const ds=abrir(sinDatos);await sleep(50);await entrar(ds,'b@x.com');
  click(ds,'[data-a="ir"][data-p="ajustes"]');await sleep(5);click(ds,'[data-a="local-traer"]');await sleep(60);
  ok(/no hay datos de la versión anterior/.test(txt(ds)),'si no hay datos antiguos, lo dice');

  seccion('Sin internet o navegador antiguo');
  const off={};const doff=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP,pretendToBeVisual:true,beforeParse(w){w.SB_SIN_RED=true;w.indexedDB=viejo.idb;w.scrollTo=()=>{};w.URL.createObjectURL=()=>'blob:x';w.HTMLAnchorElement.prototype.click=function(){off.desc=(off.desc||0)+1;};}});
  await sleep(60);
  ok(/Sin conexión/.test(txt(doff)),'sin la librería por falta de red: pantalla «Sin conexión»');
  doff.window.document.querySelector('[data-a="auth-local-copia"]').click();await sleep(60);
  ok(off.desc===1,'… y deja descargar los datos antiguos del dispositivo');
  const dold=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP,pretendToBeVisual:true,beforeParse(w){w.scrollTo=()=>{};}});
  await sleep(60);
  ok(/demasiado antiguo/.test(txt(dold)),'librería que no arranca (Safari antiguo): lo explica');

  /* ================= fotos: carreras, fallos, tamaños, copias exportadas ================= */
  seccion('Mover fotos: no pisa cambios hechos mientras tanto, no resucita borrados y no pierde nada si falla');
  usuario('c@x.com','44444444-4444-4444-8444-444444444444');const UC=SERVER.users['c@x.com'].id;
  const T=()=>new Date(Date.now()+99999+(++SERVER.tick)).toISOString();
  const FOTO3='data:image/jpeg;base64,'+Buffer.from('terceraf'.repeat(30)).toString('base64');
  const srv=(u,col,id)=>SERVER.docs.find(y=>y.user_id===u&&y.col===col&&y.id===id);
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r1',data:{cat:'Beanies',nombre:'Carrera',precio:5,stock:1,creado:1,img:FOTO3},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r2',data:{cat:'Beanies',nombre:'Se borra',precio:5,stock:1,creado:2,img:FOTO2},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r3',data:{cat:'Beanies',nombre:'Se edita',precio:5,stock:1,creado:3,img:FOTO},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'ventas',id:'vv',data:{tipo:'venta',ts:3,dia:'2026-12-01',total:5,efectivo:5,tarjeta:0,descuento:0,subtotal:5,lineas:[{cat:'Beanies',nombre:'Antigua',precio:5,img:FOTO3}]},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'encargos',id:'ee',data:{cliente:'Ana',estado:'pendiente',creado:1,cambiado:1,lineas:[{tipo:'medida',nombre:'X',cat:'Beanies',precio:3,fotos:[FOTO]}]},updated_at:T()});
  const C1={session:{user:{id:UC,email:'c@x.com'}}};const dc=abrir(C1);await sleep(200);
  /* editar un artículo con foto dentro y ponerle otra foto: la vieja no puede quedarse dentro */
  click(dc,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(dc,'[data-a="art-editar"][data-id="r3"]');await sleep(10);
  const fc=dc.window.document.getElementById('foto-cambio');
  Object.defineProperty(fc,'files',{value:[new dc.window.File([Buffer.from('jpegnuevo')],'n.jpg',{type:'image/jpeg'})],configurable:true});
  fc.dispatchEvent(new dc.window.Event('change',{bubbles:true}));await sleep(60);
  click(dc,'[data-a="art-guardar"]');await sleep(80);
  const r3=doc(UC,'articulos','r3');
  ok(r3.foto&&r3.foto.startsWith(UC+'/')&&r3.fm&&!r3.img,'editar con foto nueva: queda la nueva en Storage y se quita la vieja de dentro de la ficha');
  await aInicio(dc);
  click(dc,'[data-a="ir"][data-p="ajustes"]');await sleep(10);
  ok(/Hay 4 fichas con fotos/.test(txt(dc)),'cuenta las fichas pendientes, también ventas y encargos (4)');
  SERVER.storageCaido=true;
  click(dc,'[data-a="fotos-mover"]');await sleep(300);
  ok(srv(UC,'articulos','r1').data.img===FOTO3&&srv(UC,'ventas','vv').data.lineas[0].img===FOTO3&&srv(UC,'encargos','ee').data.lineas[0].fotos[0]===FOTO,'si las fotos no se pueden subir, se quedan en su ficha (no se pierde nada)');
  ok(/4 fichas no se han podido mover/.test(txt(dc))&&hay(dc,'[data-a="fotos-mover"]'),'lo dice y deja volver a intentarlo');
  SERVER.storageCaido=false;
  let subidas=0;
  SERVER.alSubir=()=>{   /* mientras sube la primera foto, otro dispositivo vende/cambia r1 y borra r2 */
    if(++subidas!==1)return;
    const x=srv(UC,'articulos','r1');x.data.stock=7;x.data.precio=6;x.updated_at=T();
    SERVER.docs=SERVER.docs.filter(y=>!(y.user_id===UC&&y.col==='articulos'&&y.id==='r2'));
  };
  click(dc,'[data-a="fotos-mover"]');click(dc,'[data-a="fotos-mover"]');await sleep(500);
  SERVER.alSubir=null;
  const r1=doc(UC,'articulos','r1');
  ok(r1.stock===7&&r1.precio===6,'lo que otro dispositivo cambió mientras se subían las fotos no se pisa (stock '+r1.stock+', precio '+r1.precio+')');
  ok(r1.foto&&r1.fm&&!r1.img,'y la ficha queda con sus fotos en Storage');
  ok(!srv(UC,'articulos','r2'),'una ficha borrada en otro dispositivo mientras tanto no vuelve a aparecer');
  ok(srv(UC,'ventas','vv').data.lineas[0].img.indexOf(PREF+UC+'/')===0,'venta con foto dentro: la foto pasa a Storage');
  ok(srv(UC,'encargos','ee').data.lineas[0].fotos[0].indexOf(PREF+UC+'/')===0,'encargo con foto dentro: la foto pasa a Storage');
  ok(subidas===6,'doble toque en el botón: se mueve una sola vez ('+subidas+' subidas)');
  ok(docsDe(UC).every(x=>JSON.stringify(x.data).indexOf('data:image')<0),'ya no queda ninguna foto dentro de los datos de la cuenta C');

  seccion('Fotos de una copia: tamaño, formato, direcciones completas y miniaturas de otra app');
  const GRANDE='data:image/jpeg;base64,'+Buffer.alloc(1700000,7).toString('base64');
  const PNG='data:image/png;base64,'+Buffer.from('pngfalso'.repeat(10)).toString('base64');
  const SVG='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const fich0=new Set(Object.keys(SERVER.files));
  const COPIA5={version:3,fecha:Date.now(),articulos:[
      {id:'g1',cat:'Beanies',nombre:'Enorme',precio:1,stock:1,creado:1,img:GRANDE},
      {id:'g2',cat:'Beanies',nombre:'Png',precio:1,stock:1,creado:2,img:PNG},
      {id:'g3',cat:'Beanies',nombre:'Svg',precio:1,stock:1,creado:3,img:SVG},
      {id:'g4',cat:'Beanies',nombre:'Web',precio:1,stock:1,creado:4,foto:'https://ejemplo.com/foto.jpg'},
      {id:'g5',cat:'Beanies',nombre:'Ajena',precio:1,stock:1,creado:5,foto:UC+'/existe.jpg',fm:'blobdeclaude999'}],
    ventas:[{id:'vc',ts:9,dia:'2026-12-02',tipo:'venta',total:1,efectivo:1,tarjeta:0,descuento:0,subtotal:1,lineas:[{cat:'Beanies',precio:1,mini:PNG}]}],cierres:[]};
  cargarArchivo(dc,COPIA5);await sleep(60);click(dc,'[data-a="rest-si"]');await sleep(600);
  const nuevos=Object.keys(SERVER.files).filter(k=>!fich0.has(k));
  const deG1=nuevos.filter(k=>k.indexOf('copia-g1-')>=0);
  ok(deG1.length===2&&deG1.every(k=>SERVER.files[k].size<1500000),'una foto de 1,7 MB se reduce antes de subirla ('+deG1.map(k=>SERVER.files[k].size).join(', ')+' bytes)');
  const g2=doc(UC,'articulos','g2');
  ok(/\.png$/.test(g2.foto)&&SERVER.files[g2.foto].tipo==='image/png','una foto PNG se sube como PNG');
  const g3=doc(UC,'articulos','g3');
  ok(g3.foto&&SERVER.files[g3.foto].tipo==='image/jpeg'&&!g3.img,'una imagen SVG (formato no admitido, podría llevar código) se convierte en JPEG');
  ok(doc(UC,'articulos','g5').foto===UC+'/existe.jpg'&&!doc(UC,'articulos','g5').fm,'la miniatura de otra app (no existe aquí) se aparta; la foto buena se queda');
  ok(JSON.stringify(doc(UC,'ventas','vc')).indexOf('data:image')<0,'venta de la copia con foto dentro: también va a Storage');
  click(dc,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  const srcs=[...dc.window.document.querySelectorAll('#app img')].map(i=>i.getAttribute('src'));
  ok(srcs.indexOf('https://ejemplo.com/foto.jpg')>=0&&!srcs.some(x=>x.indexOf(PREF+'https:')===0),'una foto que ya es una dirección completa se muestra tal cual (sin pegarle delante la del almacén)');
  ok(srcs.indexOf(PREF+UC+'/existe.jpg')>=0,'si no hay miniatura válida, la lista usa la foto');

  seccion('Copia exportada: se vuelve a cargar sin perder fotos');
  await aInicio(dc);
  click(dc,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(dc,'[data-a="copia"]');await sleep(10);
  const cC=JSON.parse(dc.window.document.getElementById('exp-texto').value);
  const cr1=cC.articulos.find(x=>x.id==='r1');
  ok(cr1&&cr1.foto===r1.foto&&cr1.fm===r1.fm&&JSON.stringify(cC).indexOf('data:image')<0,'la copia lleva la ruta de cada foto (foto y miniatura), no la foto en sí');
  const fich1=Object.keys(SERVER.files).length;
  cargarArchivo(dc,cC);await sleep(60);click(dc,'[data-a="rest-si"]');await sleep(500);
  ok(doc(UC,'articulos','r1').foto===r1.foto&&doc(UC,'articulos','r1').fm===r1.fm&&Object.keys(SERVER.files).length===fich1,'cargarla en la misma cuenta: mismas fotos, sin subir nada');
  cargarArchivo(d3,cC);await sleep(60);click(d3,'[data-a="rest-si"]');await sleep(500);
  ok(doc(UB,'articulos','r1')&&doc(UB,'articulos','r1').foto===r1.foto&&doc(UB,'articulos','r1').fm===r1.fm,'cargarla en otra cuenta: las fichas siguen apuntando a las mismas fotos');
  click(d3,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d3,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  ok([...d3.window.document.querySelectorAll('#app img')].some(i=>i.getAttribute('src')===PREF+r1.fm),'y se ven (miniatura)');

  seccion('Histórico: la búsqueda también carga las fotos de forma diferida');
  await aInicio(dc);
  click(dc,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="historico"]');await sleep(10);
  set(dc,'f-hBuscar','antigua');await sleep(5);
  const himgs=[...dc.window.document.querySelectorAll('#hist-lista img')];
  ok(himgs.length>=1&&himgs.every(i=>i.getAttribute('loading')==='lazy')&&himgs.every(i=>i.getAttribute('src').indexOf('data:')!==0),'búsqueda en el Histórico: fotos diferidas y desde Storage');

  seccion('Cerrar sesión');
  click(d,'[data-a="salir"]');await sleep(30);
  ok(SERVER.log.some(x=>x[0]==='signOut'&&x[1]==='local'),'cierra la sesión solo en este dispositivo');
  ok(A1.recargas>=1,'recarga la página (se borran de la memoria los datos de la cuenta)');
  ok(!A1.session,'la sesión guardada desaparece');
  ok(A2.session&&!A2.recargas,'el otro dispositivo sigue dentro');

  const errs=[d,dn,dr,dr2,dr3,dr4,d2,d3,d4,dv,ds,dc].reduce((a,x)=>a.concat(x.errs),[]);
  ok(errs.length===0,'sin errores de JavaScript'+(errs.length?': '+errs.join(' | '):''));
  console.log(fallos?('\n'+fallos+' de '+total+' FALLAN'):('\nTODO OK ('+total+' comprobaciones)'));
  process.exit(fallos?1:0);
})().catch(e=>{console.error('EXCEPCIÓN',e);process.exit(2);});
