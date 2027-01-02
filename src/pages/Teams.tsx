import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Save, Trash2, Upload, ImagePlus, ScanSearch, Share2, Copy, X } from 'lucide-react';
import { createWorker } from 'tesseract.js';
import { useAuth } from '../components/AuthProvider';
import { emptyPokemonSet, explainDbError, getDb, loadTeams, saveTeam, validateTeam, type PokemonSet, type StatPointKey, type TeamData } from '../lib/db';
import { evToStatPoints, parseShowdownTeam } from '../lib/showdown';
import { TeraTypeIcon, teraTypeColor } from '../components/TeraTypeIcon';
import rawCatalog from '../data/champions-md-catalog.json';

type TeamItem = Awaited<ReturnType<typeof loadTeams>>[number];
type Form = {
 source_slug:string;species_name_en:string;species_name_zh_tw:string;form_name_zh_tw:string;
 national_dex:number;type_1:string;type_2:string|null;base_stats:Record<string,number>;ability_slugs:string[];sprite_url:string;team_selectable:boolean;regulation_status:string;
};
type CatalogEntry = {slug:string;name_zh_tw:string;name_en:string;description?:string;type?:string;category?:string;power?:number|null;accuracy?:number|null;pp?:number|null};
type Catalog = {forms:Form[];moves:CatalogEntry[];abilities:CatalogEntry[];items:CatalogEntry[];natures:CatalogEntry[];learnsets:Record<string,string[]>;mega_stones:{species_name_en:string;item_slug:string;mega_form_slug:string}[];metadata:{data_version:string;regulation:string}};
const catalog=rawCatalog as unknown as Catalog;
const megaStoneSlugs=new Set(catalog.mega_stones.map(x=>x.item_slug));
const megaFormSlugs=new Set(catalog.mega_stones.map(x=>x.mega_form_slug));
// Mega forms are searchable independently even when they are not in the normal M-D roster.
const rosterForms=catalog.forms.filter(f=>(f.team_selectable||megaFormSlugs.has(f.source_slug))&&!((f.national_dex===671&&f.source_slug!=='florges')||(f.national_dex===869&&f.source_slug!=='alcremie')||(f.national_dex===931&&f.source_slug!=='squawkabilly')));
const abilityFilterOptions=[...new Set(rosterForms.flatMap(f=>f.ability_slugs))].map(slug=>catalog.abilities.find(a=>a.slug===slug)).filter((x):x is CatalogEntry=>Boolean(x)).sort((a,b)=>a.name_zh_tw.localeCompare(b.name_zh_tw,'zh-Hant'));
const typeLabels:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精'};
const typeColors:Record<string,string>=Object.fromEntries(Object.keys(typeLabels).map(key=>[key,teraTypeColor(key)]));
const typeLabel=(t:string)=>typeLabels[t]||t;
const statName=(key:string)=>stats.find(x=>x.key===key)?.label||key;
const natureEffect=(n:CatalogEntry & {stat_up?:string;stat_down?:string})=>n.stat_up&&n.stat_down?statName(n.stat_up)+' ↑ / '+statName(n.stat_down)+' ↓':'無能力修正';
const moveCategoryLabel=(c:string)=>c==='physical'?'物理':c==='special'?'特殊':'變化';
const stats:{key:StatPointKey;label:string}[]=[
 {key:'hp',label:'HP'},{key:'atk',label:'攻擊'},{key:'def',label:'防禦'},
 {key:'spa',label:'特攻'},{key:'spd',label:'特防'},{key:'spe',label:'速度'},
];
const normalize=(s:string)=>s.toLocaleLowerCase().replace(/[^a-z0-9]/g,'');
const normalizeOcr=(s:string)=>s.toLocaleLowerCase().replace(/[\s\p{P}\p{S}_]+/gu,'');
function findSlug(entries:CatalogEntry[],value:string) {
 if(!String(value||'').trim())return '';
 const n=normalize(value);
 return entries.find(x=>normalize(x.slug)===n||normalize(x.name_en)===n||normalize(x.name_zh_tw)===n)?.slug||'';
}
function normalizeSet(value:Partial<PokemonSet>):PokemonSet {
 const rawSpecies=String(value.species||'');
 const rawForm=String(value.form||'');
 const speciesKey=normalize(rawSpecies);
 const formKey=normalize(rawForm);
 const speciesForm=catalog.forms.find(f=>formKey&&normalize(f.source_slug)===formKey)
   ||catalog.forms.find(f=>normalize(f.species_name_en)===speciesKey&&formKey&&normalize(f.form_name_zh_tw)===formKey)
   ||catalog.forms.find(f=>normalize(f.species_name_en)===speciesKey&&normalize(f.source_slug)===speciesKey)
   ||catalog.forms.find(f=>normalize(f.species_name_en)===speciesKey);
 const legacy=value.evs||{hp:0,atk:0,def:0,spa:0,spd:0,spe:0};
 const points=value.statPoints||Object.fromEntries(stats.map(s=>[s.key,evToStatPoints(legacy[s.key]||0)])) as PokemonSet['statPoints'];
 const resolvedForm=speciesKey==='greninja'?(catalog.forms.find(f=>f.source_slug==='greninja-battle-bond')||speciesForm):speciesForm;
 const species=resolvedForm?.species_name_en||rawSpecies;
 const form=resolvedForm?.source_slug||'';
 const abilityList=resolvedForm?.ability_slugs||[];
 const oldMoves=Array.isArray(value.moves)?value.moves:[];
 // Preserve genuinely empty move slots; never resolve null/undefined/blank to a catalog entry.
 const moves=oldMoves.map(m=>String(m??'').trim()? (findSlug(catalog.moves,String(m))||String(m)) : '').slice(0,4);
 while(moves.length<4)moves.push('');
 return {
  species,form,nickname:String(value.nickname||''),
  // An empty held-item field is a valid state and must remain empty after reload.
  item:String(value.item??'').trim()?findSlug(catalog.items,String(value.item)):'',
  ability:abilityList.includes(String(value.ability||''))?String(value.ability):findSlug(catalog.abilities,String(value.ability||''))||abilityList[0]||'',
  nature:findSlug(catalog.natures,String(value.nature||''))||'hardy',
  level:50,moves,
  statPoints:{hp:points.hp||0,atk:points.atk||0,def:points.def||0,spa:points.spa||0,spd:points.spd||0,spe:points.spe||0},
 };
}

