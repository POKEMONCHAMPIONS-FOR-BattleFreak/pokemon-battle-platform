import { useEffect, useMemo, useState } from 'react';
import championsCatalog from '../data/champions-md-catalog.json';
import { Medal, Swords, Users, Trophy, RefreshCw } from 'lucide-react';
import { explainDbError, getDb } from '../lib/db';
import { useAuth } from '../components/AuthProvider';

type Source='public_online'|'official';
type BattleFormat='single'|'double';
type RankScope='all'|'high'|'tournament';
type RankedTeam={rank:number;rating_value:number;team:{id:string;pokemon:string;form:string;item:string;type1:string;type2:string;terastal:string}[]};
type RankedTeamsData={season:string;season_number:number;rule:string;teams:RankedTeam[];updated_at:string};
type ExternalSnapshot={id:string;period_start:string;period_end:string;tournament_count:number;team_count:number;battle_count:number;imported_at:string;battle_format:BattleFormat;rank_scope:RankScope;season:string};
type UsageRow={id:string;snapshot_id:string;pokemon_slug:string;pokemon_name_zh:string;pokemon_name_en:string|null;teams_used:number;usage_rate:number;usage_rank:number|null;common_items:unknown[];common_abilities:unknown[];common_moves:unknown[];common_partners:unknown[]};
type ExternalEvent={id:string;name:string;event_date:string;player_count:number;team_count:number;source_url:string|null};
type LocalStatCard={label:string;value:string|number;hint:string;icon:typeof Users};
export function Statistics() {
 const { user } = useAuth();
 const [source,setSource]=useState<Source>('public_online');
 const [battleFormat,setBattleFormat]=useState<BattleFormat>('double');
 const [rankScope,setRankScope]=useState<RankScope>('tournament');
 const [seasonFilter,setSeasonFilter]=useState('all');
 const [tab,setTab]=useState<'usage'|'trends'|'events'|'local'|'topteams'>('usage');
 const [snapshots,setSnapshots]=useState<ExternalSnapshot[]>([]);
 const [usage,setUsage]=useState<UsageRow[]>([]);
 const [events,setEvents]=useState<ExternalEvent[]>([]);
 const [cards,setCards]=useState<LocalStatCard[]>([]);
 const [top,setTop]=useState<{rank:number;name:string;points:number;wins:number}[]>([]);
 const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [importing,setImporting]=useState(false); const [importNotice,setImportNotice]=useState(''); const [expanded,setExpanded]=useState<string|null>(null);
 const [rankedTeams,setRankedTeams]=useState<RankedTeamsData|null>(null);
 const [rankedLoading,setRankedLoading]=useState(false);
 const [rankedError,setRankedError]=useState('');
 const [rankLimit,setRankLimit]=useState(100);
 const [rankFormat,setRankFormat]=useState<'double'|'single'>('double');
 const [rankSeason,setRankSeason]=useState(9);
 async function load(){
  setLoading(true);setError('');
  try{
   const db=getDb();
   const [sr,er]=await Promise.all([
    db.from('pokemon_usage_snapshots').select('*').eq('source',source).eq('regulation','M-D').eq('battle_format',battleFormat).eq('rank_scope',rankScope).order('period_end',{ascending:false}).limit(20),
    db.from('external_tournaments').select('id,name,event_date,player_count,team_count,source_url').eq('source',source).eq('regulation','M-D').order('event_date',{ascending:false}).limit(40)
   ]);
   if(sr.error)throw new Error(explainDbError(sr.error)); if(er.error)throw new Error(explainDbError(er.error));
   const availableSnapshots=(sr.data||[]) as ExternalSnapshot[];const ss=seasonFilter==='all'?availableSnapshots:availableSnapshots.filter(x=>x.season===seasonFilter);setSnapshots(ss.slice(0,2));setEvents((er.data||[]) as ExternalEvent[]);
   if(ss.length){const {data,error:e}=await db.from('pokemon_usage_rows').select('*').in('snapshot_id',ss.map(x=>x.id)).order('usage_rank',{ascending:true});if(e)throw new Error(explainDbError(e));setUsage((data||[]) as UsageRow[]);}else setUsage([]);
   const [t,tm,en,st]=await Promise.all([
    db.from('tournaments').select('id',{count:'exact',head:true}).eq('is_public',true),
    db.from('teams').select('id',{count:'exact',head:true}).eq('is_public',true),
    db.from('tournament_entries').select('id',{count:'exact',head:true}),
    db.from('tournament_standings').select('entry_id,match_points,wins,rank').order('match_points',{ascending:false}).limit(10)
   ]);
   for(const x of [t,tm,en,st])if(x.error)throw new Error(explainDbError(x.error));
   setCards([{label:'本站公開賽事',value:t.count??0,hint:'本平台建立的公開賽事',icon:Trophy},{label:'公開隊伍',value:tm.count??0,hint:'選手分享的隊伍',icon:Users},{label:'累積報名',value:en.count??0,hint:'本站賽事報名紀錄',icon:Swords},{label:'排名紀錄',value:st.data?.length??0,hint:'目前查詢前十筆',icon:Medal}]);
   const rows=(st.data||[]) as Record<string,unknown>[];const ids=[...new Set(rows.map(x=>String(x.entry_id)))];
   if(ids.length){const {data:ed,error:ee}=await db.from('tournament_entries').select('id,user_id').in('id',ids);if(ee)throw new Error(explainDbError(ee));const uids=[...new Set((ed||[]).map(x=>String(x.user_id)))];const {data:p,error:pe}=await db.from('profiles').select('id,username,display_name').in('id',uids);if(pe)throw new Error(explainDbError(pe));const names=new Map((p||[]).map(x=>[String(x.id),String(x.username||x.display_name||'選手')]));const owners=new Map((ed||[]).map(x=>[String(x.id),String(x.user_id)]));setTop(rows.map(x=>({rank:Number(x.rank||0),name:names.get(owners.get(String(x.entry_id))||'')||'選手',points:Number(x.match_points||0),wins:Number(x.wins||0)})));}else setTop([]);
  }catch(e){setError(e instanceof Error?e.message:'統計資料載入失敗。');}finally{setLoading(false);}
 }
 async function refreshExternalData(){
  if(!user){setError('請先登入平台帳號，再執行外部賽事匯入。');return;}
  setImporting(true);setImportNotice('正在向 Limitless 取得 M-D 賽事與排名資料…');setError('');
  try{
   const {data:{session},error:sessionError}=await getDb().auth.getSession();
   if(sessionError)throw sessionError;
   if(!session?.access_token)throw new Error('登入狀態已失效，請重新登入後再試。');
   const response=await fetch('/api/statistics/import',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,Accept:'application/json'}});
   const payload=await response.json().catch(()=>({error:'伺服器回傳非 JSON 回應。'}));
   if(!response.ok)throw new Error(String(payload.error||payload.message||`匯入失敗（HTTP ${response.status}）。`));
   setImportNotice(`匯入完成：${Number(payload.eventsFound||0)} 場賽事、${Number(payload.importedPlayers||0)} 位選手、${Number(payload.teamsWithOpenLists||0)} 份公開隊伍、${Number(payload.pokemonRanked||0)} 種寶可夢統計。${Number(payload.teamsWithOpenLists||0)===0?' Limitless 目前未提供可解析的公開隊伍清單，因此沒有產生使用率排行。':''}`);
   await load();
  }catch(e){setError(e instanceof Error?e.message:'外部賽事匯入失敗。');setImportNotice('匯入未完成；資料庫現有內容未被標示為成功。');}
  finally{setImporting(false);}
 }
 useEffect(()=>{if(tab!=='topteams')return;let active=true;setRankedLoading(true);setRankedError('');
  fetch('/api/statistics/top-teams?season='+rankSeason+'&format='+rankFormat,{headers:{Accept:'application/json'}})
   .then(async r=>{const data=await r.json().catch(()=>({error:'資料來源回傳格式錯誤'}));if(!r.ok)throw new Error(data.error||('HTTP '+r.status));return data as RankedTeamsData;})
   .then(data=>{if(active)setRankedTeams(data);}).catch(e=>{if(active)setRankedError(e instanceof Error?e.message:'高排名隊伍資料載入失敗');}).finally(()=>{if(active)setRankedLoading(false);});
  return()=>{active=false;};},[tab,rankSeason,rankFormat]);
 useEffect(()=>{void load();},[source,battleFormat,rankScope,seasonFilter]);
 const current=snapshots[0],previous=snapshots[1];
 const currentRows=usage.filter(x=>x.snapshot_id===current?.id);
 const oldRows=new Map(usage.filter(x=>x.snapshot_id===previous?.id).map(x=>[x.pokemon_slug,x]));
 const trends=currentRows.map(x=>({row:x,old:oldRows.get(x.pokemon_slug),delta:x.usage_rate-Number(oldRows.get(x.pokemon_slug)?.usage_rate??x.usage_rate)})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
 const sourceLabel=source==='public_online'?'公開線上賽事':'官方賽事';
 const pct=(n:number)=>Number(n||0).toFixed(1)+'%';
 const officialZhTW:Record<string,string>={
  sneasler:"大狃拉",
  primarina:"西獅海壬",
  unburden:"輕裝",
  eternal_flower_floette:"花葉蒂（永恆之花）",
  rillaboom:"轟擂金剛猩",
  basculegion:"幽尾玄魚",
  incineroar:"熾焰咆哮虎",
  kingambit:"仆斬將軍",
  raichu:"雷丘",
  salamence:"暴飛龍",
  charizard:"噴火龍",
  floette:"花葉蒂",
  'floette-eternal-flower':"花葉蒂（永恆之花）",
  indeedee:"愛管侍",
  amoonguss:"敗露球菇",
  farigiraf:"奇麒麟",
  archaludon:"鋁鋼橋龍",
  dragonite:"快龍",
  garchomp:"烈咬陸鯊",
  tyranitar:"班基拉斯",
  excadrill:"龍頭地鼠",
  grimmsnarl:"長毛巨魔",
  maushold:"一家鼠",
  annihilape:"棄世猴",
  ogerpon:"厄鬼椪",
  ursaluna:"月月熊",
  flutter_mane:"振翼髮",
  iron_hands:"鐵臂膀",
  iron_crown:"鐵磐岩",
  chien_pao:"古劍豹",
  chi_yu:"古玉魚",
  ting_lu:"古鼎鹿",
  wo_chien:"古簡蝸",
  gouging_fire:"破空焰",
  raging_bolt:"猛雷鼓",
  iron_boulder:"鐵磐石",
  iron_valiant:"鐵武者",
  urshifu:"武道熊師",
  landorus:"土地雲",
  tornadus:"龍捲雲",
  thundurus:"雷電雲",
  zapdos:"閃電鳥",
  articuno:"急凍鳥",
  moltres:"火焰鳥",
  pelipper:"大嘴鷗",
  politoed:"蚊香蛙皇",
  kingdra:"刺龍王",
  barraskewda:"戽斗尖梭",
  dondozo:"吃吼霸",
  tatsugiri:"米立龍",
  gholdengo:"賽富豪",
  palafin:"海豚俠",
  clefairy:"皮皮",
  clefable:"皮可西",
  porygon2:"多邊獸２",
  porygon_z:"多邊獸Ｚ",
  sinistcha:"來悲粗茶",
  poltchageist:"斯魔茶",
  sylveon:"仙子伊布",
  espeon:"太陽伊布",
  umbreon:"月亮伊布",
  volcarona:"火神蛾",
  scizor:"巨鉗螳螂",
  metagross:"巨金怪",
  gardevoir:"沙奈朵",
  gallade:"艾路雷朵",
  gengar:"耿鬼",
  mimikyu:"謎擬Ｑ",
  rotom:"洛托姆",
  hydreigon:"三首惡龍",
  dragapult:"多龍巴魯托",
  goodra:"黏美龍",
  hisuian_goodra:"洗翠黏美龍",
  torkoal:"煤炭龜",
  ninetales:"九尾",
  arcanine:"風速狗",
  houndoom:"黑魯加",
  weezing:"雙彈瓦斯",
  dachsbun:"麻花犬",
  arboliva:"奧利瓦",
  meowscarada:"魔幻假面喵",
  skeledirge:"骨紋巨聲鱷",
  quaquaval:"狂歡浪舞鴨",
  baxcalibur:"戟脊龍",
  cetitan:"浩大鯨",
  glimmora:"晶光花",
  gliscor:"天蠍王",
  hippowdon:"河馬獸",
  mandibuzz:"禿鷹娜",
  murkrow:"黑暗鴉",
  talonflame:"烈箭鷹",
  braviary:"勇士雄鷹",
  staraptor:"姆克鷹",
  weavile:"瑪狃拉",
  sneasel:"狃拉",
  lopunny:"長耳兔",
  kangaskhan:"袋獸",
  lucario:"路卡利歐",
  toxapex:"超壞星",
  slowking:"呆呆王",
  slowbro:"呆殼獸",
  kingler:"巨鉗蟹",
  cloyster:"刺甲貝",
  vaporeon:"水伊布",
  jolteon:"雷伊布",
  flareon:"火伊布",
  leafeon:"葉伊布",
  glaceon:"冰伊布",
  squawkabilly:"怒鸚哥",
  tinkaton:"巨鍛匠",
  tinkatuff:"巧鍛匠",
  tinkatink:"小鍛匠",
  dudunsparce:"土龍節節",
  orthworm:"拖拖蚓",
  kilowattrel:"大電海燕",
  bellibolt:"電肚蛙",
  pawmot:"巴布土撥",
  toedscruel:"陸地水母",
  clodsire:"土王",
  cetoddle:"走鯨",
  cyclizar:"摩托蜥",
  revavroom:"普隆隆姆",
  lokix:"烈腿蝗",
  spidops:"操陷蛛",
  rabsca:"蟲甲聖",
  espathra:"超能艷鴕",
  flamigo:"纏紅鶴",
  veluza:"輕身鱈",
  bombirdier:"下石鳥",
  sandy_shocks:"沙鐵皮",
  iron_thorns:"鐵荊棘",
  iron_moth:"鐵毒蛾",
  iron_bundle:"鐵包袱",
  iron_jugulis:"鐵脖頸",
  iron_treads:"鐵轍跡",
  iron_leaves:"鐵斑葉",
  walking_wake:"波盪水",
  pecharunt:"桃歹郎",
  'grassy seed':"青草種子",
  'psychic seed':"精神種子",
  'focus sash':"氣勢披帶",
  'electric seed':"電氣種子",
  'sitrus berry':"文柚果",
  'life orb':"生命寶珠",
  'choice scarf':"講究圍巾",
  'choice band':"講究頭帶",
  'choice specs':"講究眼鏡",
  'assault vest':"突擊背心",
  'clear amulet':"清淨墜飾",
  'rocky helmet':"凸凸頭盔",
  'leftovers':"吃剩的東西",
  'safety goggles':"防塵護目鏡",
  'covert cloak':"密探斗篷",
  'eject button':"逃脫按鍵",
  'eject pack':"避難背包",
  'mental herb':"心靈香草",
  'lum berry':"木子果",
  'booster energy':"驅勁能量",
  'miracle seed':"奇蹟種子",
  'mystic water':"神秘水滴",
  'charcoal':"木炭",
  'magnet':"磁鐵",
  'spell tag':"咒術之符",
  'black glasses':"黑色眼鏡",
  'expert belt':"達人帶",
  'muscle band':"力量頭帶",
  'wise glasses':"博識眼鏡",
  'focus band':"氣勢頭帶",
  'protective pads':"部位護具",
  'throat spray':"爽喉噴霧",
  'flame orb':"火焰寶珠",
  'toxic orb':"劇毒寶珠",
  'white herb':"白色香草",
  'red card':"紅牌",
  'light clay':"光之黏土",
  'terrain extender':"大地膜",
  'poison touch':"毒手",
  'pressure':"壓迫感",
  'intimidate':"威嚇",
  'protean':"變幻自如",
  'libero':"自由者",
  'adaptability':"適應力",
  'stamina':"持久力",
  'multiscale':"多重鱗片",
  'inner focus':"精神力",
  'prankster':"惡作劇之心",
  'regenerator':"再生力",
  'friend guard':"友情防守",
  'drizzle':"降雨",
  'drought':"日照",
  'sand stream':"揚沙",
  'snow warning':"降雪",
  'swift swim':"悠游自如",
  'chlorophyll':"葉綠素",
  'grim neigh':"漆黑嘶鳴",
  'as one':"人馬一體",
  'good as gold':"黃金之軀",
  'intrepid sword':"不撓之劍",
  'dauntless shield':"不屈之盾",
  'armor tail':"尾甲",
  'electromorphosis':"電力轉換",
  'wind power':"風力發電",
  'quark drive':"夸克充能",
  'protosynthesis':"古代活性",
  'magic bounce':"魔法鏡",
  'levitate':"飄浮",
  'flash fire':"引火",
  'water absorb':"蓄水",
  'volt absorb':"蓄電",
  'lightning rod':"避雷針",
  'storm drain':"引水",
  'clear body':"恆淨之軀",
  'technician':"技術高手",
  'tough claws':"硬爪",
  'mold breaker':"破格",
  'sheer force':"強行",
  'huge power':"大力士",
  'pixilate':"妖精皮膚",
  'guts':"毅力",
  'iron fist':"鐵拳",
  'scrappy':"膽量",
  'liquid voice':"濕潤之聲",
  'competitive':"好勝",
  'defiant':"不服輸",
  'magic guard':"魔法防守",
  'filter':"過濾",
  'solid rock':"堅硬岩石",
  'battle armor':"戰鬥盔甲",
  'shell armor':"硬殼盔甲",
  'unaware':"純樸",
  'simple':"單純",
  'own tempo':"我行我素",
  'sap sipper':"食草",
  'thick fat':"厚脂肪",
  'flame body':"火焰之軀",
  'static':"靜電",
  'rough skin':"粗糙皮膚",
  'rock head':"堅硬腦袋"
 };
 type CatalogEntry=Record<string,unknown>;
 const catalogEntries=useMemo(()=>{
  const result:CatalogEntry[]=[];const seen=new WeakSet<object>();
  const walk=(value:unknown,depth=0)=>{
   if(!value||typeof value!=='object'||depth>10||seen.has(value as object))return;
   seen.add(value as object);
   if(Array.isArray(value)){value.forEach(v=>walk(v,depth+1));return;}
   const item=value as CatalogEntry;
   if(['source_slug','slug','name_en','species_name_en','form_name_zh_tw','species_name_zh_tw','sprite_url'].some(k=>k in item))result.push(item);
   Object.values(item).forEach(v=>walk(v,depth+1));
  };
  walk(championsCatalog);return result;
 },[]);
 const normalizeLookup=(raw:string)=>raw.trim().toLowerCase().normalize('NFKD').replace(/[’']/g,"'").replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
 const catalogMatch=(raw:string)=>{
  const key=normalizeLookup(raw);
  const aliases:Record<string,string[]>={
   tatsugiri_droopy_form:['tatsugiri_droopy','droopy_tatsugiri'],
   alolan_ninetales:['ninetales_alola','ninetales_alolan'],
   hisuian_arcanine:['arcanine_hisui'],
   floette_eternal:['eternal_flower_floette','floette_eternal_flower']
  };
  const keys=[key,...(aliases[key]||[])];
  const exact=catalogEntries.find(item=>{
   const fields=[item.source_slug,item.slug,item.name_en,item.species_name_en,item.form_name_en,item.name];
   const combined=[item.species_name_en,item.form_name_en].filter(v=>typeof v==='string'&&v.trim()).join(' ');
   return [...fields,combined].some(v=>typeof v==='string'&&keys.includes(normalizeLookup(v)));
  });
  if(exact)return exact;
  // Match form labels whose catalogue stores species and form separately.
  const tokens=key.split('_').filter(Boolean);
  if(tokens.length>1)return catalogEntries.find(item=>{
   const values=[item.source_slug,item.slug,item.name_en,item.species_name_en,item.form_name_en,item.form_name_zh_tw].filter(v=>typeof v==='string').map(v=>normalizeLookup(v as string));
   const haystack=values.join('_');
   return tokens.every(token=>haystack.includes(token));
  });
  return undefined;
 };
 const translateOfficial=(raw:string)=>{
  const key=normalizeLookup(raw);const catalog=catalogMatch(raw);
  const catalogName=catalog?.form_name_zh_tw??catalog?.species_name_zh_tw??catalog?.name_zh_tw??catalog?.name_zh;
  if(typeof catalogName==='string'&&catalogName.trim())return catalogName;
  return officialZhTW[key]||officialZhTW[raw.trim().toLowerCase()]||raw;
 };
 const pokemonArtwork=(raw:string)=>{
  const entry=catalogMatch(raw);
  if(typeof entry?.sprite_url==='string'&&entry.sprite_url)return entry.sprite_url;
  const dex=Number(entry?.national_dex??entry?.pokedex_number??0);
  return dex>0?'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/'+dex+'.png':'';
 };
 const itemArtwork=(raw:string)=>{
  const slug=raw.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  return slug?'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/'+slug+'.png':'';
 };
 const formatUsageValues=(input:unknown[]):Array<{name:string;rawName:string;count:number|null}>=>{
  let values:unknown=input;
  if(typeof values==='string'){try{values=JSON.parse(values);}catch{return [{name:String(values),rawName:String(values),count:null}];}}
  if(!Array.isArray(values))return [];
  return values.map((entry)=>{
   if(typeof entry==='string')return {name:translateOfficial(entry),rawName:entry,count:null};
   if(entry&&typeof entry==='object'){
    const item=entry as Record<string,unknown>;
    const rawName=String(item.name??item.pokemon_name_en??item.pokemon_name_zh??'未知');
    return {name:translateOfficial(rawName),rawName,count:typeof item.count==='number'?item.count:null};
   }
   return {name:String(entry),rawName:String(entry),count:null};
  }).filter(x=>x.name!=='未知'||x.count!==null);
 };
 const usagePercent=(values:ReturnType<typeof formatUsageValues>,count:number|null,denominator?:number)=>{
  if(count===null)return null;
  const total=denominator??values.reduce((sum,item)=>sum+(item.count??0),0);
  return total>0?((count/total)*100).toFixed(1)+'%':null;
 };
 return <div className="space-y-6">
  <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold tracking-[.2em] text-cyan-300">COMPETITIVE DATA CENTER</p><h1 className="mt-2 text-3xl font-black">賽事統計</h1><p className="mt-2 text-sm text-slate-400">公開線上賽事與官方賽事分開統計，不混合計算。</p></div><button onClick={()=>void refreshExternalData()} disabled={loading||importing} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50"><RefreshCw size={15} className={importing?"animate-spin":""}/>{importing?"正在匯入…":"更新資料"}</button></header>
  <div className="grid gap-3 sm:grid-cols-2">{(['public_online','official'] as Source[]).map(x=><button key={x} onClick={()=>setSource(x)} className={`rounded-xl border p-4 text-left ${source===x?'border-cyan-300 bg-cyan-300/10':'border-white/10 bg-slate-900'}`}><b>{x==='public_online'?'公開線上賽事':'官方賽事'}</b><p className="mt-1 text-xs text-slate-400">{x==='public_online'?'Limitless 等公開線上賽事平台':'Regional、International、World Championships'}</p></button>)}</div>
  <nav className="flex flex-wrap gap-2">{([{id:'usage',label:'使用率排行'},{id:'topteams',label:'高排名隊伍'},{id:'trends',label:'環境變化'},{id:'events',label:'賽事結果'},{id:'local',label:'本站戰績'}] as const).map(x=><button key={x.id} onClick={()=>setTab(x.id)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab===x.id?'bg-cyan-300 text-slate-950':'border border-white/10 bg-slate-900 text-slate-300'}`}>{x.label}</button>)}</nav>
  {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}{importNotice&&<p role="status" aria-live="polite" className="rounded-xl border border-cyan-300/20 bg-cyan-300/5 p-3 text-sm text-cyan-100">{importNotice}</p>}
  {loading?<div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-slate-400">正在載入統計資料…</div>:tab==='local'?<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(c=>{const I=c.icon;return <article key={c.label} className="rounded-2xl border border-white/10 bg-slate-900 p-5"><I className="text-cyan-300"/><div className="mt-4 text-3xl font-black">{c.value}</div><b>{c.label}</b><p className="mt-1 text-xs text-slate-500">{c.hint}</p></article>})}</div><section className="rounded-2xl border border-white/10 bg-slate-900 p-5"><h2 className="font-bold">本站選手排名</h2>{top.length?<div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="p-2">名次</th><th>選手</th><th>積分</th><th>勝場</th></tr></thead><tbody>{top.map((x,i)=><tr key={i} className="border-t border-white/5"><td className="p-2">{x.rank||i+1}</td><td>{x.name}</td><td>{x.points}</td><td>{x.wins}</td></tr>)}</tbody></table></div>:<p className="mt-3 text-sm text-slate-500">尚無已確認賽果。</p>}</section></>:<>
   <section className="rounded-2xl border border-white/10 bg-slate-900 p-4"><div className="mb-4 grid gap-2 sm:grid-cols-3"><label className="text-xs text-slate-400">對戰模式<select value={battleFormat} onChange={e=>setBattleFormat(e.target.value as BattleFormat)} className="mt-1 block w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"><option value="single">單打</option><option value="double">雙打</option></select></label><label className="text-xs text-slate-400">統計族群<select value={rankScope} onChange={e=>setRankScope(e.target.value as RankScope)} className="mt-1 block w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"><option value="all">全階級排位</option><option value="high">高階級排位</option><option value="tournament">公開賽事隊伍樣本</option></select></label><label className="text-xs text-slate-400">賽季<select value={seasonFilter} onChange={e=>setSeasonFilter(e.target.value)} className="mt-1 block w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"><option value="all">所有可用賽季</option><option value="M-D">M-D</option></select></label></div><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-bold">{sourceLabel} · M-D</h2><p className="text-xs text-slate-400">{current?`統計期間：${current.period_start} – ${current.period_end}`:'尚未匯入統計快照'}</p></div><span className="text-xs text-slate-500">{current?`更新於 ${new Date(current.imported_at).toLocaleString('zh-TW')}`:'等待資料匯入'}</span></div>{current&&<div className="mt-3 grid grid-cols-3 gap-2">{[{n:current.tournament_count,l:'賽事'},{n:current.team_count,l:'隊伍'},{n:current.battle_count,l:'對戰'}].map(x=><div key={x.l} className="rounded-lg bg-slate-950 p-3"><b className="text-xl">{x.n.toLocaleString()}</b><p className="text-xs text-slate-500">{x.l}</p></div>)}</div>}</section>
    {tab==='usage'&&(
      <section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900">
        <div className="border-b border-white/10 p-4">
          <b>寶可夢使用率排行</b>
          <p className="text-xs text-slate-400">點選寶可夢可展開常見道具、特性、招式與隊友。資料依對戰模式、統計族群及賽季分開查詢。</p>
        </div>
        {currentRows.length ? currentRows.slice(0,60).map((x,i)=>(
          <div key={x.id} className="border-b border-white/5 p-3">
            <button onClick={()=>setExpanded(expanded===x.id?null:x.id)} className="flex w-full items-center gap-3 text-left">
              <span className="w-6 text-slate-500">{x.usage_rank||i+1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-3">
                  <img src={pokemonArtwork(x.pokemon_slug||x.pokemon_name_en||x.pokemon_name_zh)} alt="" loading="lazy" className="h-11 w-11 shrink-0 object-contain" onError={e=>{e.currentTarget.style.display='none';}}/>
                  <b>{translateOfficial(x.pokemon_name_zh||x.pokemon_name_en||x.pokemon_slug)}</b>
                </div>
                <div className="mt-2 h-2 rounded-full bg-slate-800"><div className="h-2 rounded-full bg-cyan-400" style={{width:`${Math.min(100,x.usage_rate)}%`}}/></div>
              </div>
              <div className="text-right"><b>{pct(x.usage_rate)}</b><p className="text-xs text-slate-500">{x.teams_used} 隊</p></div>
            </button>
            {expanded===x.id&&(
              <div className="mt-3 grid gap-2 rounded-lg bg-slate-950 p-3 text-xs sm:grid-cols-2">
                {([{label:'道具',value:x.common_items},{label:'特性',value:x.common_abilities},{label:'招式',value:x.common_moves},{label:'隊友',value:x.common_partners}] as {label:string;value:unknown[]}[]).map(({label,value})=>( 
                  <div key={label}>
                    <b>{label}</b>
                    {formatUsageValues(value).length ? (
                      <ul className="mt-1 space-y-1 text-slate-400">
                        {formatUsageValues(value).map((entry,index)=>( 
                          <li key={index} className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              {(label==='道具'||label==='隊友') ? <img src={label==='道具'?itemArtwork(entry.rawName):pokemonArtwork(entry.rawName)} alt="" loading="lazy" className="h-7 w-7 shrink-0 object-contain" onError={e=>{e.currentTarget.style.display='none';}}/> : null}
                              <span>{entry.name}</span>
                            </span>
                            {entry.count!==null ? <span className="shrink-0 text-right text-slate-500">{entry.count} 次{usagePercent(formatUsageValues(value),entry.count,label==='隊友'?x.teams_used:undefined)!==null&&<span className="ml-2 inline-block min-w-[3.5rem] text-cyan-300">{usagePercent(formatUsageValues(value),entry.count,label==='隊友'?x.teams_used:undefined)}</span>}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-1 text-slate-500">尚無資料</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )) : <NoData text="這個條件目前沒有可用快照。現有 Limitless 匯入僅屬雙打公開賽事隊伍樣本，不會拿它冒充單打、全階級或高階級排位使用率。"/>}
      </section>
    )}
   {tab==='topteams'&&<section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900">
    <div className="border-b border-white/10 p-4"><b>高排名玩家隊伍資料</b><p className="mt-1 text-xs text-slate-400">來源：PokeDB 公開排名構築。這是收錄隊伍樣本，不代表所有高排名玩家。</p></div>
    <div className="flex flex-wrap gap-2 border-b border-white/10 p-4">
     <select value={rankSeason} onChange={e=>setRankSeason(Number(e.target.value))} className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm">{Array.from({length:9},(_,i)=>9-i).map(n=><option key={n} value={n}>M-{n} 賽季</option>)}</select>
     <select value={rankFormat} onChange={e=>setRankFormat(e.target.value as 'double'|'single')} className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm"><option value="double">雙打</option><option value="single">單打</option></select>
     <select value={rankLimit} onChange={e=>setRankLimit(Number(e.target.value))} className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm"><option value={10}>前 10 名</option><option value={50}>前 50 名</option><option value={100}>前 100 名</option><option value={300}>前 300 名</option><option value={1000}>前 1000 名</option></select>
    </div>
    {rankedLoading?<div className="p-8 text-center text-slate-400">正在取得高排名隊伍…</div>:rankedError?<div className="p-5 text-sm text-rose-300">{rankedError}</div>:rankedTeams?<><div className="border-b border-white/5 px-4 py-3 text-xs text-slate-400">資料賽季：{rankedTeams.season} · {rankedTeams.rule==='ダブル'?'雙打':'單打'} · {rankedTeams.teams.filter(t=>t.rank<=rankLimit).length} 份隊伍 · 來源更新：{rankedTeams.updated_at}</div>{rankedTeams.teams.filter(t=>t.rank<=rankLimit).sort((a,b)=>a.rank-b.rank).map(team=><article key={team.rank} className="border-b border-white/5 p-4"><div className="mb-3 flex items-center justify-between"><b>第 {team.rank} 名</b><span className="text-sm text-cyan-300">Rating {Number(team.rating_value).toFixed(3)}</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{team.team.map(p=><div key={p.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-950 p-2"><div className="min-w-0"><b className="block truncate text-sm">{translateOfficial(p.pokemon)}{p.form&&p.form!==p.pokemon?'（'+p.form+'）':''}</b><span className="block truncate text-xs text-slate-400">{p.item||'未提供道具'}</span></div></div>)}</div><p className="mt-2 text-xs text-slate-500">此來源未提供招式、特性及能力分配；不計算這些欄位的使用率。</p></article>)}</>:<NoData text="此賽季尚無可用的公開隊伍資料。"/>}</section>}
   {tab==='trends'&&<section className="rounded-2xl border border-white/10 bg-slate-900 p-4"><b>使用率週期變化</b><p className="text-xs text-slate-400">需要兩個統計期間才能計算升降幅。</p>{previous&&trends.length?trends.slice(0,40).map(x=><div key={x.row.id} className="flex justify-between gap-3 border-b border-white/5 py-3"><div><b>{x.row.pokemon_name_zh}</b><p className="text-xs text-slate-500">{pct(x.old?.usage_rate??x.row.usage_rate)} → {pct(x.row.usage_rate)}</p></div><b className={x.delta>0?'text-emerald-300':x.delta<0?'text-rose-300':'text-slate-400'}>{x.delta>0?'+':''}{x.delta.toFixed(1)} pp</b></div>):<NoData text="目前不足兩期資料，匯入下一期快照後即可比較。" />}</section>}
   {tab==='events'&&<section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900"><div className="border-b border-white/10 p-4"><b>賽事結果</b></div>{events.length?events.map(x=><div key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 p-4"><div><b>{x.name}</b><p className="text-xs text-slate-500">{x.event_date} · {x.player_count} 人 · {x.team_count} 隊</p></div>{x.source_url&&<a className="text-sm text-cyan-300" href={x.source_url} target="_blank" rel="noreferrer">查看原始賽事 ↗</a>}</div>):<NoData text="尚未匯入賽事與排名資料。" />}</section>}
  </>}
  <p className="text-xs leading-5 text-slate-500">資料來源獨立保存：公開線上賽事（Limitless）與官方 VGC 賽事不會混合；單打、雙打、全階級、高階級與賽事樣本分開保存。本站舉辦的賽事另列。</p>
 </div>;
}
function NoData({text}:{text:string}){return <div className="p-8 text-center text-sm text-slate-400">{text}</div>;}
