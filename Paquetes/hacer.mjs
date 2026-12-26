// Convierte un paquete .txt en el .json que se importa en Admin → Catalog → Import (Merge). Solo lee la base de datos.
// Uso: node --no-warnings Paquetes/hacer.mjs Paquetes/<fichero>.txt [data.db]
import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite'
import {findProduct,mergeEntries,localToEntry,remoteToEntry,aliasEntries,normalize} from '../src/lib/suggestRank.ts'
import {LOCAL_DICTIONARY} from '../src/data/localDictionary.ts'
import {parseCatalogFile,planImport} from '../src/lib/catalogIO.ts'
import {CATEGORIES} from '../src/data/categories.ts'
const [,,src,db='Servidor/pb_data/data.db']=process.argv,LANGS=['en','es','pl','de','fr','pt','nl'],warn=[]
const d=new DatabaseSync(db,{readOnly:true}),J=(x,y)=>{try{return JSON.parse(x)??y}catch{return y}}
const rows=d.prepare('select * from dictionary').all().map(r=>({...r,translations:J(r.translations,{}),aliases:J(r.aliases,null),is_brand:!!r.is_brand}))
const local=LOCAL_DICTIONARY.map(localToEntry),E=mergeEntries(local,rows.map(remoteToEntry))
const al=s=>Object.fromEntries((s||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf(':');return[x.slice(0,i),x.slice(i+1).split(',').map(y=>y.trim())]}))
const out=[]
for(const line of fs.readFileSync(src,'utf8').split(/\r?\n/)){if(!line.trim()||line[0]==='#')continue
 const [head,...c]=line.slice(2).split('|').map(x=>x.trim())
 if(line[0]==='A'){const n=normalize(head);const hit=E.find(e=>normalize(e.translations.en||e.key)===n);if(!hit){warn.push('no existe: '+head);continue}
  const row=rows.find(r=>r.key===hit.key);out.push({key:hit.key,translations:hit.translations,category:hit.category,store_type:row?.store_type||'grocery',is_brand:!!row?.is_brand,aliases:al(c[0])})}
 else{if(c.length<7||c.length>8){warn.push('columnas: '+line);continue}if(!CATEGORIES[head])warn.push('categoría: '+head)
  const translations=Object.fromEntries(LANGS.map((l,i)=>[l,c[i]]));if(E.some(e=>normalize(e.translations.en||'')===normalize(c[0])))warn.push('ya existe en inglés: '+c[0])
  const store=rows.find(r=>r.category===head)?.store_type||'grocery'
  out.push({key:c[0].toLowerCase(),translations,category:head,store_type:store,is_brand:false,...(c[7]?{aliases:al(c[7])}:{})})}}
const text=JSON.stringify({format:'babelcart-catalog',version:1,exported_at:new Date().toISOString(),langs:LANGS,store_types:[],categories:[],entries:out},null,1)
fs.writeFileSync(src.replace(/\.txt$/,'.json'),text)
const p=parseCatalogFile(text,'x.json'),plan=planImport(p.entries,rows,'merge')
console.log(`nuevos ${plan.create.length} · cambiados ${plan.update.length} · iguales ${plan.unchanged} · repetidos ${plan.duplicatesInFile} · malos ${p.invalid.length}`)
// Nombres que ya eran otra cosa
const after=new Map(rows.map(r=>[r.key.toLowerCase(),r]));for(const c of plan.create)after.set(c.key,c);for(const u of plan.update)after.set(u.key.toLowerCase(),{...after.get(u.key.toLowerCase()),...u.data})
const R=[...after.values()],E2=mergeEntries(local,R.map(remoteToEntry)).concat(R.flatMap(aliasEntries))
for(const e of out)for(const [l,ns] of Object.entries({...Object.fromEntries(Object.entries(e.translations).map(([l,n])=>[l,[n]])),...Object.fromEntries(Object.entries(e.aliases||{}).map(([l,n])=>[l+' ',n]))}))for(const n of ns){const was=findProduct(E,n,l.trim());if(was&&was.matchLang===l.trim()&&was.key!==e.key&&['es','pl','en'].includes(l.trim()))warn.push(`«${n}» (${l.trim()}) ya era ${was.key}, ahora también ${e.key}`)}
console.log(warn.join('\n')||'sin avisos')
if(process.argv[4]){const m=await import('node:fs');for(const w of m.readFileSync(process.argv[4],'utf8').split(/\r?\n/).filter(Boolean)){const [l,n]=w.split(':');const f=findProduct(E2,n,l);if(!f)console.log('SIGUE FALTANDO',l,n)}}
// Lo que la gente ha escrito y nadie ha traducido todavía (la tabla no existe antes de la migración 0017)
let pend=[];try{pend=d.prepare('select name,lang,times from pending_products order by times desc').all()}catch{/* sin tabla */}
const left=pend.filter(w=>!findProduct(E2,w.name,w.lang))
if(pend.length)console.log(`palabras pendientes ${pend.length}, siguen sin estar ${left.length}`+left.slice(0,200).map(w=>`\n  ${w.lang} ${w.name} (${w.times})`).join(''))
