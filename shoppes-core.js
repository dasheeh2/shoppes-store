/* Shoppes Supermarket — shared data layer for the store (index.html) and the researcher portal (admin.html).
   Catalog, signage and studies come from the team database when it is available and filled,
   otherwise from the files beside the page: products.csv, ads.csv and study.json. */
(function(){
const FIELDS=['id','aisle','subcategory','brand','name','size','price','description','image','shape','color','accent'];
const AD_FIELDS=['id','image','placement','link','alt'];

function parseCSV(t){const r=[];let row=[],f='',q=false;t=String(t||'').replace(/^\uFEFF/,'');
  for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;else if(c===','){row.push(f);f=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(f);f='';if(row.some(x=>x!==''))r.push(row);row=[]}else f+=c}
  row.push(f);if(row.some(x=>x!==''))r.push(row);
  if(!r.length)return{hd:[],rows:[]};
  const hd=r.shift().map(x=>x.trim());return{hd,rows:r.map(a=>Object.fromEntries(hd.map((k,i)=>[k,(a[i]||'').trim()])))}}
const cell=v=>{v=v==null?'':String(v);return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
const toCSV=(hd,rows)=>[hd.join(','),...rows.map(o=>hd.map(k=>cell(o[k])).join(','))].join('\n')+'\n';
const slug=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const num=v=>{const n=parseFloat(v);return isFinite(n)?n:null};

/* An old-style products.csv (condition columns after `accent`) becomes a study. */
function legacyStudy(hd,rows,adRows,adHd){
  const conds=hd.filter(k=>k&&!FIELDS.includes(k)&&k!=='was_price'&&!k.startsWith('price@'));
  if(!conds.length)return null;
  const study={id:'default',name:'Default study',description:'Built from the condition columns in products.csv.',budget:75,
    task:'Shop for one week of groceries for your household, as you normally would. When you\'re done, open your cart and check out.',
    conditions:conds.map(c=>({id:c,label:c[0].toUpperCase()+c.slice(1),weight:1,rules:[],items:{},ads:null}))};
  rows.forEach(o=>study.conditions.forEach(c=>{
    const t=o[c.id];if(!t)return;const it={callout:t};
    if(/^sale$/i.test(t)&&num(o.was_price)>num(o.price))it.was=num(o.was_price);
    c.items[o.id]=it}));
  if(adRows&&adRows.length)study.conditions.forEach(c=>{if(adHd&&adHd.includes(c.id))c.ads=adRows.filter(a=>/^(1|y|yes|x|on|true)$/i.test(a[c.id]||'')).map(a=>a.id)});
  return study;
}

function normProduct(o,i){
  const p={};FIELDS.forEach(k=>p[k]=o[k]==null?'':String(o[k]));
  p.id=p.id||('p'+(i+1));p.price=num(o.price)||0;p.aisle=p.aisle||'Other';p.subcategory=p.subcategory||'';p.brand=p.brand||'Shoppes';
  return p;
}

let PACK={};
async function loadPack(base){try{const r=await fetch((base||'')+'img/pack.json');if(r.ok){const j=await r.json();if(j&&typeof j==='object')PACK=j}}catch(e){}}
function imgSrc(s){return (s&&PACK[s])||s||''}

async function loadFiles(base){
  base=base||'';
  const get=(f,opt)=>fetch(base+f,{cache:'no-cache'}).then(r=>{if(!r.ok){if(opt)return'';throw new Error(f+' '+r.status)}return r.text()}).catch(e=>{if(opt)return'';throw e});
  const [pt,at,st]=await Promise.all([get('products.csv'),get('ads.csv',1),get('study.json',1)]);
  const P=parseCSV(pt),A=parseCSV(at);
  let studies=[];
  if(st){try{const j=JSON.parse(st);studies=Array.isArray(j.studies)?j.studies:[j]}catch(e){}}
  if(!studies.length){const s=legacyStudy(P.hd,P.rows,A.rows,A.hd);if(s)studies=[s]}
  if(!studies.length)studies=[{id:'default',name:'Default study',budget:75,conditions:[{id:'control',label:'Control',weight:1,rules:[],items:{},ads:null}]}];
  return{source:'files',products:P.rows.map(normProduct),ads:A.rows.map(a=>Object.fromEntries(AD_FIELDS.map(k=>[k,a[k]||'']))),studies,active:studies[0].id};
}

/* Team database (claude.use('db')): catalog/{id}, ads/{id}, studies/{id}, meta/settings. */
function withTimeout(p,ms){return Promise.race([p,new Promise(r=>setTimeout(()=>r(null),ms))])}
async function getDb(ms){try{if(!window.claude||!window.claude.use)return null;return await withTimeout(window.claude.use('db'),ms||6000)}catch(e){return null}}
async function loadDb(db,ms){
  if(!db)return null;
  try{
    const r=await withTimeout(Promise.all([db.collection('catalog').get(),db.collection('ads').get(),db.collection('studies').get(),db.doc('meta/settings').get()]),ms||8000);
    if(!r)return null;
    const [c,a,s,m]=r;
    if(c.empty)return{source:'db',empty:true,fromCache:c.metadata.fromCache};
    const products=c.docs.map(d=>normProduct({...d.data(),id:d.id})).sort(byId);
    const ads=a.docs.map(d=>({...Object.fromEntries(AD_FIELDS.map(k=>[k,''])),...d.data(),id:d.id}));
    const studies=s.docs.map(d=>({...d.data(),id:d.id}));
    const settings=m.exists?m.data():{};
    return{source:'db',products,ads,studies,active:settings.activeStudy||(studies[0]&&studies[0].id)||'',settings};
  }catch(e){return null}
}
const AISLE_ORDER=['produce','dairy-eggs','bakery-bread','meat-seafood','pantry','snacks','beverages','frozen','household','personal-care','pet','baby'];
function byId(a,b){const ka=AISLE_ORDER.indexOf(slug(a.aisle)),kb=AISLE_ORDER.indexOf(slug(b.aisle));return (ka<0?99:ka)-(kb<0?99:kb)||String(a.id).localeCompare(String(b.id),undefined,{numeric:true})}

/* Price, was-price and callout a product shows under one condition. */
const STORE_BRAND=p=>!p.brand||/^shoppes$/i.test(p.brand);
function ruleMatches(r,p){
  const m=String(r.match||'').toLowerCase();
  switch(r.scope){
    case 'all':return true;
    case 'aisle':return slug(p.aisle)===slug(m);
    case 'subcategory':return slug(p.subcategory)===slug(m);
    case 'brand':return String(p.brand).toLowerCase()===m;
    case 'store':return STORE_BRAND(p);
    case 'national':return !STORE_BRAND(p);
    case 'products':return String(r.match||'').split(/[\s,]+/).includes(p.id);
    default:return false;
  }
}
const r2=n=>Math.round(n*100)/100;
function applyChange(price,r){
  const a=num(r.amount);if(a==null)return price;
  switch(r.change){
    case 'pct_off':return r2(price*(1-a/100));
    case 'pct_up':return r2(price*(1+a/100));
    case 'amt_off':return r2(Math.max(0,price-a));
    case 'amt_up':return r2(price+a);
    case 'set':return r2(a);
    case 'ends99':return r2(Math.floor(price)+(a>0&&a<1?a:.99));
    default:return price;
  }
}
function offer(p,cond){
  let price=p.price,was=0,callout='';
  if(cond){
    (cond.rules||[]).forEach(r=>{if(!ruleMatches(r,p))return;const np=applyChange(price,r);
      if(r.showWas&&np<price)was=Math.max(was,price);price=np;if(r.callout)callout=r.callout});
    const it=(cond.items||{})[p.id];
    if(it){if(num(it.price)!=null){const np=num(it.price);if(it.showWas&&np<price)was=Math.max(was,price);price=np}
      if(num(it.was)!=null)was=num(it.was);if(it.callout!=null&&it.callout!=='')callout=it.callout}
  }
  if(was&&was<=price)was=0;
  return{price:r2(price),was:was?r2(was):0,callout,changed:price!==p.price||!!was||!!callout};
}
function adsFor(cond,ads){if(!cond||cond.ads==null)return ads;const on=new Set(cond.ads);return ads.filter(a=>on.has(a.id))}
function pickCondition(study,rand){
  const cs=study.conditions||[];const tot=cs.reduce((s,c)=>s+(num(c.weight)??1),0);
  let x=(rand==null?Math.random():rand)*tot;for(const c of cs){x-=(num(c.weight)??1);if(x<0)return c}return cs[cs.length-1];
}

window.Shoppes={FIELDS,AD_FIELDS,parseCSV,toCSV,cell,slug,num,legacyStudy,normProduct,loadFiles,getDb,loadDb,offer,adsFor,pickCondition,ruleMatches,STORE_BRAND,byId,withTimeout,AISLE_ORDER,loadPack,imgSrc};
})();