export function Teams() {
 const {user}=useAuth();
 const [items,setItems]=useState<TeamItem[]>([]);
 const [selectedId,setSelectedId]=useState<string|null>(null);
 const [name,setName]=useState('我的隊伍');
 const [description,setDescription]=useState('');
 const [isPublic,setIsPublic]=useState(false);
 const [sets,setSets]=useState<PokemonSet[]>(Array.from({length:6},emptyPokemonSet));
 const [activeSlot,setActiveSlot]=useState(0);
 // Mega preview is an explicit simulator mode; merely equipping a Mega Stone must not activate it.
 const [megaPreviewSlots,setMegaPreviewSlots]=useState<Set<number>>(()=>new Set());
 const [showImport,setShowImport]=useState(false);
 const [showPokemonPicker,setShowPokemonPicker]=useState(false);
 const [pokemonQuery,setPokemonQuery]=useState('');
 const [showMovePicker,setShowMovePicker]=useState(false);
 const [movePickerSlot,setMovePickerSlot]=useState(0);
 const [moveQuery,setMoveQuery]=useState('');
 const [selectedMoveTypes,setSelectedMoveTypes]=useState<string[]>([]);
 const [showItemPicker,setShowItemPicker]=useState(false);
 const [itemQuery,setItemQuery]=useState('');
 const [itemCategory,setItemCategory]=useState<'all'|'mega'|'held'|'berry'>('all');
 const [selectedTypes,setSelectedTypes]=useState<string[]>([]);
 const [selectedAbilities,setSelectedAbilities]=useState<string[]>([]);
 const [imageFile,setImageFile]=useState<File|null>(null);
 const [ocrText,setOcrText]=useState('');
 const [ocrBusy,setOcrBusy]=useState(false);
 const [ocrProgress,setOcrProgress]=useState(0);
 const ocrCardIndex=useRef(0);
 const [ocrPreview,setOcrPreview]=useState<PokemonSet[]|null>(null);
 const [importText,setImportText]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [showExport,setShowExport]=useState(false);
 const [exportMode,setExportMode]=useState<'image'|'text'>('image');
 const [exportLayout,setExportLayout]=useState<'portrait'|'landscape'>('landscape');
 const [hideSp,setHideSp]=useState(false);
 const [exportBusy,setExportBusy]=useState(false);
 const [exportPreviewUrl,setExportPreviewUrl]=useState('');


 const current=useMemo(()=>items.find(x=>x.team.id===selectedId),[items,selectedId]);
 const active=sets[activeSlot];
 const filled=sets.filter(x=>x.species.trim()).length;
 const pointTotal=Object.values(active.statPoints).reduce((a,b)=>a+b,0);
 const filteredForms=rosterForms.filter(f=>{const q=pokemonQuery.trim().toLowerCase();const text=[f.form_name_zh_tw,f.species_name_zh_tw,f.species_name_en,f.source_slug,String(f.national_dex)].join(' ').toLowerCase();const ts=[f.type_1,f.type_2].filter(Boolean) as string[];return (!q||text.includes(q))&&selectedTypes.every(t=>ts.includes(t))&&selectedAbilities.every(a=>f.ability_slugs.includes(a));});
 const activeForm=catalog.forms.find(f=>f.source_slug===active.form&&f.species_name_en===active.species);
 const activeMegaStone=catalog.mega_stones.find(x=>x.item_slug===active.item&&x.species_name_en===active.species);
 const isMegaActive=Boolean(activeMegaStone&&megaPreviewSlots.has(activeSlot));
 const battleForm=isMegaActive&&activeMegaStone?(catalog.forms.find(f=>f.source_slug===activeMegaStone.mega_form_slug)||activeForm):activeForm;
 const abilitySlugs=battleForm?(battleForm.species_name_en==='greninja'?['battle-bond']:battleForm.ability_slugs):[];
 const moveSlugs=active.form?(catalog.learnsets[active.form]||[]):[];
 const compatibleMegaStones=catalog.mega_stones.filter(x=>x.species_name_en===active.species);
 const duplicateItems=useMemo(()=>{
  const selected=sets.map(x=>x.item).filter(Boolean);
  return selected.filter((x,i)=>selected.indexOf(x)!==i);
 },[sets]);

 const refresh=useCallback(async (selectId?:string) => {
  if(!user)return;
  const data=await loadTeams(user.id);setItems(data);
  if(selectId)setSelectedId(selectId);
  else setSelectedId(currentId=>currentId&&!data.some(x=>x.team.id===currentId)?null:currentId);
 },[user]);
 useEffect(()=>{refresh().catch(e=>setError(e.message));},[refresh]);

 function newTeam() {
  setSelectedId(null);setName('新隊伍');setDescription('');setIsPublic(false);
  setSets(Array.from({length:6},emptyPokemonSet));setActiveSlot(0);setMegaPreviewSlots(new Set());setError('');setNotice('');
 }
 function selectTeam(item:TeamItem) {
  setSelectedId(item.team.id);setName(item.team.name);setDescription(item.team.description||'');
  setIsPublic(item.team.is_public);
  const data=item.latest?.team_data as TeamData|undefined;
  const next=(data?.pokemon||[]).slice(0,6).map(x=>normalizeSet(x));
  while(next.length<6)next.push(emptyPokemonSet());
  setSets(next);setActiveSlot(0);setMegaPreviewSlots(new Set());setError('');setNotice('');
 }
 function updateSlot<K extends keyof PokemonSet>(key:K,value:PokemonSet[K]) {
  setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,[key]:value}:p));
 }
 function updateStat(key:StatPointKey,value:number) {
  setSets(prev=>prev.map((p,i)=>{
   if(i!==activeSlot)return p;
   const otherTotal=Object.entries(p.statPoints).filter(([k])=>k!==key).reduce((sum,[,n])=>sum+n,0);
   const next=Math.min(32,Math.max(0,Math.floor(value||0)),Math.max(0,66-otherTotal));
   return {...p,statPoints:{...p.statPoints,[key]:next}};
  }));
 }
 function chooseForm(slug:string) {
  const f=catalog.forms.find(x=>x.source_slug===slug);
  if(!f){updateSlot('species','');updateSlot('form','');return;}
  setMegaPreviewSlots(current=>{const next=new Set(current);next.delete(activeSlot);return next;});
  setSets(prev=>prev.map((p,i)=>{
   if(i!==activeSlot)return p;
   // Selecting a Mega form must automatically equip its exclusive Mega Stone.
   const requiredMegaStone=catalog.mega_stones.find(x=>x.mega_form_slug===f.source_slug);
   const selectedStone=requiredMegaStone?.item_slug||'';
   const item=requiredMegaStone?selectedStone:
    (catalog.mega_stones.some(x=>x.item_slug===p.item)?'':p.item);
   return {
    ...p,species:f.species_name_en,form:f.source_slug,
    item,
    ability:(f.species_name_en==='greninja'?'battle-bond':f.ability_slugs[0]||''),
    nature:p.nature||'hardy',moves:['','','',''],level:50,
   };
  }));
 }
 function toggleMega(enabled:boolean,stoneSlug?:string) {
  if(!activeForm)return;
  if(enabled){
   const stone=catalog.mega_stones.find(x=>x.item_slug===(stoneSlug||active.item)&&x.species_name_en===active.species)
    ||catalog.mega_stones.find(x=>x.species_name_en===active.species);
   if(!stone)return;
   setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,item:stone.item_slug}:p));
   setMegaPreviewSlots(current=>new Set(current).add(activeSlot));
  }else{
   setMegaPreviewSlots(current=>{const next=new Set(current);next.delete(activeSlot);return next;});
  }
 }
 function updateItem(value:string) {
  // Held-item selection is independent from the Mega stat/ability preview.
  // Never overwrite the user's explicitly selected base ability here.
  setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,item:value}:p));
 }
 function updateMove(index:number,value:string) {
  setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,moves:p.moves.map((m,j)=>j===index?value:m)}:p));
 }

 function buildTeamText() {
  return sets.filter(p=>p.species).map(p=>{
   const f=catalog.forms.find(x=>x.source_slug===p.form);
   const item=catalog.items.find(x=>x.slug===p.item);
   const ability=catalog.abilities.find(x=>x.slug===p.ability);
   const nature=catalog.natures.find(x=>x.slug===p.nature);
   const points=stats.map(x=>p.statPoints[x.key]?p.statPoints[x.key]+' '+x.label:'').filter(Boolean);
   const moves=p.moves.filter(Boolean).map(m=>catalog.moves.find(x=>x.slug===m)?.name_zh_tw||m);
   return [p.nickname||f?.form_name_zh_tw||p.species,item?'@ '+item.name_zh_tw:'',ability?'特性：'+ability.name_zh_tw:'',nature?'性格：'+nature.name_zh_tw:'',points.length?'SP：'+points.join(' / '):'',...moves.map(m=>'- '+m)].filter(Boolean).join('\\n');
  }).join('\\n\\n');
 }
 async function exportTeamImage() {
  setExportBusy(true);setError('');
  try{
   // Render at 2x pixel density for crisp text and stat bars in Discord.
   const scale=2;
   const width=exportLayout==='landscape'?1200:1000;
   const height=exportLayout==='landscape'?1500:2200;
   const cols=exportLayout==='landscape'?3:2,rows=exportLayout==='landscape'?2:3;
   const canvas=document.createElement('canvas');canvas.width=width*scale;canvas.height=height*scale;
   const ctx=canvas.getContext('2d');if(!ctx)throw new Error('無法建立圖片畫布。');
   ctx.scale(scale,scale);
   ctx.fillStyle='#071326';ctx.fillRect(0,0,width,height);
   const pad=42,gap=22,headerH=112,cardW=(width-pad*2-gap*(cols-1))/cols,cardH=(height-pad*2-headerH-gap*(rows-1))/rows;
   ctx.fillStyle='#f3f7ff';ctx.font='700 38px system-ui';ctx.fillText(name.trim()||'我的隊伍',pad,pad+38);
   ctx.fillStyle='#8fa8ca';ctx.font='18px system-ui';ctx.fillText('POKÉMON BATTLE PLATFORM · '+catalog.metadata.regulation+' · '+new Date().toLocaleDateString('zh-TW'),pad,pad+72);
   const loadSprite=(url:string)=>new Promise<HTMLImageElement|null>(resolve=>{const img=new Image();img.crossOrigin='anonymous';img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src=url;});
   for(let i=0;i<6;i++){
    const p=sets[i],col=i%cols,row=Math.floor(i/cols),x=pad+col*(cardW+gap),y=pad+headerH+row*(cardH+gap);
    ctx.fillStyle='#10213d';ctx.strokeStyle='#294365';ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(x,y,cardW,cardH,18);ctx.fill();ctx.stroke();
    const form=catalog.forms.find(f=>f.source_slug===p.form);
    const mega=catalog.mega_stones.find(m=>m.item_slug===p.item&&m.species_name_en===p.species);
    const display=mega?(catalog.forms.find(f=>f.source_slug===mega.mega_form_slug)||form):form;
    if(display?.sprite_url){const img=await loadSprite(display.sprite_url);if(img)ctx.drawImage(img,x+16,y+16,96,96);}
    ctx.fillStyle='#f5f8ff';ctx.font='700 24px system-ui';ctx.fillText((p.nickname||display?.form_name_zh_tw||'空欄').slice(0,18),x+102,y+42);
    ctx.fillStyle='#9db4d5';ctx.font='18px system-ui';ctx.fillText(display?.species_name_en||'EMPTY',x+102,y+65);
    let typeX=x+102;
    for(const t of [display?.type_1,display?.type_2].filter(Boolean) as string[]){ctx.fillStyle=typeColors[t]||'#64748b';ctx.beginPath();ctx.roundRect(typeX,y+76,58,22,8);ctx.fill();ctx.fillStyle='#fff';ctx.font='16px system-ui';ctx.fillText(typeLabel(t),typeX+10,y+91);typeX+=64;}
    const ability=catalog.abilities.find(a=>a.slug===p.ability),item=catalog.items.find(a=>a.slug===p.item);
    ctx.fillStyle='#b9c9e2';ctx.font='20px system-ui';ctx.fillText('特性  '+(ability?.name_zh_tw||'—'),x+16,y+119);
    ctx.fillText('道具  '+(item?.name_zh_tw||'無'),x+16,y+142);
    const nature=catalog.natures.find(a=>a.slug===p.nature);
    ctx.fillText('性格  '+(nature?.name_zh_tw||'—'),x+16,y+165);
    const barY=y+193,barW=cardW-32;
    stats.forEach((st,j)=>{
     const yy=barY+j*31,base=display?.base_stats[st.key]||0,pt=p.statPoints[st.key]||0;
     const nat=catalog.natures.find(n=>n.slug===p.nature) as (CatalogEntry & {stat_up?:string;stat_down?:string})|undefined;
     const mult=nat?.stat_up===st.key?1.1:nat?.stat_down===st.key?0.9:1;
     const value=st.key==='hp'?base+pt+75:Math.floor((base+pt+20)*mult);
     // In hidden-SP mode, show only the species base stat and scale the bar from it.
     // Never render the post-investment calculated value in this mode.
     const barValue=hideSp?base:value;
     ctx.fillStyle='#9db4d5';ctx.font='18px system-ui';ctx.fillText(st.label+' '+base,x+16,yy+16);
     ctx.fillStyle='#243b5c';ctx.beginPath();ctx.roundRect(x+100,yy,barW-158,12,6);ctx.fill();
     ctx.fillStyle=['#32c77a','#e59b42','#4b9ee8','#d96caa','#8a79dc','#38c6d8'][j];ctx.beginPath();ctx.roundRect(x+100,yy,Math.max(2,(barW-158)*Math.min(1,barValue/255)),9,5);ctx.fill();
     if(!hideSp){ctx.fillStyle='#eaf1ff';ctx.textAlign='right';ctx.fillText(String(value),x+cardW-16,yy+16);ctx.textAlign='left';ctx.fillStyle='#8399b8';ctx.fillText('SP '+pt,x+100,yy+27);}
    });
    const moveY=barY+stats.length*31+(hideSp?12:24);
    p.moves.filter(Boolean).forEach((m,j)=>{
     const move=catalog.moves.find(v=>v.slug===m),yy=moveY+j*34;
     ctx.fillStyle=typeColors[move?.type||'']||'#526783';ctx.beginPath();ctx.roundRect(x+16,yy,cardW-32,22,7);ctx.fill();
     ctx.fillStyle='#fff';ctx.font='12px system-ui';ctx.font='18px system-ui';ctx.fillText((move?.name_zh_tw||m)+' · '+moveCategoryLabel(move?.category||'status'),x+25,yy+17);
    });
   }
   const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('圖片產生失敗。')),'image/png'));
   const url=URL.createObjectURL(blob);
   setExportPreviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url;});
   const file=new File([blob],(name.trim()||'pokemon-team')+'.png',{type:'image/png'});
   if(navigator.share&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name, text:'寶可夢隊伍配置'});}
   else{const a=document.createElement('a');a.href=url;a.download=file.name;a.click();}
   setNotice('已依目前編輯器中的六格隊伍資料產生圖片預覽。');
  }catch(e){setError(e instanceof Error?e.message:'匯出圖片失敗。');}
  finally{setExportBusy(false);}
 }
 async function handleSave() {
  if(!user)return;
  if(!name.trim()){setError('請輸入隊伍名稱。');return;}
  if(!filled){setError('至少加入一隻寶可夢才能保存。');return;}
  setBusy(true);setError('');setNotice('');
  try{
   // Mega preview affects calculations only. Save the base species/form and base ability,
   // while preserving the equipped Mega Stone as the held item.
   const cleanSets=sets.map(p=>{
    const selectedMega=catalog.mega_stones.find(m=>
     m.species_name_en===p.species &&
     (m.item_slug===p.item || m.mega_form_slug===p.form)
    );
    if(!selectedMega)return {...p,level:50 as const,teraType:undefined,evs:undefined,ivs:undefined};
    const baseForm=catalog.forms.find(f=>
     f.species_name_en===p.species &&
     f.team_selectable &&
     !megaFormSlugs.has(f.source_slug)
    )||catalog.forms.find(f=>
     f.species_name_en===p.species && !megaFormSlugs.has(f.source_slug)
    );
    const baseAbilities=baseForm?.ability_slugs||[];
    const ability=baseAbilities.includes(p.ability)?p.ability:(baseAbilities[0]||p.ability);
    return {
     ...p,
     form:baseForm?.source_slug||p.form,
     item:selectedMega.item_slug,
     ability,
     level:50 as const,
     teraType:undefined,
     evs:undefined,
     ivs:undefined,
    };
   });
   const data:TeamData={pokemon:cleanSets};
   const validation=validateTeam(data);
   const id=await saveTeam(user.id,{id:selectedId||undefined,name,description,isPublic,data});
   await refresh(id);
   setNotice(validation.length?'隊伍已保存，但目前有 '+validation.length+' 項規則需要修正。':'隊伍已保存，並建立新的隊伍版本。');
   if(validation.length)setError(validation.slice(0,5).join('／'));
  }catch(e){setError(e instanceof Error?e.message:'保存失敗。');}
  finally{setBusy(false);}
 }
 async function handleDelete() {
  if(!user||!selectedId||!window.confirm('確定刪除這支隊伍及其所有版本？'))return;
  setBusy(true);setError('');
  try{
   const {error}=await getDb().from('teams').delete().eq('id',selectedId).eq('owner_id',user.id);
   if(error)throw new Error(explainDbError(error));
   newTeam();await refresh();
  }catch(e){setError(e instanceof Error?e.message:'刪除失敗。');}
  finally{setBusy(false);}
 }
 async function handleImageOcr() {
  if(!imageFile)return;
  setOcrBusy(true);setOcrProgress(0);setError('');setNotice('');setOcrPreview(null);
  let worker:Awaited<ReturnType<typeof createWorker>>|undefined;
  let bitmap:ImageBitmap|undefined;
  try{
   bitmap=await createImageBitmap(imageFile);
   worker=await createWorker('eng+chi_tra',1,{logger:m=>{if(m.status==='recognizing text')setOcrProgress(Math.round(((ocrCardIndex.current+(m.progress||0))/6)*100));}});

   // Detect the six purple team cards from the screenshot itself.
   // No fixed screen coordinates: row/column occupancy is derived from purple pixels.
   const probe=document.createElement('canvas');
   const probeScale=Math.min(1,900/bitmap.width);
   probe.width=Math.max(1,Math.round(bitmap.width*probeScale));
   probe.height=Math.max(1,Math.round(bitmap.height*probeScale));
   const probeCtx=probe.getContext('2d',{willReadFrequently:true});
   if(!probeCtx)throw new Error('無法建立圖片定位畫布。');
   probeCtx.drawImage(bitmap,0,0,probe.width,probe.height);
   const image=probeCtx.getImageData(0,0,probe.width,probe.height);
   const {data,width,height}=image;
   const purple=(p:number)=>{
    const r=data[p],g=data[p+1],b=data[p+2];
    return r>55&&r<205&&g>40&&g<180&&b>85&&b<235&&b>r*1.12&&b>g*1.02;
   };
   const rowDensity=new Array(height).fill(0);
   for(let y=0;y<height;y++){
    let count=0;
    for(let x=0;x<width;x++)if(purple((y*width+x)*4))count++;
    rowDensity[y]=count/width;
   }
   const collectRuns=(values:number[],threshold:number,minGap:number,minLength:number)=>{
    const raw:{start:number;end:number}[]=[];
    let begin=-1;
    for(let i=0;i<values.length;i++){
     if(values[i]>=threshold){if(begin<0)begin=i;}
     else if(begin>=0){raw.push({start:begin,end:i-1});begin=-1;}
    }
    if(begin>=0)raw.push({start:begin,end:values.length-1});
    const merged:{start:number;end:number}[]=[];
    for(const run of raw){
     const last=merged[merged.length-1];
     if(last&&run.start-last.end-1<=minGap)last.end=run.end;
     else merged.push({...run});
    }
    return merged.filter(run=>run.end-run.start+1>=minLength);
   };
   const rowRuns=collectRuns(rowDensity,.18,Math.max(2,Math.round(height*.012)),Math.max(8,Math.round(height*.055)));
   if(rowRuns.length!==3)throw new Error('無法從圖片顏色穩定定位三排隊伍卡片。請使用完整的隊伍能力畫面截圖。');
   const regions:{x:number;y:number;w:number;h:number}[]=[];
   for(const band of rowRuns){
    const colDensity=new Array(width).fill(0);
    const bandHeight=band.end-band.start+1;
    for(let x=0;x<width;x++){
     let count=0;
     for(let y=band.start;y<=band.end;y++)if(purple((y*width+x)*4))count++;
     colDensity[x]=count/bandHeight;
    }
    const colRuns=collectRuns(colDensity,.20,Math.max(2,Math.round(width*.012)),Math.max(8,Math.round(width*.08)));
    if(colRuns.length!==2)throw new Error('無法從圖片顏色定位左右兩張隊伍卡片，請確認截圖完整且沒有遮擋。');
    for(const col of colRuns){
     const padX=Math.round((col.end-col.start+1)*.025);
     const padY=Math.round((band.end-band.start+1)*.06);
     const left=Math.max(0,col.start-padX),top=Math.max(0,band.start-padY);
     const right=Math.min(width-1,col.end+padX),bottom=Math.min(height-1,band.end+padY);
     regions.push({x:left/width,y:top/height,w:(right-left+1)/width,h:(bottom-top+1)/height});
    }
   }
   const blocks:string[]=[];
   // On the Champions card, Pokemon name, ability and held item are all in
   // the left half; all four moves are stacked in the right half.
   // Keep those two columns separate. Coordinates are card-relative.
   const passes=[
    {label:'寶可夢／特性／道具',x:.035,y:.02,w:.55,h:.96},
    {label:'四個招式',x:.59,y:.02,w:.38,h:.96},
   ];
   for(let i=0;i<regions.length;i++){
    ocrCardIndex.current=i;
    const r=regions[i];
    const passTexts:string[]=[];
    for(const pass of passes){
     const sx=r.x+pass.x*r.w, sy=r.y+pass.y*r.h, sw=pass.w*r.w, sh=pass.h*r.h;
     const canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(bitmap.width*sw*6));
     canvas.height=Math.max(1,Math.round(bitmap.height*sh*6));
     const ctx=canvas.getContext('2d',{willReadFrequently:true});
     if(!ctx)throw new Error('無法建立圖片處理畫布。');
     ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
     ctx.drawImage(bitmap,Math.round(bitmap.width*sx),Math.round(bitmap.height*sy),Math.round(bitmap.width*sw),Math.round(bitmap.height*sh),0,0,canvas.width,canvas.height);
     // Preserve the high-contrast lettering while suppressing the purple card background.
     const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
     const data=pixels.data;
     for(let p=0;p<data.length;p+=4){
      const luminance=.299*data[p]+.587*data[p+1]+.114*data[p+2];
      const ink=luminance>178?0:255;
      data[p]=ink;data[p+1]=ink;data[p+2]=ink;data[p+3]=255;
     }
     ctx.putImageData(pixels,0,0);
     const result=await worker.recognize(canvas);
     passTexts.push('['+pass.label+']\\n'+result.data.text.trim());
    }
    blocks.push('[隊伍位置 '+(i+1)+']\\n'+passTexts.join('\\n'));
    setOcrProgress(Math.round(((i+1)/6)*100));
   }
   setOcrText(blocks.join('\n\n'));
   setNotice('六個隊伍欄位已完成本機 OCR。每格分開辨識左側寶可夢／特性／道具與右側四招，使用 6 倍放大與文字對比處理；請檢查各位置文字。');
  }catch(e){setError(e instanceof Error?e.message:'圖片辨識失敗，請改用較清晰的截圖。');}
  finally{if(worker)await worker.terminate();bitmap?.close();setOcrBusy(false);}
 }
 function importOcrRecognized() {
  const blocks=ocrText.split(/(?=\[隊伍位置 \d+\])/).map(x=>x.trim()).filter(Boolean);
  const next:PokemonSet[]=Array.from({length:6},emptyPokemonSet);
  const similarity=(a:string,b:string)=>{
   const x=normalizeOcr(a),y=normalizeOcr(b);
   if(!x||!y)return 0;
   if(x===y)return 1;
   if(x.includes(y)||y.includes(x))return Math.min(x.length,y.length)/Math.max(x.length,y.length);
   const prev=Array.from({length:x.length+1},(_,i)=>i);
   let row=prev;
   for(let j=1;j<=y.length;j++){
    const cur=[j];
    for(let i=1;i<=x.length;i++)cur[i]=Math.min(cur[i-1]+1,row[i]+1,row[i-1]+(x[i-1]===y[j-1]?0:1));
    row=cur;
   }
   return 1-row[x.length]/Math.max(x.length,y.length);
  };
  const lines=(value:string)=>value.split(/\r?\n/).map(x=>x.replace(/^\s*[-•·|]+\s*/,'').trim()).filter(x=>normalizeOcr(x).length>=2);
  const scoreEntry=(entry:CatalogEntry,lineList:string[])=>Math.max(0,...lineList.flatMap(line=>[entry.name_zh_tw,entry.name_en,entry.slug].map(name=>similarity(line,name||''))));
  const rankEntries=(entries:CatalogEntry[],lineList:string[],minimum=.38)=>entries
   .map(entry=>({entry,score:scoreEntry(entry,lineList)}))
   .filter(x=>x.score>=minimum).sort((a,b)=>b.score-a.score);
  let found=0;
  const report:string[]=[];
  for(let i=0;i<6;i++){
   const rawBlock=blocks.find(x=>Number(x.match(/^\[隊伍位置\s+(\d+)\]/)?.[1])===i+1)||blocks[i];
   if(!rawBlock)continue;
   const block=rawBlock.replace(/^\[隊伍位置\s+\d+\]\s*/,'');
   const left=block.split('[四個招式]')[0]||'';
   const right=block.split('[四個招式]')[1]||'';
   const leftText=(left.split('[寶可夢／特性／道具]')[1]||left).replace(/\[.*?\]/g,' ');
   const abilityLines=lines(leftText);
   const moveLines=lines(right);
   const abilityCandidates=rankEntries(catalog.abilities,abilityLines,.42).slice(0,8);
   const itemCandidates=rankEntries(catalog.items,abilityLines,.48).slice(0,12);
   // Score each move against its own OCR line, retaining a wider candidate set
   // so noisy prefixes/suffixes do not crowd out the legally compatible move.
   const moveCandidates=moveLines.flatMap(line=>rankEntries(catalog.moves,[line],.38).slice(0,8))
    .filter((x,index,arr)=>arr.findIndex(y=>y.entry.slug===x.entry.slug)===index)
    .sort((a,b)=>b.score-a.score).slice(0,32);
   const moveFrequency=new Map<string,number>();
   for(const form of rosterForms){
    const legal=new Set(catalog.learnsets[form.source_slug]||[]);
    for(const move of legal)moveFrequency.set(move,(moveFrequency.get(move)||0)+1);
   }
   const rankedForms=rosterForms.map(form=>{
    const legalMoves=new Set(catalog.learnsets[form.source_slug]||[]);
    const abilityEvidence=abilityCandidates.filter(x=>form.ability_slugs.includes(x.entry.slug))
     .reduce((best,x)=>Math.max(best,x.score),0);
    const megaEvidence=itemCandidates.map(x=>{
     const stone=catalog.mega_stones.find(m=>m.item_slug===x.entry.slug);
     if(!stone)return 0;
     return stone.mega_form_slug===form.source_slug?x.score*7.5:
      (stone.species_name_en===form.species_name_en?x.score*4.5:0);
    }).reduce((a,b)=>Math.max(a,b),0);
    const legalEvidence=moveCandidates.filter(x=>legalMoves.has(x.entry.slug)&&x.score>=.43);
    const distinctLegalMoves=new Set(legalEvidence.map(x=>x.entry.slug)).size;
    const moveEvidence=legalEvidence.reduce((sum,x)=>{
     const frequency=moveFrequency.get(x.entry.slug)||rosterForms.length;
     const rarityBonus=1+Math.min(1.8,3/Math.max(1,frequency));
     return sum+x.score*rarityBonus;
    },0);
    const highConfidenceIllegal=moveCandidates.filter(x=>x.score>=.86&&!legalMoves.has(x.entry.slug)).length;
    const score=abilityEvidence*3.4+megaEvidence+moveEvidence*1.35-highConfidenceIllegal*.45;
    return {form,score,abilityEvidence,megaEvidence,distinctLegalMoves};
   }).sort((a,b)=>b.score-a.score);
   const top=rankedForms[0],second=rankedForms[1];
   if(!top||top.score<1.25){report.push('位置 '+(i+1)+'：證據不足');continue;}
   const margin=top.score-(second?.score||0);
   const supportedByMega=top.megaEvidence>=3.2;
   const supportedByAbility=top.abilityEvidence>=.68;
   const supportedByMoves=top.distinctLegalMoves>=2;
   // Strong ability + at least one independently legible legal move is a
   // high-value conjunction. Resolve uniqueness at species level so gender/
   // cosmetic forms do not create a false ambiguity.
   const comboSpecies=new Set(rankedForms
    .filter(x=>x.abilityEvidence>=.68&&x.distinctLegalMoves>=1)
    .map(x=>x.form.species_name_en));
   const supportedByAbilityMove=supportedByAbility&&top.distinctLegalMoves>=1&&comboSpecies.size===1;
   const confident=supportedByMega||supportedByAbilityMove||(supportedByMoves&&margin>=.65);
   if(!confident){report.push('位置 '+(i+1)+'：候選不唯一，待確認');continue;}
   const form=top.form;
   const parsed=normalizeSet({species:form.species_name_en,form:form.source_slug});
   const selectedAbility=abilityCandidates.filter(x=>form.ability_slugs.includes(x.entry.slug))
    .sort((a,b)=>b.score-a.score)[0]?.entry;
   parsed.ability=selectedAbility?.slug||'';
   const selectedItem=itemCandidates.filter(x=>{
    const mega=catalog.mega_stones.find(m=>m.item_slug===x.entry.slug);
    return !mega||mega.species_name_en===form.species_name_en;
   }).sort((a,b)=>b.score-a.score)[0]?.entry;
   parsed.item=selectedItem?.slug||'';
   const selectedMoves=moveCandidates.filter(x=>catalog.learnsets[form.source_slug]?.includes(x.entry.slug))
    .sort((a,b)=>b.score-a.score).slice(0,4).map(x=>x.entry.slug);
   parsed.moves=[...new Set(selectedMoves)];
   while(parsed.moves.length<4)parsed.moves.push('');
   next[i]=parsed;
   found++;
   report.push('位置 '+(i+1)+'：'+form.form_name_zh_tw+'（'+(supportedByMega?'超級石交叉驗證':supportedByAbilityMove?'特性＋招式唯一組合':supportedByAbility?'特性＋合法招式':'稀有合法招式組合')+'）');
  }
  if(!found){setError('目前沒有任何位置達到可靠確認門檻。請檢查 OCR 文字或手動選擇；系統不會為了填滿隊伍而猜測。');return;}
  setOcrPreview(next);
  setError('');
  setNotice('資料庫交叉驗證完成：確認 '+found+'/6 隻。'+report.join('；')+'。招式只匯入該形態資料庫列出的合法招式；未達門檻的位置保留空白。');
 }
 function confirmOcrImport() {
  if(!ocrPreview)return;
  setSets(ocrPreview);setActiveSlot(0);setShowImport(false);setImageFile(null);setOcrText('');setOcrPreview(null);
  setNotice('已匯入本機 OCR 辨識結果。請核對六隻寶可夢的道具、特性及招式後保存。');setError('');
 }
 function handleImport() {
  try{
   const parsed=parseShowdownTeam(importText);
   const next=parsed.pokemon.map(p=>normalizeSet(p));
   while(next.length<6)next.push(emptyPokemonSet());
   setSets(next.slice(0,6));setActiveSlot(0);setShowImport(false);setImportText('');
   setNotice('Showdown EV 已依 Champions 換算規則轉為 SP（4 EV = 首點，其後每 8 EV = 1 點）；請確認形態、特性與招式合法性。');
   setError('');
  }catch(e){setError(e instanceof Error?e.message:'匯入格式無法解析。');}
 }
 const abilityEntries=abilitySlugs.map(s=>catalog.abilities.find(x=>x.slug===s)).filter((x):x is CatalogEntry=>Boolean(x));
 const moveEntries=moveSlugs.map(s=>catalog.moves.find(x=>x.slug===s)).filter((x):x is CatalogEntry=>Boolean(x));
 const filteredMoves=moveEntries.filter(x=>(!moveQuery.trim()||[x.name_zh_tw,x.name_en,x.slug].join(' ').toLowerCase().includes(moveQuery.trim().toLowerCase()))&&(!selectedMoveTypes.length||selectedMoveTypes.includes(x.type||'')));
 const activeNature=catalog.natures.find(x=>x.slug===active.nature) as (CatalogEntry & {stat_up?:string;stat_down?:string})|undefined;
 const actualStat=(key:StatPointKey)=>{if(!battleForm)return '—';const base=battleForm.base_stats[key]||0,points=active.statPoints[key]||0;if(key==='hp')return base+points+75;const multiplier=activeNature?.stat_up===key?1.1:activeNature?.stat_down===key?0.9:1;return Math.floor((base+points+20)*multiplier);};
 const itemIsBerry=(x:CatalogEntry)=>/berry|樹果|果實/i.test([x.slug,x.name_en,x.name_zh_tw,x.category||''].join(' '));
 const filteredItems=catalog.items.filter(x=>{
  const mega=megaStoneSlugs.has(x.slug), berry=itemIsBerry(x);
  const categoryOk=itemCategory==='all'||(itemCategory==='mega'&&mega)||(itemCategory==='berry'&&berry)||(itemCategory==='held'&&!mega&&!berry);
  const queryOk=!itemQuery.trim()||[x.name_zh_tw,x.name_en,x.slug].join(' ').toLowerCase().includes(itemQuery.trim().toLowerCase());
  const compatible=!mega||compatibleMegaStones.some(m=>m.item_slug===x.slug);
  return categoryOk&&queryOk&&compatible;
 }).sort((a,b)=>Number(megaStoneSlugs.has(b.slug))-Number(megaStoneSlugs.has(a.slug))||a.name_zh_tw.localeCompare(b.name_zh_tw,'zh-Hant'));

 return <div className="teams-editor grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
  <aside className="h-fit rounded-2xl border border-white/10 bg-slate-900 p-4">
   <div className="flex items-center justify-between"><h2 className="font-bold text-white">我的隊伍</h2><button onClick={newTeam} className="rounded-lg border border-white/10 p-2 text-cyan-200 hover:border-cyan-300" title="新增隊伍"><Plus size={17}/></button></div>
    <div className="mt-4 space-y-2">
    {items.map(item=><button key={item.team.id} onClick={()=>selectTeam(item)} className={'w-full rounded-xl border p-3 text-left '+(selectedId===item.team.id?'border-cyan-300 bg-cyan-300/10':'border-white/10 bg-slate-950 hover:border-white/25')}>
     <span className="block truncate text-sm font-semibold text-white">{item.team.name}</span>
     <span className="mt-1 flex justify-between text-xs text-slate-500"><span>v{item.latest?.version??0} · {((item.latest?.team_data?.pokemon)||[]).filter(p=>p.species).length}/6</span><span>{item.team.is_public?'公開':'私人'}</span></span>
    </button>)}
    {!items.length&&<p className="rounded-xl border border-dashed border-white/15 p-4 text-sm text-slate-500">還沒有保存的隊伍。</p>}
   </div>
   <div className="mt-5 border-t border-white/10 pt-4"><h3 className="text-sm font-bold text-cyan-200">隊伍成員 · {filled}/6</h3>   <div className="mt-4 grid grid-cols-2 gap-2">
    {sets.map((p,i)=>{const form=catalog.forms.find(f=>f.source_slug===p.form);const mega=catalog.mega_stones.find(m=>m.item_slug===p.item&&m.species_name_en===p.species);const displayForm=mega?(catalog.forms.find(f=>f.source_slug===mega.mega_form_slug)||form):form;return <button key={i} onClick={()=>{setActiveSlot(i);setPokemonQuery('');setSelectedTypes([]);setSelectedAbilities([]);setShowPokemonPicker(true);}} className={'flex min-w-0 items-center gap-2 rounded-xl border px-2 py-2 text-left '+(activeSlot===i?'border-[#a83e3c] bg-[#f3e8df]':'border-[#d8d0bd] bg-white hover:border-[#a83e3c]')}>
     {form?<img src={(displayForm||form).sprite_url} alt="" className="h-10 w-10 shrink-0 object-contain"/>:<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#f1eee5] text-xl text-[#b7b1a5]">＋</span>}
     <span className="min-w-0 flex-1"><span className="block text-[10px] text-[#928b7e]">位置 {i+1}</span><strong className="block truncate text-xs text-[#292d34]">{displayForm?.form_name_zh_tw||'空欄'}</strong>{form&&<span className="mt-1 flex flex-wrap gap-1">{[(displayForm||form).type_1,(displayForm||form).type_2].filter(Boolean).map(t=><span key={t} className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-1.5 py-0.5 text-[9px] text-white"><TeraTypeIcon type={t||''} size={14}/>{typeLabel(t||'')}</span>)}</span>}</span>
    </button>})}
   </div></div>
  </aside>

  <section className="min-w-0 rounded-2xl border border-white/10 bg-slate-900 p-5">
   <div className="flex flex-wrap items-start justify-between gap-3">
    <div><p className="text-xs tracking-widest text-cyan-300">REGULATION {catalog.metadata.regulation} · {catalog.metadata.data_version}</p><h1 className="mt-1 text-xl font-bold text-white">隊伍編輯器</h1></div>
    <button onClick={()=>setShowImport(x=>!x)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:border-cyan-300"><Upload size={15}/> 隊伍匯入</button>
    <button type="button" onClick={()=>{setExportPreviewUrl('');setShowExport(true);setExportMode('image');}} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:border-cyan-300"><Share2 size={15}/> 匯出隊伍</button>
   </div>
   {showImport&&<div className="mt-4 space-y-4 rounded-xl border border-cyan-300/30 bg-slate-950 p-4">
    <div><h3 className="text-sm font-bold text-cyan-200">圖片辨識（免費 OCR）</h3><p className="mb-2 mt-1 text-xs text-slate-400">支援 Champions、Showdown、Pikalytics 等隊伍截圖。圖片會在你的瀏覽器本機辨識，不會呼叫付費 AI API。免費本機辨識：將 Champions 雙欄三列隊伍畫面切成六格，逐格放大後使用 Tesseract OCR 讀取中英文文字，再比對網站資料庫中的寶可夢、道具、特性及招式。不使用付費 API；其他版型可能需要調整裁切範圍。</p><div className="flex flex-wrap items-center gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-200 hover:border-cyan-300"><ImagePlus size={15}/> 選擇隊伍截圖<input type="file" accept="image/*" className="hidden" onChange={e=>{setImageFile(e.target.files?.[0]||null);setOcrText('');}}/></label><span className="min-w-0 truncate text-xs text-slate-400">{imageFile?.name||'尚未選擇圖片'}</span><button type="button" disabled={!imageFile||ocrBusy} onClick={handleImageOcr} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-40"><ScanSearch size={15}/>{ocrBusy?`辨識中 ${ocrProgress}%`:'開始辨識'}</button></div>{ocrText&&<><label className="mt-3 block text-xs text-slate-400">OCR 辨識文字（可手動修正）<textarea value={ocrText} onChange={e=>setOcrText(e.target.value)} rows={6} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 p-3 font-mono text-xs text-white"/></label><div className="mt-2 flex justify-end"><button type="button" onClick={importOcrRecognized} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950">從文字辨識寶可夢</button></div></>}{ocrPreview&&<div className="mt-3 rounded-lg border border-cyan-300/20 bg-slate-900 p-3"><p className="text-xs font-bold text-cyan-200">匯入預覽 · {ocrPreview.filter(p=>p.species).length}/6</p><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{ocrPreview.map((p,i)=>{const f=catalog.forms.find(x=>x.source_slug===p.form);return <div key={i} className="rounded-md border border-white/10 bg-slate-950 p-2 text-xs"><span className="text-slate-500">位置 {i+1}</span><strong className="mt-1 block text-white">{f?.form_name_zh_tw||'空欄'}</strong><span className="text-slate-400">{p.species}</span>{p.ability&&<span className="mt-1 block text-cyan-200">特性：{catalog.abilities.find(x=>x.slug===p.ability)?.name_zh_tw||p.ability}</span>}{p.item&&<span className="block text-amber-200">道具：{catalog.items.find(x=>x.slug===p.item)?.name_zh_tw||p.item}</span>}{p.moves.filter(Boolean).map(m=><span key={m} className="block text-slate-300">招式：{catalog.moves.find(x=>x.slug===m)?.name_zh_tw||m}</span>)}</div>;})}</div><div className="mt-3 flex justify-end gap-2"><button type="button" onClick={()=>setOcrPreview(null)} className="rounded-lg px-3 py-2 text-xs text-slate-400">取消預覽</button><button type="button" onClick={confirmOcrImport} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950">確認匯入隊伍</button></div></div>}</div>
    <div className="border-t border-white/10 pt-3"><h3 className="mb-2 text-sm font-bold text-cyan-200">Showdown 文字匯入</h3><p className="mb-2 text-xs text-slate-400">貼上 Pokémon Showdown 隊伍文字。EV 會依 Champions 等級 50 的換算規則轉為 SP：前 4 EV = 1 SP，其後每 8 EV = 1 SP（252 EV = 32 SP）。固定等級 50；IV 與太晶欄位不匯入。</p>
    <textarea value={importText} onChange={e=>setImportText(e.target.value)} rows={7} className="w-full rounded-lg border border-white/10 bg-slate-900 p-3 font-mono text-xs text-white outline-none focus:border-cyan-300"/>
    <div className="mt-2 flex justify-end gap-2"><button onClick={()=>setShowImport(false)} className="rounded-lg px-3 py-2 text-sm text-slate-400">取消</button><button onClick={handleImport} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950">匯入文字隊伍</button></div></div>
   </div>}

   <div className="mt-5 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
    <label className="text-sm text-slate-400">隊伍名稱<input value={name} onChange={e=>setName(e.target.value)} maxLength={60} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
    <label className="text-sm text-slate-400">隊伍描述<input value={description} onChange={e=>setDescription(e.target.value)} maxLength={160} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
    <label className="flex items-end gap-2 pb-2 text-sm text-slate-300"><input type="checkbox" checked={isPublic} onChange={e=>setIsPublic(e.target.checked)}/> 公開隊伍</label>
   </div>

   <div className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
    <div className="order-2 min-w-0 space-y-4">     <div className="rounded-xl border border-white/10 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-cyan-200">訓練點數</h3><strong className={pointTotal>66?'text-rose-300':'text-cyan-100'}>{pointTotal} / 66</strong></div>
      <p className="mt-1 text-xs text-slate-500">寶可夢冠軍制：每隻最多 66 點，每項能力最多 32 點。沒有 IV、EV 或太晶欄位。</p>
      <div className="mt-4 space-y-3">
       <div className="grid grid-cols-[38px_30px_minmax(0,1fr)_58px_52px] items-center gap-2 px-1 text-[10px] font-semibold text-slate-500"><span>能力</span><span>種族</span><span>訓練點數</span><span className="text-center">SP</span><span className="text-right">實數</span></div>
       {stats.map(s=><div key={s.key} className="grid grid-cols-[38px_30px_minmax(0,1fr)_58px_52px] items-center gap-2">
        <span className="text-xs font-bold text-slate-300">{s.label}</span><strong className="text-xs tabular-nums text-amber-200">{battleForm?.base_stats[s.key]??'—'}</strong>
        <input aria-label={s.label+' 訓練點數'} type="range" min="0" max="32" step="1" value={active.statPoints[s.key]} onChange={e=>updateStat(s.key,Number(e.target.value))} className="champions-range" style={{'--range-fill':(active.statPoints[s.key]/32*100)+'%'} as React.CSSProperties}/>
        <input type="number" min="0" max="32" aria-label={s.label+' SP'} value={active.statPoints[s.key]} onChange={e=>updateStat(s.key,Number(e.target.value))} className="box-border min-w-0 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-1.5 text-center text-sm tabular-nums text-white [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"/>
        <strong className="text-right text-sm tabular-nums text-cyan-200">{actualStat(s.key)}</strong>
       </div>)}
      </div>
     </div></div>
    <div className="order-1 min-w-0 space-y-4">     <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
       <span className="text-sm font-semibold text-[#5e5a52]">寶可夢選擇 · M-D 合法名單</span>
       <button type="button" onClick={()=>{setPokemonQuery('');setSelectedTypes([]);setSelectedAbilities([]);setShowPokemonPicker(true);}} className="mt-1.5 flex w-full items-center gap-3 rounded-xl border border-[#d8d0bd] bg-white p-3 text-left hover:border-[#a83e3c]">
        {activeForm?<><img src={(battleForm||activeForm).sprite_url} alt="" className="h-16 w-16 object-contain"/><span className="min-w-0 flex-1"><strong className="block text-base text-[#292d34]">{(battleForm||activeForm).form_name_zh_tw}</strong><span className="text-xs text-[#817b70]">No. {String(activeForm.national_dex).padStart(3,'0')} · {activeForm.species_name_en}{isMegaActive?' · Mega':''}</span><span className="mt-1 flex gap-1">{[(battleForm||activeForm).type_1,(battleForm||activeForm).type_2].filter(Boolean).map(t=><span key={t} className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white"><TeraTypeIcon type={t||''} size={16}/>{typeLabel(t||'')}</span>)}</span></span></>:<span className="flex-1 text-sm text-[#817b70]">搜尋寶可夢、依屬性篩選，或直接選擇形態…</span>}
        <span className="rounded-lg bg-[#a83e3c] px-3 py-2 text-xs font-bold text-white">選擇</span>
       </button>
      </div>
      
      <label className="text-sm text-slate-400">等級<input value="50（固定）" readOnly className="mt-1.5 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2.5 text-slate-500"/></label>
      {compatibleMegaStones.length>0&&<div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300/25 bg-amber-300/5 px-3 py-2.5 sm:col-span-2">
       <span className="min-w-0"><strong className="block text-sm text-amber-200">超級進化</strong><span className="block text-xs text-slate-400">{isMegaActive?'目前使用超級形態能力值':'目前使用一般形態能力值'}</span></span>
       <button type="button" role="switch" aria-checked={isMegaActive} onClick={()=>toggleMega(!isMegaActive)} className={'relative h-7 w-12 shrink-0 rounded-full transition '+(isMegaActive?'bg-amber-400':'bg-slate-700')}>
        <span className={'absolute top-1 h-5 w-5 rounded-full bg-white shadow transition '+(isMegaActive?'left-6':'left-1')}/>
       </button>
      </div>}
      {compatibleMegaStones.length>1&&<label className="text-sm text-slate-400 sm:col-span-2">超級進化形態
       <select value={activeMegaStone?.item_slug||compatibleMegaStones[0].item_slug} onChange={e=>toggleMega(true,e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white">{compatibleMegaStones.map(x=><option key={x.item_slug} value={x.item_slug}>{catalog.forms.find(f=>f.source_slug===x.mega_form_slug)?.form_name_zh_tw||x.mega_form_slug}</option>)}</select>
      </label>}
      <div className="text-sm text-slate-400">持有道具
       <button type="button" onClick={()=>{setItemQuery('');setItemCategory('all');setShowItemPicker(true);}} className="mt-1.5 flex min-h-[58px] w-full items-center gap-3 rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-left hover:border-cyan-300">
        {active.item? <><img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${active.item}.png`} alt="" className="h-9 w-9 object-contain" onError={e=>{e.currentTarget.style.visibility='hidden';}}/><span className="min-w-0 flex-1"><strong className="block text-sm text-white">{catalog.items.find(x=>x.slug===active.item)?.name_zh_tw}</strong><span className="block truncate text-[10px] text-slate-400">{catalog.items.find(x=>x.slug===active.item)?.name_en}</span></span></>:<span className="flex-1 text-sm text-slate-400">選擇攜帶道具或超級石…</span>}
        <span className="rounded-md bg-rose-500 px-3 py-2 text-xs font-bold text-white">選擇</span>
       </button>
       {active.item&&<span className="mt-1 block text-xs text-[#817b70]">{catalog.items.find(x=>x.slug===active.item)?.description}</span>}
      </div>
      <label className="text-sm text-slate-400">特性{isMegaActive&&<span className="ml-2 rounded-md bg-amber-400/15 px-2 py-0.5 text-xs text-amber-200">Mega 特性</span>}
       <select value={active.ability} onChange={e=>updateSlot('ability',e.target.value)} disabled={!activeForm} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white disabled:opacity-50"><option value="">選擇特性</option>{abilityEntries.map(x=><option key={x.slug} value={x.slug}>{x.name_zh_tw} · {x.name_en}</option>)}</select>
       {active.ability&&<span className="mt-1 block text-xs text-[#817b70]">{catalog.abilities.find(x=>x.slug===active.ability)?.description}</span>}
      </label>
      <label className="text-sm text-slate-400">性格
       <select value={active.nature} onChange={e=>updateSlot('nature',e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#d8d0bd] bg-white px-3 py-2.5 text-[#292d34]">{catalog.natures.map(x=><option key={x.slug} value={x.slug}>{x.name_zh_tw} · {x.name_en}（{natureEffect(x as CatalogEntry & {stat_up?:string;stat_down?:string})}）</option>)}</select>
       <span className="mt-1 block text-xs text-[#817b70]">性格效果：{natureEffect(catalog.natures.find(x=>x.slug===active.nature) as CatalogEntry & {stat_up?:string;stat_down?:string})}</span>
      </label>
     </div>
     <div className="rounded-xl border border-white/10 bg-slate-950/70 p-4">
      <h3 className="font-bold text-cyan-200">招式（最多四招）</h3>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">{[0,1,2,3].map(i=>{const chosen=moveEntries.find(x=>x.slug===active.moves[i]);return <div key={i} className="rounded-xl border border-white/15 bg-slate-900 p-3 text-xs text-slate-300">招式 {i+1}
       <button type="button" disabled={!activeForm} onClick={()=>{setMovePickerSlot(i);setMoveQuery('');setSelectedMoveTypes([]);setShowMovePicker(true);}} className="mt-1.5 flex min-h-[46px] w-full items-center gap-2 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-left disabled:opacity-50">
        {chosen?<><span className="min-w-0 flex-1 truncate text-sm font-black move-outline" style={{'--move-color':typeColors[chosen.type||'']||'#fff'} as React.CSSProperties}>{chosen.name_zh_tw} <span className="text-[10px]">{chosen.name_en}</span></span><span className="rounded-full px-2 py-1 text-[10px] font-bold text-white" style={{background:typeColors[chosen.type||'']||'#777'}}>{typeLabel(chosen.type||'')}</span></>:<span className="flex-1 text-sm text-slate-500">選擇招式…</span>}
        <span className="text-[10px] text-cyan-200">挑選</span>
       </button>
       {chosen&&<div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="rounded-full bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200">{moveCategoryLabel(chosen.category||'status')}</span><span className="text-[10px] text-slate-300">威力 {chosen.power??'—'} · 命中 {chosen.accuracy??'—'} · PP {chosen.pp??'—'}</span></div>}
      </div>})}</div>
      {!activeForm&&<p className="mt-2 text-xs text-slate-500">先選擇寶可夢形態，才會顯示該形態的合法招式與特性。</p>}
     </div>
<div className="rounded-xl border border-white/10 bg-slate-950/70 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="text-slate-400">隊伍已填寫</span><strong className="text-white">{filled} / 6</strong><span className="text-slate-400">重複道具</span><strong className={duplicateItems.length?'text-rose-300':'text-emerald-300'}>{duplicateItems.length?'有':'無'}</strong></div>{duplicateItems.length>0&&<p className="mt-1 text-xs text-rose-300">道具不可重複：{[...new Set(duplicateItems)].map(x=>catalog.items.find(i=>i.slug===x)?.name_zh_tw||x).join('、')}</p>}{current?.latest&&<p className="mt-2 text-xs text-slate-500">目前選擇：版本 {current.latest.version} · {new Date(current.latest.created_at).toLocaleString('zh-TW')}</p>}</div>
    </div>


   </div>

   {error&&<p className="mt-4 rounded-lg border border-rose-400/25 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
   {notice&&<p className="mt-4 rounded-lg border border-cyan-300/25 bg-cyan-300/10 p-3 text-sm text-cyan-100">{notice}</p>}
   <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-white/10 pt-5">
    {selectedId?<button onClick={handleDelete} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-rose-400/25 px-4 py-2.5 text-sm text-rose-300 hover:bg-rose-400/10"><Trash2 size={16}/> 刪除隊伍</button>:<span className="text-xs text-slate-500">新增隊伍後可保存多個版本</span>}
    <button onClick={handleSave} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-200 disabled:opacity-50"><Save size={16}/> {busy?'保存中…':'保存隊伍版本'}</button>
   </div>
  </section>

  {showExport&&<div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#020817]/85 p-3 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)setShowExport(false);}}>
   <section className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white shadow-2xl">
    <header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-cyan-300">TEAM EXPORT</p><h3 className="text-lg font-black">匯出隊伍</h3></div><button type="button" onClick={()=>setShowExport(false)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><X size={20}/></button></header>
    <div className="flex gap-2 border-b border-white/10 p-3"><button type="button" onClick={()=>setExportMode('text')} className={'flex-1 rounded-xl border px-4 py-3 font-bold '+(exportMode==='text'?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/15 text-slate-300')}>文字</button><button type="button" onClick={()=>setExportMode('image')} className={'flex-1 rounded-xl border px-4 py-3 font-bold '+(exportMode==='image'?'border-rose-400 bg-rose-500 text-white':'border-white/15 text-slate-300')}>圖片</button></div>
    {exportMode==='image'?<div className="min-h-0 overflow-y-auto p-4">
     <p className="text-sm text-slate-300">將整隊六隻寶可夢排成一張圖片，可下載或使用手機分享功能。</p>
     <div className="mt-3 rounded-xl border border-cyan-300/20 bg-slate-950/70 p-3">
      <label className="mb-2 block text-xs font-bold text-cyan-200">選擇要匯出的已保存隊伍</label>
      <select value={selectedId||''} onChange={e=>{const item=items.find(x=>x.team.id===e.target.value);if(item){selectTeam(item);setExportPreviewUrl('');}}} className="w-full rounded-lg border border-white/15 bg-[#10213d] px-3 py-3 text-sm text-white outline-none focus:border-cyan-300">
       <option value="">目前編輯中的隊伍（尚未選擇已保存隊伍）</option>
       {items.map(item=><option key={item.team.id} value={item.team.id}>{item.team.name} · v{item.latest?.version??0} · {((item.latest?.team_data?.pokemon)||[]).filter(p=>p.species).length}/6</option>)}
      </select>
      <p className="mt-2 text-[11px] leading-5 text-slate-400">選擇後會直接載入該隊伍最新保存版本，圖片與文字匯出都會使用這份資料。</p>
     </div>
     <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={()=>setExportLayout('portrait')} className={'rounded-full border px-4 py-2 text-sm font-bold '+(exportLayout==='portrait'?'border-rose-400 bg-rose-500 text-white':'border-white/15 text-slate-300')}>直式 2×3</button><button type="button" onClick={()=>setExportLayout('landscape')} className={'rounded-full border px-4 py-2 text-sm font-bold '+(exportLayout==='landscape'?'border-rose-400 bg-rose-500 text-white':'border-white/15 text-slate-300')}>橫式 3×2</button></div>
     <label className="mt-4 flex items-center gap-3 text-sm text-slate-200"><input type="checkbox" checked={hideSp} onChange={e=>setHideSp(e.target.checked)} className="h-5 w-5 accent-cyan-300"/> 隱藏 SP 分配</label>
     <p className="mt-2 text-xs leading-5 text-slate-400">匯出內容直接讀取目前選取隊伍的六個編輯欄位。PNG 以 2 倍解析度輸出（橫式 3200×3800、直式 2000×4800），文字與能力條更清晰。上傳 Discord 建議直接附加下載的 PNG 原檔，避免截圖或轉存壓縮。</p>
     <div className="mt-3 rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">目前隊伍：<strong className="text-cyan-200">{name||'未命名隊伍'}</strong> · 已設定 {filled}/6 隻{selectedId?' · 已載入保存隊伍':' · 尚未保存'}</div>
     {exportPreviewUrl&&<div className="mt-4 overflow-hidden rounded-xl border border-cyan-300/20 bg-slate-950 p-2"><p className="mb-2 text-xs font-bold text-cyan-200">圖片預覽</p><img src={exportPreviewUrl} alt="目前隊伍匯出預覽" className="mx-auto block max-h-[52vh] w-full rounded-lg object-contain"/></div>}
     <button type="button" disabled={filled===0||exportBusy} onClick={exportTeamImage} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-3 font-bold text-white disabled:opacity-40"><Share2 size={18}/>{exportBusy?'正在產生圖片…':exportPreviewUrl?'重新產生並分享／下載':'產生隊伍預覽並分享／下載'}</button>
    </div>:<div className="min-h-0 overflow-y-auto p-4"><p className="mb-3 text-sm text-slate-300">匯出可複製的文字配置，包含寶可夢、特性、道具、性格、SP 與招式。</p><textarea readOnly value={buildTeamText()} rows={12} className="w-full rounded-xl border border-white/10 bg-slate-950 p-3 text-sm text-white"/><button type="button" onClick={()=>{void navigator.clipboard.writeText(buildTeamText()).then(()=>setNotice('隊伍文字已複製。')).catch(()=>setError('複製失敗，請長按文字自行複製。'));}} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 font-bold text-slate-950"><Copy size={18}/> 複製文字</button></div>}
   </section>
  </div>}
  {showMovePicker&&<div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#020817]/85 p-3 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)setShowMovePicker(false);}}>
   <section className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white shadow-2xl">
    <header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-cyan-300">MOVE SELECTOR</p><h3 className="text-lg font-black">選擇招式 · 第 {movePickerSlot+1} 招</h3></div><button onClick={()=>setShowMovePicker(false)} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/10">關閉 ✕</button></header>
    <div className="border-b border-white/10 p-3"><input autoFocus value={moveQuery} onChange={e=>setMoveQuery(e.target.value)} placeholder="搜尋招式中文、英文名稱…" className="w-full rounded-xl border border-white/15 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-300"/><div className="mt-3"><div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-300">招式屬性篩選</span><button type="button" onClick={()=>setSelectedMoveTypes([])} className="text-xs text-cyan-200">清除</button></div><div className="flex flex-wrap gap-1.5">{Object.entries(typeLabels).map(([key,label])=><button key={key} type="button" onClick={()=>setSelectedMoveTypes(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key])} className={"inline-flex items-center gap-1 rounded-md border-2 border-white/70 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-md "+(selectedMoveTypes.includes(key)?"ring-2 ring-white ring-offset-1 ring-offset-slate-950":"")} style={{background:typeColors[key]||'#64748b'}}><TeraTypeIcon type={key} size={16}/>{label}</button>)}</div></div><p className="mt-2 text-xs text-slate-400">符合條件：{filteredMoves.length} 招 · 已依寶可夢形態可學招式篩選{selectedMoveTypes.length?" · "+selectedMoveTypes.map(typeLabel).join("／"):""}</p></div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3"><div className="grid gap-2 sm:grid-cols-2">{filteredMoves.map(x=><button key={x.slug} onClick={()=>{updateMove(movePickerSlot,x.slug);setShowMovePicker(false);}} className="rounded-xl border-2 border-white/90 bg-slate-900 p-3 text-left shadow-[0_0_0_1px_rgba(255,255,255,0.22),inset_0_0_0_1px_rgba(255,255,255,0.08)] transition hover:border-cyan-200 hover:bg-slate-800 hover:shadow-[0_0_0_2px_rgba(103,232,249,0.35)]">
     <div className="flex items-start justify-between gap-2"><span className="move-outline text-base font-black" style={{'--move-color':typeColors[x.type||'']||'#fff'} as React.CSSProperties}>{x.name_zh_tw}</span><span className="inline-flex shrink-0 items-center gap-1 rounded-md border-2 border-slate-950 px-2 py-1 text-[10px] font-extrabold text-white shadow" style={{background:typeColors[x.type||'']||'#64748b'}}><TeraTypeIcon type={x.type||'normal'} size={15}/>{typeLabel(x.type||'')}</span></div>
     <p className="mt-0.5 text-[10px] text-slate-400">{x.name_en}</p><div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200">{moveCategoryLabel(x.category||'status')}</span><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200">威力 {x.power??'—'}</span><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200">命中 {x.accuracy??'—'}</span><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200">PP {x.pp??'—'}</span></div>{x.description&&<p className="mt-2 line-clamp-2 text-[10px] leading-4 text-slate-400">{x.description}</p>}
    </button>)}</div>{filteredMoves.length===0&&<p className="p-8 text-center text-sm text-slate-400">找不到符合的招式。</p>}</div>
   </section>
  </div>}
  {showItemPicker&&<div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#020817]/85 p-3 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)setShowItemPicker(false);}}>
   <section className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white shadow-2xl">
    <header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-cyan-300">ITEM SELECTOR</p><h3 className="text-lg font-black">選擇持有道具</h3></div><button onClick={()=>setShowItemPicker(false)} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/10">關閉 ✕</button></header>
    <div className="space-y-3 border-b border-white/10 p-3"><input autoFocus value={itemQuery} onChange={e=>setItemQuery(e.target.value)} placeholder="搜尋道具中文、英文名稱…" className="w-full rounded-xl border border-white/15 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-300"/>
     <div className="flex flex-wrap gap-2">{[['all','全部'],['mega','超級石'],['held','攜帶道具'],['berry','樹果']].map(([key,label])=><button key={key} onClick={()=>setItemCategory(key as typeof itemCategory)} className={'rounded-full border px-3 py-2 text-xs font-bold '+(itemCategory===key?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/15 bg-slate-900 text-slate-300')}>{label}</button>)}</div>
     <p className="text-xs text-slate-400">符合條件：{filteredItems.length} 件。超級石固定優先排列；只顯示目前寶可夢可使用的超級石。</p>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3"><div className="grid gap-2 lg:grid-cols-2">
     <button onClick={()=>{updateItem('');setShowItemPicker(false);}} className="flex items-center gap-3 rounded-xl border border-dashed border-white/20 bg-slate-900 p-3 text-left hover:border-cyan-300"><span className="flex h-12 w-12 items-center justify-center text-xl">－</span><span className="text-sm font-bold">不攜帶道具</span></button>
     {filteredItems.map(x=><button key={x.slug} onClick={()=>{updateItem(x.slug);setShowItemPicker(false);}} className={'grid min-w-0 grid-cols-[44px_minmax(100px,.85fr)_minmax(0,1.15fr)] items-center gap-2 rounded-xl border bg-slate-900 p-3 text-left hover:border-cyan-300 '+(active.item===x.slug?'border-cyan-300':'border-white/10')}>
      <img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${x.slug}.png`} alt="" loading="lazy" className="h-11 w-11 shrink-0 object-contain" onError={e=>{e.currentTarget.style.visibility='hidden';}}/>
      <span className="min-w-0"><strong className="block truncate text-sm text-white">{x.name_zh_tw}</strong><span className="block truncate text-[10px] text-slate-400">{x.name_en}</span><span className="mt-1 inline-block rounded-md bg-slate-800 px-2 py-0.5 text-[9px] text-cyan-200">{megaStoneSlugs.has(x.slug)?'超級石':itemIsBerry(x)?'樹果':'攜帶道具'}</span></span>
      <span className="min-w-0 border-l border-white/10 pl-2 text-[10px] leading-4 text-slate-300">{x.description||'目前道具資料未提供效果說明。'}</span>
     </button>)}
    </div>{filteredItems.length===0&&<p className="p-8 text-center text-sm text-slate-400">找不到符合的道具。</p>}</div>
   </section>
  </div>}
  {showPokemonPicker&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#07101f]/80 p-2 backdrop-blur-sm sm:p-3" onMouseDown={e=>{if(e.target===e.currentTarget)setShowPokemonPicker(false);}}>
   <section className="pokemon-picker flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-full max-w-5xl flex-col overflow-y-auto rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white shadow-2xl sm:h-[85vh] sm:max-h-[90vh] sm:overflow-hidden">
    <header className="flex shrink-0 items-center justify-between border-b border-[#ded7c8] px-4 py-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-[#a83e3c]">POKÉMON SELECTOR / REGULATION M-D</p><h3 className="text-lg font-black">選擇寶可夢</h3></div><button onClick={()=>setShowPokemonPicker(false)} className="rounded-lg px-3 py-2 text-sm text-[#665f54] hover:bg-[#ebe5d8]">關閉 ✕</button></header>
    <div className="shrink-0 space-y-3 border-b border-[#ded7c8] p-4">
     <input autoFocus value={pokemonQuery} onChange={e=>setPokemonQuery(e.target.value)} placeholder="搜尋中文名稱、英文名稱、圖鑑編號或形態…" className="w-full rounded-xl border border-[#d8d0bd] bg-white px-4 py-3 text-sm outline-none focus:border-[#a83e3c]"/>
     <div><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-[#665f54]">屬性篩選（可複選；同時選地面＋龍會篩出烈咬陸鯊）</span><button onClick={()=>setSelectedTypes([])} className="text-xs text-[#a83e3c]">清除篩選</button></div>
      <div className="flex flex-wrap gap-1.5">{Object.entries(typeLabels).map(([key,label])=><button key={key} onClick={()=>setSelectedTypes(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key])} className={'inline-flex items-center gap-1.5 rounded-lg border-2 border-slate-950 px-3 py-1.5 text-xs font-extrabold text-white shadow-md transition '+(selectedTypes.includes(key)?'ring-2 ring-white ring-offset-1 ring-offset-slate-950':'') } style={{background:typeColors[key]||'#64748b'}}><TeraTypeIcon type={key} size={18}/>{label}</button>)}</div>
     </div>
     <div className="space-y-2"><div className="flex items-center justify-between text-xs text-[#817b70]"><span>符合條件：{filteredForms.length} 隻（包含所有可用 MEGA 形態）</span><span>{selectedTypes.length?selectedTypes.map(typeLabel).join(' + '):'全部屬性'}</span></div><label className="block text-xs font-bold text-[#665f54]">特性篩選（依所選形態的實際特性）<select value={selectedAbilities[0]||''} onChange={e=>setSelectedAbilities(e.target.value?[e.target.value]:[])} className="mt-1 w-full rounded-lg border border-[#d8d0bd] bg-white px-3 py-2 text-sm text-[#292d34]"><option value="">全部特性</option>{abilityFilterOptions.map(a=><option key={a.slug} value={a.slug}>{a.name_zh_tw} · {a.name_en}</option>)}</select></label></div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3 max-sm:flex-none max-sm:overflow-visible"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filteredForms.map(f=><button key={f.source_slug} onClick={()=>{chooseForm(f.source_slug);setShowPokemonPicker(false);}} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#ded7c8] bg-white p-3 text-left hover:border-[#a83e3c] hover:bg-[#fffaf2]">
      <img src={f.sprite_url} alt={f.form_name_zh_tw} loading="lazy" className="h-16 w-16 shrink-0 object-contain"/>
      <span className="min-w-0 flex-1"><span className="block text-[10px] text-[#928b7e]">No. {String(f.national_dex).padStart(3,'0')}</span><strong className="block truncate text-sm text-[#292d34]">{f.form_name_zh_tw}</strong><span className="block truncate text-[10px] text-[#817b70]">{f.species_name_en}</span><span className="mt-1 flex flex-wrap gap-1">{[f.type_1,f.type_2].filter(Boolean).map(t=><span key={t} className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-white" style={{background:typeColors[t||'']||'#777'}}>{typeLabel(t||'')}</span>)}</span></span>
     </button>)}</div>{filteredForms.length===0&&<p className="p-8 text-center text-sm text-[#817b70]">沒有符合條件的寶可夢，請調整搜尋或屬性。</p>}</div>
   </section>
  </div>}
 </div>;
}
