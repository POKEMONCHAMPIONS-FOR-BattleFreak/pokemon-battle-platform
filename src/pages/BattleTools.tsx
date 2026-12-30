import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import rawCatalog from '../data/champions-md-catalog.json';
import rawMoveMechanics from '../data/move-mechanics.json';
import { TeraTypeIcon, teraTypeColor } from '../components/TeraTypeIcon';

type Form = {source_slug:string;species_name_en:string;species_name_zh_tw:string;form_name_zh_tw:string;national_dex:number;type_1:string;type_2:string|null;base_stats:Record<string,number>;ability_slugs:string[];sprite_url:string;team_selectable:boolean;regulation_status:string};
type Entry = {slug:string;name_zh_tw:string;name_en:string;description?:string;type?:string;category?:string;power?:number|null;accuracy?:number|null;pp?:number|null;stat_up?:string;stat_down?:string};
type Catalog = {forms:Form[];moves:Entry[];abilities:Entry[];items:Entry[];natures:Entry[];mega_stones:{species_name_en:string;item_slug:string;mega_form_slug:string}[];learnsets:Record<string,string[]>};
type MoveMechanic = {flags:Record<string,boolean>;hasSecondary:boolean;secondaryChance:number|null;recoil:[number,number]|null;drain:[number,number]|null};
const moveMechanics=(rawMoveMechanics as unknown as {moves:Record<string,MoveMechanic>}).moves;
const moveId=(slug:string)=>slug.toLowerCase().replace(/[^a-z0-9]/g,'');
const getMoveMechanic=(move:Entry)=>moveMechanics[moveId(move.slug)]||{flags:{},hasSecondary:false,secondaryChance:null,recoil:null,drain:null};
const moveTraitNames:Record<string,string>={contact:'接觸',punch:'拳擊',bite:'啃咬',slicing:'斬擊',pulse:'波動',sound:'聲音',bullet:'球／彈類',wind:'風類'};
function getMoveTraitText(move:Entry){
 const mechanic=getMoveMechanic(move);
 const labels=Object.entries(moveTraitNames).filter(([key])=>mechanic.flags[key]).map(([,label])=>label);
 if(mechanic.recoil)labels.push('反作用力');
 if(mechanic.hasSecondary)labels.push(mechanic.secondaryChance===null?'附加效果':'附加效果 '+mechanic.secondaryChance+'%');
 if(hasGuaranteedCritical(move))labels.push('必定命中要害');
 return labels;
}
function getEffectiveMoveType(move:Entry,ability:string){
 const original=move.type||'normal',flags=getMoveMechanic(move).flags;
 if(ability==='liquid-voice'&&flags.sound)return 'water';
 if(ability==='normalize')return 'normal';
 if(original==='normal'){
  if(ability==='pixilate')return 'fairy';
  if(ability==='aerilate')return 'flying';
  if(ability==='refrigerate')return 'ice';
  if(ability==='galvanize')return 'electric';
 }
 return original;
}
const catalog=rawCatalog as unknown as Catalog;
const roster=catalog.forms.filter(x=>(x.team_selectable||(x.national_dex===670&&/eternal|永恆之花|永恒之花/i.test([x.source_slug,x.form_name_zh_tw,x.species_name_zh_tw,x.species_name_en].join(' '))))&&!((x.national_dex===671&&x.source_slug!=='florges')||(x.national_dex===869&&x.source_slug!=='alcremie')||(x.national_dex===931&&x.source_slug!=='squawkabilly')));
const statKeys=['hp','atk','def','spa','spd','spe'] as const;
type Stat=typeof statKeys[number];
const statNames:Record<Stat,string>={hp:'HP',atk:'攻擊',def:'防禦',spa:'特攻',spd:'特防',spe:'速度'};
const unsupportedDamageMoves=new Set(['fissure','sheer-cold','guillotine','horn-drill']);
const guaranteedCriticalMoves=new Set(['storm-throw','wicked-blow','surging-strikes','frost-breath','flower-trick','zippy-zap']);
const hasGuaranteedCritical=(move:Entry)=>guaranteedCriticalMoves.has(move.slug);
const isDamageMove=(m:Entry)=>m.category!=='status'&&Number(m.power)>0&&!unsupportedDamageMoves.has(m.slug);
const typeZh:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精'};
const typeColors:Record<string,string>=Object.fromEntries(Object.keys(typeZh).map(key=>[key,teraTypeColor(key)]));
type Side={form:string;mega:boolean;nature:string;sp:Record<Stat,number>;item:string;ability:string;boost:Record<Stat,number>;hp:number;status:string;moves:string[]};
const emptySide=():Side=>({form:'',mega:false,nature:'hardy',sp:{hp:0,atk:0,def:0,spa:0,spd:0,spe:0},item:'',ability:'',boost:{hp:0,atk:0,def:0,spa:0,spd:0,spe:0},hp:100,status:'normal',moves:['','','','']});
const natures=catalog.natures;
const getForm=(side:Side)=>{const base=catalog.forms.find(x=>x.source_slug===side.form)||roster[0];if(!base||!side.mega)return base;const mega=catalog.mega_stones.find(x=>x.species_name_en===base.species_name_en);return mega?catalog.forms.find(x=>x.source_slug===mega.mega_form_slug)||base:base;};
const getNature=(slug:string)=>natures.find(x=>x.slug===slug);
const abilityDisplayName=(ability:Entry)=>ability.slug==='punk-rock'?'龐克搖滾':ability.name_zh_tw;
function statsFor(side:Side) {
 const f=getForm(side); const n=getNature(side.nature);
 const out={} as Record<Stat,number>;
 for(const k of statKeys){const base=f?.base_stats?.[k]||1;const raw=k==='hp'?base+side.sp.hp+75:base+side.sp[k]+20;const nature=n?.stat_up===k?1.1:n?.stat_down===k?0.9:1;out[k]=k==='hp'?raw:Math.floor(raw*nature);}
 return out;
}
const stages=(stage:number)=>stage>=0?(2+stage)/2:2/(2-stage);
const typeChart:Record<string,Record<string,number>>={
 normal:{rock:.5,ghost:0,steel:.5},fire:{fire:.5,water:.5,grass:2,ice:2,bug:2,rock:.5,dragon:.5,steel:2},
 water:{fire:2,water:.5,grass:.5,ground:2,rock:2,dragon:.5},electric:{water:2,electric:.5,grass:.5,ground:0,flying:2,dragon:.5},
 grass:{fire:.5,water:2,grass:.5,poison:.5,ground:2,flying:.5,bug:.5,rock:2,dragon:.5,steel:.5},
 ice:{fire:.5,water:.5,grass:2,ice:.5,ground:2,flying:2,dragon:2,steel:.5},
 fighting:{normal:2,ice:2,poison:.5,flying:.5,psychic:.5,bug:.5,rock:2,ghost:0,dark:2,steel:2,fairy:.5},
 poison:{grass:2,poison:.5,ground:.5,rock:.5,ghost:.5,steel:0,fairy:2},
 ground:{fire:2,electric:2,grass:.5,poison:2,flying:0,bug:.5,rock:2,steel:2},
 flying:{electric:.5,grass:2,fighting:2,bug:2,rock:.5,steel:.5},
 psychic:{fighting:2,poison:2,psychic:.5,dark:0,steel:.5},
 bug:{fire:.5,grass:2,fighting:.5,poison:.5,flying:.5,psychic:2,ghost:.5,dark:2,steel:.5,fairy:.5},
 rock:{fire:2,ice:2,fighting:.5,ground:.5,flying:2,bug:2,steel:.5},
 ghost:{normal:0,psychic:2,ghost:2,dark:.5},dragon:{dragon:2,steel:.5,fairy:0},
 dark:{fighting:.5,psychic:2,ghost:2,dark:.5,fairy:.5},
 steel:{fire:.5,water:.5,electric:.5,ice:2,rock:2,fairy:2},
 fairy:{fire:.5,fighting:2,poison:.5,dragon:2,dark:2,steel:.5}
};
function effectiveness(moveType:string,def:Form){return [def.type_1,def.type_2].filter(Boolean).reduce((v,t)=>v*(typeChart[moveType]?.[t!]??1),1);}
function resolveAbilitySlug(value:string) { const aliases:Record<string,string>={'葉綠素':'chlorophyll','chlorophyll':'chlorophyll','悠游自如':'swift-swim','swift-swim':'swift-swim','撥沙':'sand-rush','sand-rush':'sand-rush','撥雪':'slush-rush','slush-rush':'slush-rush','輕裝':'unburden','unburden':'unburden','飛毛腿':'quick-feet','quick-feet':'quick-feet','衝浪之尾':'surge-surfer','surge-surfer':'surge-surfer'}; const key=value.trim().toLowerCase(); if(aliases[value.trim()])return aliases[value.trim()]; if(aliases[key])return aliases[key]; const found=catalog.abilities.find(a=>a.slug===value||a.name_zh_tw===value||a.name_en===value); const zh=found?.name_zh_tw?.trim(); const en=found?.name_en?.trim().toLowerCase(); return aliases[zh||'']||aliases[en||'']||found?.slug||key; }
function calcSpeed(side:Side,weather:string,terrain:string,tailwind:boolean) {
 const f=getForm(side),base=statsFor(side).spe;
 const abilityEntry=catalog.abilities.find(a=>a.slug===side.ability);
 const abilityText=[side.ability,abilityEntry?.slug,abilityEntry?.name_zh_tw,abilityEntry?.name_en].filter(Boolean).join(' ').toLowerCase().replace(/[\s_-]/g,'');
 const has=(...names:string[])=>names.some(name=>abilityText.includes(name.toLowerCase().replace(/[\s_-]/g,'')));
 let mult=1; const effects:string[]=[];
 if(side.item==='choice-scarf'){mult*=1.5;effects.push('講究圍巾：速度 ×1.5');}
 if(tailwind){mult*=2;effects.push('順風：速度 ×2');}
 if(weather==='sun'&&has('chlorophyll','chlorophyl','葉綠素')){mult*=2;effects.push('葉綠素（晴天）：速度 ×2');}
 if(weather==='rain'&&has('swift-swim','悠游自如','悠遊自如')){mult*=2;effects.push('悠游自如（雨天）：速度 ×2');}
 if(weather==='sand'&&has('sand-rush','撥沙','拨沙')){mult*=2;effects.push('撥沙（沙暴）：速度 ×2');}
 if(weather==='snow'&&has('slush-rush','撥雪','拨雪')){mult*=2;effects.push('撥雪（雪天）：速度 ×2');}
 if(terrain==='electric'&&has('surge-surfer','衝浪之尾')){mult*=2;effects.push('衝浪之尾（電氣場地）：速度 ×2');}
 if(has('unburden','輕裝')&&!side.item){mult*=2;effects.push('輕裝（道具已消耗／無持有物）：速度 ×2');}
 if(has('quick-feet','飛毛腿')&&side.status!=='normal'){mult*=1.5;effects.push('飛毛腿（異常狀態）：速度 ×1.5');}
 else if(side.status==='paralysis'){mult*=.5;effects.push('麻痺：速度 ×0.5');}
 const stage=side.boost.spe||0; const stageMult=stage>=0?(2+stage)/2:2/(2-stage);
 if(stage!==0){mult*=stageMult;effects.push('速度階級 '+(stage>0?'+':'')+stage+'：×'+stageMult.toFixed(2));}
 const value=Math.floor(base*mult); return {value,base,mult,form:f,effects};
}
function calculateDamage(attacker:Side,defender:Side,move:Entry,weather:string,terrain:string,screen:string,helping:boolean,critical:boolean,friendGuard:boolean,battleFormat:'singles'|'doubles'='doubles') {
 const atkForm=getForm(attacker),defForm=getForm(defender),a=statsFor(attacker),d=statsFor(defender);
 const ability=resolveAbilitySlug(attacker.ability), defenderAbility=resolveAbilitySlug(defender.ability), mechanic=getMoveMechanic(move), flags=mechanic.flags;
 // Certain moves always land a critical hit; the manual toggle remains an
 // additional way to model a critical hit for other moves.
 const isCritical=critical||hasGuaranteedCritical(move);
 const moveType=getEffectiveMoveType(move,ability);
 const physical=move.category==='physical';const attackKey:Stat=physical?'atk':'spa';const defenseKey:Stat=physical?'def':'spd';
 let attack=Math.floor(a[attackKey]*stages(attacker.boost[attackKey]));
  if(ability==='huge-power'||ability==='pure-power')attack*=2;
 if(ability==='hustle'&&physical)attack=Math.floor(attack*1.5);
 if(ability==='guts'&&attacker.status!=='normal'&&physical)attack=Math.floor(attack*1.5);
 if(ability==='solar-power'&&!physical&&weather==='sun')attack=Math.floor(attack*1.5);
 let defense=Math.max(1,Math.floor(d[defenseKey]*stages(isCritical&&defender.boost[defenseKey]>0?0:defender.boost[defenseKey])));if(defender.item==='assault-vest'&&!physical)defense=Math.floor(defense*1.5);
 const power=Math.max(1,Number(move.power)||0);if(!move.power||move.category==='status')return {rolls:[],min:0,max:0,pctMin:0,pctMax:0,ko:'無直接傷害',effect:1};
 let base=Math.floor(Math.floor(Math.floor(2*50/5+2)*power*attack/defense)/50)+2;
 let modifier=1;
 if(weather==='sun'&&moveType==='fire')modifier*=1.5;
 if(weather==='sun'&&moveType==='water')modifier*=.5;
 if(weather==='rain'&&moveType==='water')modifier*=1.5;
 if(weather==='rain'&&moveType==='fire')modifier*=.5;
 if(terrain==='electric'&&moveType==='electric')modifier*=1.3;
 if(terrain==='grass'&&moveType==='grass')modifier*=1.3;
 if(terrain==='psychic'&&moveType==='psychic')modifier*=1.3;
 if(terrain==='misty'&&moveType==='dragon')modifier*=.5;
 if(attacker.status==='burn'&&physical&&attacker.ability!=='guts')modifier*=.5;
 // Ability modifiers are driven by explicit move metadata, never by move-name guesses.
 if(ability==='tough-claws'&&flags.contact)modifier*=1.3;
 if(ability==='strong-jaw'&&flags.bite)modifier*=1.5;
 if(ability==='iron-fist'&&flags.punch)modifier*=1.2;
 if(ability==='reckless'&&mechanic.recoil)modifier*=1.2;
 if(ability==='sheer-force'&&mechanic.hasSecondary&&mechanic.secondaryChance!==0)modifier*=1.3;
 if(ability==='technician'&&power<=60)modifier*=1.5;
 if(ability==='sharpness'&&flags.slicing)modifier*=1.5;
 if(ability==='mega-launcher'&&flags.pulse)modifier*=1.5;
 if(ability==='punk-rock'&&flags.sound)modifier*=1.3;
 // 龐克搖滾同時使持有者受到的聲音招式傷害減半。
 if(defenderAbility==='punk-rock'&&flags.sound)modifier*=.5;
 // 防禦型特性：依招式屬性、類別及標籤套用減傷。
 if(defenderAbility==='thick-fat'&&['fire','ice'].includes(moveType))modifier*=.5;
 if(defenderAbility==='heatproof'&&moveType==='fire')modifier*=.5;
 if(defenderAbility==='water-bubble'&&moveType==='fire')modifier*=.5;
 if(defenderAbility==='ice-scales'&&!physical)modifier*=.5;
 if(defenderAbility==='fluffy'){
  if(flags.contact)modifier*=.5;
  if(moveType==='fire')modifier*=2;
 }
 if(['filter','solid-rock','prism-armor'].includes(defenderAbility)&&effectiveness(moveType,defForm)>1)modifier*=.75;
 if(['multiscale','shadow-shield'].includes(defenderAbility)&&defender.hp>=100)modifier*=.5;
 if(friendGuard&&battleFormat==='doubles')modifier*=.75;
 if(ability==='sand-force'&&weather==='sand'&&['rock','ground','steel'].includes(moveType))modifier*=1.3;
 if(ability==='adaptability'&&[atkForm.type_1,atkForm.type_2].includes(moveType))modifier*=2/1.5;
 if(ability==='neuroforce'&&effectiveness(moveType,defForm)>1)modifier*=1.25;
 if(ability==='sniper'&&critical)modifier*=1.5;
 if(ability==='flare-boost'&&!physical&&attacker.status==='burn')modifier*=1.5;
 if(ability==='toxic-boost'&&physical&&attacker.status==='poison')modifier*=1.5;
 if(ability==='water-bubble'&&moveType==='water')modifier*=2;
 if(ability==='steelworker'&&moveType==='steel')modifier*=1.5;
 if(ability==='transistor'&&moveType==='electric')modifier*=1.3;
 if(ability==='dragon-maw'&&moveType==='dragon')modifier*=1.5;
 if(ability==='rocky-payload'&&moveType==='rock')modifier*=1.5;
 // Aura abilities affect every Pokemon on the field, regardless of which side owns the aura.
 // Aura Break reverses the field-wide boost. Use the game's 1.33 modifier.
 const auraAbilityPresent=(moveType==='fairy'&&(ability==='fairy-aura'||defenderAbility==='fairy-aura'))||
  (moveType==='dark'&&(ability==='dark-aura'||defenderAbility==='dark-aura'));
 const auraBreakPresent=ability==='aura-break'||defenderAbility==='aura-break';
 if(auraAbilityPresent)modifier*=auraBreakPresent?0.75:1.33;
 if((['aerilate','pixilate','refrigerate','galvanize'].includes(ability)&&move.type==='normal')||(ability==='normalize'&&move.type!=='normal'))modifier*=1.2;
 const item=attacker.item;
 if(physical&&item==='choice-band')modifier*=1.5;
 if(!physical&&item==='choice-specs')modifier*=1.5;
 if(item==='life-orb')modifier*=1.3;
 if(item==='expert-belt'&&effectiveness(moveType||'normal',defForm)>1)modifier*=1.2;
 if(physical&&item==='muscle-band')modifier*=1.1;
 if(!physical&&item==='wise-glasses')modifier*=1.1;
 const typeBoostItems:Record<string,string>={charcoal:'fire','mystic-water':'water',magnet:'electric','miracle-seed':'grass','never-melt-ice':'ice','black-belt':'fighting','poison-barb':'poison','soft-sand':'ground','sharp-beak':'flying','twisted-spoon':'psychic','silver-powder':'bug','hard-stone':'rock','spell-tag':'ghost','dragon-fang':'dragon','black-glasses':'dark','metal-coat':'steel','silk-scarf':'normal','pixie-plate':'fairy','draco-plate':'dragon','dread-plate':'dark','earth-plate':'ground','fist-plate':'fighting','flame-plate':'fire','icicle-plate':'ice','insect-plate':'bug','iron-plate':'steel','meadow-plate':'grass','mind-plate':'psychic','sky-plate':'flying','splash-plate':'water','spooky-plate':'ghost','stone-plate':'rock','toxic-plate':'poison','zap-plate':'electric'};
 if(typeBoostItems[item]===moveType)modifier*=1.2;
 if(item==='adamant-orb'&&attacker.form.includes('dialga')&&['steel','dragon'].includes(moveType||''))modifier*=1.2;
 if(item==='lustrous-orb'&&attacker.form.includes('palkia')&&['water','dragon'].includes(moveType||''))modifier*=1.2;
 if(item==='griseous-orb'&&attacker.form.includes('giratina')&&['ghost','dragon'].includes(moveType||''))modifier*=1.2;
 const resistanceBerryTypes:Record<string,string>={ 'occa-berry':'fire','passho-berry':'water','wacan-berry':'electric','rindo-berry':'grass','yache-berry':'ice','chople-berry':'fighting','kebia-berry':'poison','shuca-berry':'ground','coba-berry':'flying','payapa-berry':'psychic','tanga-berry':'bug','charti-berry':'rock','kasib-berry':'ghost','haban-berry':'dragon','colbur-berry':'dark','babiri-berry':'steel','roseli-berry':'fairy','chilan-berry':'normal'};
 if(resistanceBerryTypes[defender.item]===moveType&&effectiveness(moveType||'normal',defForm)>1)modifier*=.5;
 if(screen!=='none'&&!isCritical){const screenModifier=battleFormat==='doubles'?2/3:.5;modifier*=screen==='reflect'&&physical?screenModifier:screen==='light'&&!physical?screenModifier:screen==='aurora'?screenModifier:1;}
 if(helping&&battleFormat==='doubles')modifier*=1.5;
 if(isCritical)modifier*=1.5;
 const stab=[atkForm.type_1,atkForm.type_2].includes(moveType||'')?1.5:1;
 const effect=effectiveness(moveType||'normal',defForm);
 const rolls=Array.from({length:16},(_,i)=>Math.floor(Math.floor(base*stab*effect*modifier)*(.85+i*.01)));
 const hp=statsFor(defender).hp,low=Math.min(...rolls),high=Math.max(...rolls);
 const ko=high>=hp?(low>=hp?'確定一擊':'亂數一擊'):high*2>=hp?(low*2>=hp?'確定二擊':'亂數二擊'):high*3>=hp?(low*3>=hp?'確定三擊':'亂數三擊'):'無法三擊';
 return {rolls,min:low,max:high,pctMin:low/hp*100,pctMax:high/hp*100,ko,effect};
}
function Select({value,onChange,children}:{value:string;onChange:(v:string)=>void;children:React.ReactNode}){return <select value={value} onChange={e=>onChange(e.target.value)} className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white">{children}</select>}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="grid gap-1 text-xs text-slate-300"><span>{label}</span>{children}</label>}
function SidePanel({title,side,setSide,mode,damageResults}:{title:string;side:Side;setSide:(s:Side)=>void;mode:'speed'|'damage';damageResults?:({min:number;max:number;pctMin:number;pctMax:number;ko:string}|null)[]}) {
 const f=side.form?getForm(side):undefined;const actual=statsFor(side);
 const [pickerOpen,setPickerOpen]=useState(false);const [pokemonQuery,setPokemonQuery]=useState('');const [selectedTypes,setSelectedTypes]=useState<string[]>([]);
 const [movePickerSlot,setMovePickerSlot]=useState<number|null>(null);const [selectedMoveTypes,setSelectedMoveTypes]=useState<string[]>([]);const [itemPickerOpen,setItemPickerOpen]=useState(false);
 const typeLabels:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精'};
 
 const megaStone=catalog.mega_stones.find(x=>x.species_name_en===catalog.forms.find(y=>y.source_slug===side.form)?.species_name_en);
 const pickerForms=roster.filter(x=>{const q=pokemonQuery.trim().toLowerCase();const words=[x.form_name_zh_tw,x.species_name_zh_tw,x.species_name_en,x.source_slug,String(x.national_dex)].join(' ').toLowerCase();const ts=[x.type_1,x.type_2].filter(Boolean) as string[];return (!q||words.includes(q))&&selectedTypes.every(t=>ts.includes(t));});
 const availableMoves=catalog.moves.filter(m=>(catalog.learnsets[side.form]||[]).includes(m.slug)&&isDamageMove(m)&&(!selectedMoveTypes.length||selectedMoveTypes.includes(m.type||'')));
 const update=(patch:Partial<Side>)=>setSide({...side,...patch});
 const abilities=f?f.ability_slugs.map(s=>catalog.abilities.find(a=>a.slug===s)).filter(Boolean) as Entry[]:[];
 const damageRelevantItems=new Set([
  'choice-band','choice-specs','life-orb','expert-belt','muscle-band','wise-glasses','metronome',
  'assault-vest','eviolite','focus-sash','focus-band','weakness-policy',
  'charcoal','mystic-water','magnet','miracle-seed','never-melt-ice','black-belt','poison-barb',
  'soft-sand','sharp-beak','twisted-spoon','silver-powder','hard-stone','spell-tag','dragon-fang',
  'black-glasses','metal-coat','silk-scarf','pixie-plate','draco-plate','dread-plate','earth-plate',
  'fist-plate','flame-plate','icicle-plate','insect-plate','iron-plate','meadow-plate','mind-plate',
  'sky-plate','splash-plate','spooky-plate','stone-plate','toxic-plate','zap-plate',
  'adamant-orb','lustrous-orb','griseous-orb','soul-dew','thick-club','light-ball',
  'deep-sea-tooth','deep-sea-scale','throat-spray','punching-glove','loaded-dice'
 ]);
 const resistanceBerrySlugs=new Set(['occa-berry','passho-berry','wacan-berry','rindo-berry','yache-berry','chople-berry','kebia-berry','shuca-berry','coba-berry','payapa-berry','tanga-berry','charti-berry','kasib-berry','haban-berry','colbur-berry','babiri-berry','roseli-berry','chilan-berry']);
 const itemEffectText:Record<string,string>={'choice-band':'攻擊 ×1.5；使用招式後鎖定該招式，直到替換下場或失去道具','choice-specs':'特攻 ×1.5；使用招式後鎖定該招式，直到替換下場或失去道具','life-orb':'招式威力 ×1.3；造成傷害後損失最大 HP 的 1/10','expert-belt':'效果絕佳招式威力 ×1.2','muscle-band':'物理招式威力 ×1.1','wise-glasses':'特殊招式威力 ×1.1','assault-vest':'特防 ×1.5；不能使用變化招式','charcoal':'火屬性招式威力 ×1.2','mystic-water':'水屬性招式威力 ×1.2','magnet':'電屬性招式威力 ×1.2','miracle-seed':'草屬性招式威力 ×1.2','never-melt-ice':'冰屬性招式威力 ×1.2','black-belt':'格鬥屬性招式威力 ×1.2','poison-barb':'毒屬性招式威力 ×1.2','soft-sand':'地面屬性招式威力 ×1.2','sharp-beak':'飛行屬性招式威力 ×1.2','twisted-spoon':'超能力屬性招式威力 ×1.2','silver-powder':'蟲屬性招式威力 ×1.2','hard-stone':'岩石屬性招式威力 ×1.2','spell-tag':'幽靈屬性招式威力 ×1.2','dragon-fang':'龍屬性招式威力 ×1.2','black-glasses':'惡屬性招式威力 ×1.2','metal-coat':'鋼屬性招式威力 ×1.2','silk-scarf':'一般屬性招式威力 ×1.2','pixie-plate':'妖精屬性招式威力 ×1.2','draco-plate':'龍屬性招式威力 ×1.2','dread-plate':'惡屬性招式威力 ×1.2','earth-plate':'地面屬性招式威力 ×1.2','fist-plate':'格鬥屬性招式威力 ×1.2','flame-plate':'火屬性招式威力 ×1.2','icicle-plate':'冰屬性招式威力 ×1.2','insect-plate':'蟲屬性招式威力 ×1.2','iron-plate':'鋼屬性招式威力 ×1.2','meadow-plate':'草屬性招式威力 ×1.2','mind-plate':'超能力屬性招式威力 ×1.2','sky-plate':'飛行屬性招式威力 ×1.2','splash-plate':'水屬性招式威力 ×1.2','spooky-plate':'幽靈屬性招式威力 ×1.2','stone-plate':'岩石屬性招式威力 ×1.2','toxic-plate':'毒屬性招式威力 ×1.2','zap-plate':'電屬性招式威力 ×1.2','adamant-orb':'帝牙盧卡攜帶：鋼／龍招式威力 ×1.2','lustrous-orb':'帕路奇亞攜帶：水／龍招式威力 ×1.2','griseous-orb':'騎拉帝納攜帶：幽靈／龍招式威力 ×1.2','occa-berry':'受到效果絕佳火招式攻擊時傷害減半；消耗型','passho-berry':'受到效果絕佳水招式攻擊時傷害減半；消耗型','wacan-berry':'受到效果絕佳電招式攻擊時傷害減半；消耗型','rindo-berry':'受到效果絕佳草招式攻擊時傷害減半；消耗型','yache-berry':'受到效果絕佳冰招式攻擊時傷害減半；消耗型','chople-berry':'受到效果絕佳格鬥招式攻擊時傷害減半；消耗型','kebia-berry':'受到效果絕佳毒招式攻擊時傷害減半；消耗型','shuca-berry':'受到效果絕佳地面招式攻擊時傷害減半；消耗型','coba-berry':'受到效果絕佳飛行招式攻擊時傷害減半；消耗型','payapa-berry':'受到效果絕佳超能力招式攻擊時傷害減半；消耗型','tanga-berry':'受到效果絕佳蟲招式攻擊時傷害減半；消耗型','charti-berry':'受到效果絕佳岩石招式攻擊時傷害減半；消耗型','kasib-berry':'受到效果絕佳幽靈招式攻擊時傷害減半；消耗型','haban-berry':'受到效果絕佳龍招式攻擊時傷害減半；消耗型','colbur-berry':'受到效果絕佳惡招式攻擊時傷害減半；消耗型','babiri-berry':'受到效果絕佳鋼招式攻擊時傷害減半；消耗型','roseli-berry':'受到效果絕佳妖精招式攻擊時傷害減半；消耗型','chilan-berry':'受到一般招式攻擊時傷害減半；消耗型','thick-club':'卡拉卡拉／嘎啦嘎啦攜帶時，攻擊 ×2','light-ball':'皮卡丘攜帶時，攻擊與特攻 ×2','deep-sea-tooth':'珍珠貝攜帶時，特攻 ×2','deep-sea-scale':'珍珠貝攜帶時，特防 ×2','throat-spray':'使用聲音類招式後特攻提升 1 階；消耗型','punching-glove':'拳類招式威力 ×1.1，且不觸發接觸效果','loaded-dice':'多段攻擊招式的段數分布偏向 4～5 段','metronome':'連續使用同一招式：第 2 次威力 ×1.2、第 3 次 ×1.4，最高 ×2；中斷即重置'};
 const items=mode==='speed'?catalog.items.filter(i=>i.slug==='choice-scarf'):catalog.items.filter(i=>{
  const mega=catalog.mega_stones.find(x=>x.item_slug===i.slug);
  if(mega)return !side.mega&&mega.species_name_en===f?.species_name_en;
  return damageRelevantItems.has(i.slug)||resistanceBerrySlugs.has(i.slug);
 });
 return <section className="rounded-2xl border border-white/15 bg-slate-950/85 p-4 text-white">
  <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">{title}</h2><span className="rounded-full bg-cyan-300/15 px-2 py-1 text-xs text-cyan-200">{f?.form_name_zh_tw}</span></div>
  <div className="text-xs text-slate-300"><span>寶可夢</span><button type="button" onClick={()=>{setPokemonQuery("");setSelectedTypes([]);setPickerOpen(true);}} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-white/15 bg-slate-900 p-3 text-left hover:border-cyan-300">{f?.sprite_url&&<img src={f.sprite_url} alt="" className="h-14 w-14 object-contain"/>}<span className="min-w-0 flex-1"><strong className="block text-sm text-white">{f?.form_name_zh_tw||"選擇寶可夢"}</strong><span className="text-[10px] text-slate-400">{f?.species_name_en||"搜尋名稱或依屬性篩選"}</span><span className="mt-1 flex gap-1">{[f?.type_1,f?.type_2].filter(Boolean).map(t=><span key={t} className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{background:typeColors[t||""]||"#777"}}>{typeLabels[t||""]||t}</span>)}</span></span><span className="rounded-lg bg-cyan-300 px-3 py-2 text-xs font-bold text-slate-950">選擇</span></button></div>
  {megaStone&&<label className="mt-2 flex items-center gap-2 rounded-lg border border-fuchsia-300/20 bg-fuchsia-300/5 p-2 text-xs text-fuchsia-100"><input type="checkbox" checked={side.mega} onChange={e=>{const nextMega=e.target.checked;const target=nextMega?catalog.forms.find(x=>x.source_slug===megaStone.mega_form_slug):catalog.forms.find(x=>x.source_slug===side.form);update({mega:nextMega,item:"",ability:target?.ability_slugs[0]||"",moves:side.moves});}}/>啟用 Mega 進化</label>}
  {pickerOpen&&<div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#07101f]/85 p-3 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)setPickerOpen(false);}}><section className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white shadow-2xl"><header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-cyan-300">POKÉMON SELECTOR</p><h3 className="text-lg font-black">選擇寶可夢</h3></div><button type="button" onClick={()=>setPickerOpen(false)} className="rounded-lg px-3 py-2 text-sm text-slate-300">關閉 ✕</button></header><div className="space-y-3 border-b border-white/10 p-4"><input autoFocus value={pokemonQuery} onChange={e=>setPokemonQuery(e.target.value)} placeholder="搜尋中文、英文名稱、圖鑑編號或形態…" className="w-full rounded-xl border border-white/15 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-300"/><div><div className="mb-2 flex items-center justify-between"><span className="text-xs font-bold text-slate-300">屬性篩選（可複選）</span><button type="button" onClick={()=>setSelectedTypes([])} className="text-xs text-cyan-200">清除篩選</button></div><div className="flex flex-wrap gap-1.5">{Object.entries(typeLabels).map(([key,label])=><button key={key} type="button" onClick={()=>setSelectedTypes(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key])} className={"inline-flex items-center gap-1.5 rounded-lg border-2 border-slate-950 px-3 py-1.5 text-xs font-extrabold text-white shadow-md "+(selectedTypes.includes(key)?"ring-2 ring-white ring-offset-1 ring-offset-slate-950":"")} style={{background:typeColors[key]||"#64748b"}}><TeraTypeIcon type={key} size={18}/>{label}</button>)}</div></div><p className="text-xs text-slate-400">符合條件：{pickerForms.length} 隻 · {selectedTypes.length?selectedTypes.map(t=>typeLabels[t]).join(" + "):"全部屬性"}</p></div><div className="min-h-0 flex-1 overflow-y-auto p-3"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{pickerForms.map(x=><button key={x.source_slug} type="button" onClick={()=>{update({form:x.source_slug,mega:false,item:"",ability:x.ability_slugs[0]||"",moves:["","","",""]});setPickerOpen(false);}} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-slate-900 p-3 text-left hover:border-cyan-300"><img src={x.sprite_url} alt="" loading="lazy" className="h-16 w-16 shrink-0 object-contain"/><span className="min-w-0 flex-1"><span className="block text-[10px] text-slate-500">No. {String(x.national_dex).padStart(3,"0")}</span><strong className="block truncate text-sm">{x.form_name_zh_tw}</strong><span className="block truncate text-[10px] text-slate-400">{x.species_name_en}</span><span className="mt-1 flex gap-1">{[x.type_1,x.type_2].filter(Boolean).map(t=><span key={t} className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{background:typeColors[t||""]||"#777"}}>{typeLabels[t||""]||t}</span>)}</span></span></button>)}</div>{pickerForms.length===0&&<p className="p-8 text-center text-sm text-slate-400">沒有符合條件的寶可夢。</p>}</div></section></div>}
  {movePickerSlot!==null&&<div className="fixed inset-0 z-[130] flex items-center justify-center bg-[#07101f]/85 p-3 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)setMovePickerSlot(null);}}><section className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#0b1730] text-white"><header className="flex items-center justify-between border-b border-white/10 px-4 py-3"><h3 className="font-black">選擇招式 · 第 {movePickerSlot+1} 招</h3><button type="button" onClick={()=>setMovePickerSlot(null)} className="text-sm text-slate-300">關閉 ✕</button></header><div className="border-b border-white/10 p-3"><div className="mb-2 flex items-center justify-between text-xs"><span>招式屬性篩選（可複選）</span><button type="button" onClick={()=>setSelectedMoveTypes([])} className="text-cyan-200">清除</button></div><div className="flex flex-wrap gap-1.5">{Object.entries(typeLabels).map(([key,label])=><button key={key} type="button" onClick={()=>setSelectedMoveTypes(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key])} className={"inline-flex items-center gap-1.5 rounded-lg border-2 border-slate-950 px-3 py-1.5 text-xs font-extrabold text-white shadow-md "+(selectedMoveTypes.includes(key)?"ring-2 ring-white ring-offset-1 ring-offset-slate-950":"")} style={{background:typeColors[key]||"#64748b"}}><TeraTypeIcon type={key} size={18}/>{label}</button>)}</div><p className="mt-2 text-xs text-slate-400">符合條件：{availableMoves.length} 招 · 僅顯示目前寶可夢可學的傷害招式</p></div><div className="min-h-0 flex-1 overflow-y-auto p-3"><div className="grid gap-2 sm:grid-cols-2">{availableMoves.map(m=><button key={m.slug} type="button" onClick={()=>{update({moves:side.moves.map((x,j)=>j===movePickerSlot?m.slug:x)});setMovePickerSlot(null);}} className="rounded-xl border border-white/10 bg-slate-900 p-3 text-left hover:border-cyan-300"><div className="flex items-center justify-between gap-2"><strong>{m.name_zh_tw}</strong><span className="inline-flex items-center gap-1 rounded-md border-2 border-slate-950 px-2 py-1 text-[10px] font-extrabold text-white shadow" style={{background:typeColors[getEffectiveMoveType(m,side.ability)]||"#64748b"}}><TeraTypeIcon type={getEffectiveMoveType(m,side.ability)} size={15}/>{typeZh[getEffectiveMoveType(m,side.ability)]||getEffectiveMoveType(m,side.ability)}</span></div><p className="mt-1 text-[10px] text-slate-400">{m.name_en}</p><p className="mt-2 text-xs text-slate-300">{m.category==="physical"?"物理":m.category==="special"?"特殊":"變化"} · 威力 {m.power??"—"} · 命中 {m.accuracy??"—"} · PP {m.pp??"—"}</p><p className="mt-1 text-[10px] text-cyan-200">{getMoveTraitText(m).join(' · ')||'無特殊招式標籤'}</p></button>)}</div>{availableMoves.length===0&&<p className="p-8 text-center text-sm text-slate-400">沒有符合條件的招式。</p>}</div></section></div>}
  {f?.sprite_url&&<img src={f.sprite_url} alt={f.species_name_zh_tw} className="mx-auto my-2 h-24 w-24 object-contain"/>}
  {mode==='damage'&&(  <div className="mt-3 rounded-xl border border-cyan-300/20 bg-slate-900/80 p-3"><div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-bold text-cyan-200">招式配置</h3><span className="text-[10px] text-slate-400">最多 4 招</span></div><div className="grid gap-2 sm:grid-cols-2">{[0,1,2,3].map(i=>{const chosen=catalog.moves.find(m=>m.slug===side.moves[i]);const result=damageResults?.[i];return <div key={i} className="min-w-0 rounded-lg border border-white/10 bg-slate-950/70 p-2"><div className="mb-1 flex min-h-5 items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-300">{result&&chosen?chosen.name_zh_tw:"招式 "+(i+1)}</span>{result&&chosen&&<span className="shrink-0 text-xs font-bold text-fuchsia-300">{result.min}–{result.max} 傷害</span>}</div><button type="button" onClick={()=>{setSelectedMoveTypes([]);setMovePickerSlot(i);}} className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-left text-sm"><span className="truncate">{chosen?chosen.name_zh_tw+" · "+(typeZh[getEffectiveMoveType(chosen,side.ability)]||getEffectiveMoveType(chosen,side.ability))+" · 威力 "+(chosen.power??"—"):"選擇招式…"}</span><span className="shrink-0 text-xs text-cyan-200">挑選</span></button>{result&&chosen&&<><div className="mt-1 flex items-center justify-between text-[10px] text-slate-400"><span>{result.pctMin.toFixed(1)}–{result.pctMax.toFixed(1)}% HP</span><span>{result.ko}</span></div><p className="mt-1 text-[10px] text-cyan-200">{getMoveTraitText(chosen).join(' · ')||'無特殊招式標籤'}</p></>}</div>})}</div></div>)}
  <div className="grid grid-cols-2 gap-2">
   <Field label="性格"><Select value={side.nature} onChange={v=>update({nature:v})}>{natures.map(n=><option key={n.slug} value={n.slug}>{n.name_zh_tw}（{n.stat_up&&n.stat_down?statNames[n.stat_up as Stat]+' ↑ / '+statNames[n.stat_down as Stat]+' ↓':'無能力修正'}）</option>)}</Select><span className="mt-1 text-[11px] text-cyan-200">性格效果：{(()=>{const n=getNature(side.nature);return n?.stat_up&&n?.stat_down?statNames[n.stat_up as Stat]+' ×1.1／'+statNames[n.stat_down as Stat]+' ×0.9':'無能力修正';})()}</span></Field>
   <Field label="特性"><Select value={side.ability} onChange={v=>update({ability:v})}>{abilities.map(a=><option key={a.slug} value={a.slug}>{abilityDisplayName(a)}</option>)}</Select>{side.ability&&<span className="mt-1 text-[11px] leading-5 text-cyan-200">特性效果：{catalog.abilities.find(a=>a.slug===side.ability)?.description||'圖鑑未提供特性說明'}{mode==='speed'&&(({chlorophyll:'；晴天時速度 ×2','swift-swim':'；雨天時速度 ×2','sand-rush':'；沙暴時速度 ×2','slush-rush':'；雪天時速度 ×2',unburden:'；道具消耗後速度 ×2','quick-feet':'；異常狀態時速度 ×1.5，且不受麻痺減速','surge-surfer':'；電氣場地時速度 ×2'} as Record<string,string>)[resolveAbilitySlug(side.ability)]||'')}</span>}</Field>
   <Field label="持有物"><div className="relative"><button type="button" onClick={()=>setItemPickerOpen(v=>!v)} className="flex min-h-[42px] w-full items-center gap-2 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-left text-sm">{side.item&&<img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${side.item}.png`} alt="" className="h-7 w-7 shrink-0 object-contain"/>}<span className="min-w-0 flex-1 truncate">{catalog.items.find(i=>i.slug===side.item)?.name_zh_tw||'無'}</span><span className="text-slate-400">⌄</span></button>{itemPickerOpen&&<div className="absolute left-0 right-0 z-[90] mt-1 max-h-[min(65vh,480px)] overflow-y-auto rounded-xl border border-white/15 bg-[#0b1730] p-2 shadow-2xl"><button type="button" onClick={()=>{update({item:''});setItemPickerOpen(false);}} className="mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/10">無持有物</button>{mode==='speed'?items.map(i=><button key={i.slug} type="button" onClick={()=>{update({item:i.slug});setItemPickerOpen(false);}} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/10"><img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${i.slug}.png`} alt="" loading="lazy" className="h-8 w-8 shrink-0 object-contain"/><span className="min-w-0"><strong className="block text-xs">{i.name_zh_tw}</strong><span className="block text-[10px] leading-4 text-slate-400">速度 ×1.5</span></span></button>):<><p className="px-2 py-1 text-[10px] font-bold tracking-wide text-emerald-300">增傷類道具</p>{items.filter(i=>['choice-band','choice-specs','life-orb','expert-belt','muscle-band','wise-glasses','charcoal','mystic-water','magnet','miracle-seed','never-melt-ice','black-belt','poison-barb','soft-sand','sharp-beak','twisted-spoon','silver-powder','hard-stone','spell-tag','dragon-fang','black-glasses','metal-coat','silk-scarf','pixie-plate','draco-plate','dread-plate','earth-plate','fist-plate','flame-plate','icicle-plate','insect-plate','iron-plate','meadow-plate','mind-plate','sky-plate','splash-plate','spooky-plate','stone-plate','toxic-plate','zap-plate','adamant-orb','lustrous-orb','griseous-orb'].includes(i.slug)).map(i=><button key={i.slug} type="button" onClick={()=>{update({item:i.slug});setItemPickerOpen(false);}} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/10"><img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${i.slug}.png`} alt="" loading="lazy" className="h-8 w-8 shrink-0 object-contain"/><span className="min-w-0"><strong className="block text-xs">{i.name_zh_tw}</strong><span className="block text-[10px] leading-4 text-slate-400">{itemEffectText[i.slug]||'依道具效果觸發'}</span></span></button>)}<p className="mt-2 px-2 py-1 text-[10px] font-bold tracking-wide text-amber-300">減傷／防禦類道具</p>{items.filter(i=>['assault-vest',...Array.from(resistanceBerrySlugs)].includes(i.slug)).map(i=><button key={i.slug} type="button" onClick={()=>{update({item:i.slug});setItemPickerOpen(false);}} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/10"><img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${i.slug}.png`} alt="" loading="lazy" className="h-8 w-8 shrink-0 object-contain"/><span className="min-w-0"><strong className="block text-xs">{i.name_zh_tw}</strong><span className="block text-[10px] leading-4 text-slate-400">{itemEffectText[i.slug]||'依道具效果觸發'}</span></span></button>)}</>}</div>}</div></Field>
   <Field label="狀態"><Select value={side.status} onChange={v=>update({status:v})}><option value="normal">正常</option>{mode==='damage'&&<option value="burn">灼傷</option>}{mode==='speed'&&<><option value="burn">灼傷</option><option value="poison">中毒</option><option value="sleep">睡眠</option></>}<option value="paralysis">麻痺</option></Select></Field>
  </div>
  <div className="mt-3 space-y-2"><div className="flex justify-between text-xs font-semibold"><span>{mode==='speed'?'速度 SP 調整':'能力值調整（SP）'}</span><span>{mode==='speed'?side.sp.spe:Object.values(side.sp).reduce((s,v)=>s+v,0)} / {mode==='speed'?'32':'66'}</span></div>
   {(mode==='speed'?(['spe'] as Stat[]):statKeys).map(k=><div key={k} className="grid grid-cols-[42px_1fr_36px_42px] items-center gap-2 text-xs"><span>{statNames[k]}</span><input type="range" min="0" max={mode==='speed'?32:32} value={side.sp[k]} onChange={e=>{const requested=Number(e.target.value);const usedByOthers=Object.entries(side.sp).filter(([key])=>key!==k).reduce((s,[,v])=>s+v,0);const available=Math.max(0,66-usedByOthers);update({sp:{...side.sp,[k]:Math.min(requested,available)}});}} className="w-full touch-none accent-emerald-400" style={{touchAction:"none"}}/><span className="text-right tabular-nums">{side.sp[k]}</span><b className="text-right text-emerald-300">{actual[k]}</b></div>)}
  </div>
  <div className="mt-3 grid grid-cols-3 gap-2">{(mode==='speed'?(['spe'] as Stat[]):(['atk','def','spa','spd','spe'] as Stat[])).map(k=><Field key={k} label={statNames[k]+'階級'}><Select value={String(side.boost[k])} onChange={v=>update({boost:{...side.boost,[k]:Number(v)}})}>{Array.from({length:13},(_,i)=>i-6).map(v=><option key={v} value={v}>{v>0?'+'+v:v}</option>)}</Select></Field>)}</div>
  {mode==='damage'&&<Field label="目前 HP (%)"><input type="number" min="1" max="100" value={side.hp} onChange={e=>update({hp:Math.max(1,Math.min(100,Number(e.target.value)||1))})} className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2"/></Field>}
 </section>;
}
export function BattleTools({mode='speed'}:{mode?:'speed'|'damage'}){
 const tab=mode;
 const [left,setLeft]=useState<Side>(emptySide),[right,setRight]=useState<Side>(emptySide);
 const [weather,setWeather]=useState('none'),[terrain,setTerrain]=useState('none'),[tailwind,setTailwind]=useState(false);
 const [battleFormat,setBattleFormat]=useState<'singles'|'doubles'>('doubles');
 const [leftScreen,setLeftScreen]=useState('none');const [rightScreen,setRightScreen]=useState('none');const [leftHelping,setLeftHelping]=useState(false);const [rightHelping,setRightHelping]=useState(false);const [leftCritical,setLeftCritical]=useState(false);const [rightCritical,setRightCritical]=useState(false);const [leftFriendGuard,setLeftFriendGuard]=useState(false);const [rightFriendGuard,setRightFriendGuard]=useState(false);const [query,setQuery]=useState('');
 const leftSpeed=calcSpeed(left,weather,terrain,tailwind);
 const speedRows=useMemo(()=>{
  const megaForms=catalog.mega_stones.map(stone=>catalog.forms.find(f=>f.source_slug===stone.mega_form_slug)).filter((f):f is Form=>Boolean(f));
  const allForms=[...roster,...megaForms.filter(f=>!roster.some(r=>r.source_slug===f.source_slug))];
  return allForms.map(f=>{const base=f.base_stats.spe||0;const zeroSpeed=Math.floor((base+20)*0.9);const neutral=base+20;const fullNeutral=base+51;const natureSpeed=Math.floor(fullNeutral*1.1);return {f,zeroSpeed,neutral,fullNeutral,natureSpeed,scarf:Math.floor(natureSpeed*1.5),double:natureSpeed*2};}).sort((a,b)=>b.natureSpeed-a.natureSpeed);
 },[]);
 const filtered=speedRows.filter(x=>!query||[x.f.species_name_zh_tw,x.f.species_name_en,x.f.form_name_zh_tw,String(x.neutral),String(x.zeroSpeed),String(x.fullNeutral),String(x.natureSpeed),...statKeys.map(k=>String(x.f.base_stats[k]??0))].join(' ').toLowerCase().includes(query.toLowerCase()));
 return <div className="space-y-5">
  <header><p className="text-xs font-bold tracking-[.2em] text-cyan-300">BATTLE ANALYSIS</p><h1 className="mt-2 text-3xl font-black">{tab==='speed'?'速度線':'傷害計算器'}</h1><p className="mt-2 text-sm text-slate-400">使用 M-D 圖鑑資料進行即時計算；不會寫入資料庫。</p></header>

  {tab==='damage'&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-950/85 p-4"><Field label="對戰形式"><Select value={battleFormat} onChange={v=>setBattleFormat(v as 'singles'|'doubles')}><option value="singles">單打</option><option value="doubles">雙打</option></Select></Field><p className="mt-2 text-xs text-slate-400">{battleFormat==='doubles'?'雙打模式：可套用幫助與友情防守；減傷壁採雙打倍率。':'單打模式：不套用幫助與友情防守；減傷壁採單打倍率。'}</p></section>}
  {tab==='speed'?<SidePanel title="速度線設定" side={left} setSide={setLeft} mode="speed"/>:<div className="grid gap-4 xl:grid-cols-2"><SidePanel title="我方" side={left} setSide={setLeft} mode="damage" damageResults={left.moves.map(slug=>{const m=catalog.moves.find(x=>x.slug===slug);return m?calculateDamage(left,right,m,weather,terrain,rightScreen,leftHelping,leftCritical,rightFriendGuard,battleFormat):null;})}/><SidePanel title="對方" side={right} setSide={setRight} mode="damage" damageResults={right.moves.map(slug=>{const m=catalog.moves.find(x=>x.slug===slug);return m?calculateDamage(right,left,m,weather,terrain,leftScreen,rightHelping,rightCritical,leftFriendGuard,battleFormat):null;})}/></div>}
  <section className="rounded-2xl border border-white/15 bg-slate-950/85 p-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <Field label="天氣"><Select value={weather} onChange={setWeather}><option value="none">無天氣</option><option value="sun">大晴天</option><option value="rain">下雨</option><option value="sand">沙暴</option><option value="snow">下雪</option></Select></Field>
    {tab==='damage'&&<Field label="場地"><Select value={terrain} onChange={setTerrain}><option value="none">無場地</option><option value="electric">電氣場地</option><option value="grass">青草場地</option><option value="psychic">精神場地</option><option value="misty">薄霧場地</option></Select></Field>}
    {tab==='speed'&&<Field label="速度狀態"><Select value={tailwind?'tailwind':'normal'} onChange={v=>setTailwind(v==='tailwind')}><option value="normal">正常</option><option value="tailwind">我方順風</option></Select></Field>}{tab==='speed'&&<Field label="場地"><Select value={terrain} onChange={setTerrain}><option value="none">無場地</option><option value="electric">電氣場地</option><option value="grass">青草場地</option><option value="psychic">精神場地</option><option value="misty">薄霧場地</option></Select></Field>}
   </div>
   {tab==='speed'?(left.form?<div className="mt-4 rounded-xl bg-slate-900 p-3"><p className="text-xs text-slate-400">目前設定最終速度</p><p className="mt-1 text-2xl font-black text-emerald-300">{leftSpeed.value}</p><p className="text-xs text-slate-500">基礎實數 {leftSpeed.base} · 速度倍率 ×{leftSpeed.mult}</p>{leftSpeed.effects.length>0&&<div className="mt-2 space-y-1">{leftSpeed.effects.map(effect=><p key={effect} className="text-xs text-cyan-200">• {effect}</p>)}</div>}</div>:<div className="mt-4 rounded-xl bg-slate-900 p-3 text-sm text-slate-400">請先選擇寶可夢，再計算最終速度。</div>):
   <div className="mt-4 space-y-4">
    <div className="grid gap-3 md:grid-cols-2 text-xs text-slate-300">
     <div className="rounded-xl border border-cyan-300/20 bg-slate-900/70 p-3"><h3 className="mb-2 font-bold text-cyan-200">我方狀態</h3><div className="flex flex-wrap gap-x-4 gap-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={leftCritical} onChange={e=>setLeftCritical(e.target.checked)}/>我方攻擊要害</label><label className={"flex items-center gap-2 "+(battleFormat==="singles"?"opacity-40":"")}><input type="checkbox" disabled={battleFormat==="singles"} checked={leftHelping} onChange={e=>setLeftHelping(e.target.checked)}/>我方使用幫助</label><label className={"flex items-center gap-2 "+(battleFormat==="singles"?"opacity-40":"")}><input type="checkbox" disabled={battleFormat==="singles"} checked={leftFriendGuard} onChange={e=>setLeftFriendGuard(e.target.checked)}/>我方受到攻擊時有友情防守</label></div><Field label="我方減傷壁"><Select value={leftScreen} onChange={setLeftScreen}><option value="none">無</option><option value="reflect">反射壁</option><option value="light">光牆</option><option value="aurora">極光幕</option></Select></Field></div>
     <div className="rounded-xl border border-fuchsia-300/20 bg-slate-900/70 p-3"><h3 className="mb-2 font-bold text-fuchsia-200">對方狀態</h3><div className="flex flex-wrap gap-x-4 gap-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={rightCritical} onChange={e=>setRightCritical(e.target.checked)}/>對方攻擊要害</label><label className={"flex items-center gap-2 "+(battleFormat==="singles"?"opacity-40":"")}><input type="checkbox" disabled={battleFormat==="singles"} checked={rightHelping} onChange={e=>setRightHelping(e.target.checked)}/>對方使用幫助</label><label className={"flex items-center gap-2 "+(battleFormat==="singles"?"opacity-40":"")}><input type="checkbox" disabled={battleFormat==="singles"} checked={rightFriendGuard} onChange={e=>setRightFriendGuard(e.target.checked)}/>對方受到攻擊時有友情防守</label></div><Field label="對方減傷壁"><Select value={rightScreen} onChange={setRightScreen}><option value="none">無</option><option value="reflect">反射壁</option><option value="light">光牆</option><option value="aurora">極光幕</option></Select></Field></div>
     </div>
   </div>}
    {tab==='damage'&&battleFormat==='singles'&&<p className="mt-2 text-[11px] text-amber-200">單打模式：幫助與友情防守不會生效；要害及減傷壁仍可正常計算。</p>}
  </section>
  {tab==='speed'&&<section className="rounded-2xl border border-white/15 bg-slate-950/85 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">M-D 速度線列表</h2><p className="text-xs text-slate-400">包含一般形態與超級進化形態；速度參考值：減速性格 0 SP、零速 0 SP、滿速 252 SP、極速 252 SP；圍巾與順風以極速為基準。</p></div><div className="relative"><Search size={15} className="absolute left-3 top-2.5 text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜尋寶可夢" className="rounded-lg border border-white/15 bg-slate-900 py-2 pl-9 pr-3 text-sm"/></div></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-2">寶可夢／形態</th><th className="p-2">速度種族值</th><th className="p-2">減速</th><th className="p-2">零速</th><th className="p-2">滿速</th><th className="p-2">極速</th><th className="p-2">圍巾</th><th className="p-2">順風</th></tr></thead><tbody>{filtered.map(x=><tr key={x.f.source_slug} className="border-t border-white/10"><td className="p-2"><div className="flex items-center gap-2">{x.f.sprite_url&&<img src={x.f.sprite_url} className="h-9 w-9 object-contain" alt=""/>}<span>{x.f.species_name_zh_tw}{x.f.form_name_zh_tw!==x.f.species_name_zh_tw?"（"+x.f.form_name_zh_tw+"）":""}</span>{catalog.mega_stones.some(s=>s.mega_form_slug===x.f.source_slug)&&<span className="whitespace-nowrap rounded bg-fuchsia-400/15 px-1.5 py-0.5 text-[10px] text-fuchsia-200">Mega</span>}</div></td><td className="p-2 font-semibold text-cyan-200 tabular-nums">{x.f.base_stats.spe??0}</td><td className="p-2 tabular-nums">{x.zeroSpeed}</td><td className="p-2 tabular-nums">{x.neutral}</td><td className="p-2 tabular-nums">{x.fullNeutral}</td><td className="p-2 font-semibold text-emerald-300 tabular-nums">{x.natureSpeed}</td><td className="p-2 tabular-nums">{x.scarf}</td><td className="p-2 tabular-nums">{x.double}</td></tr>)}</tbody></table></div></section>}
  <p className="text-xs leading-6 text-slate-500">計算說明：目前為通用第九世代傷害公式估算，已加入常見防禦特性（厚脂肪、耐熱、水泡、冰鱗粉、毛茸茸、過濾／堅硬岩石／稜鏡裝甲、多重鱗片／幻影防守）及友情防守。友情防守以受擊方隊友存在為條件，減傷 25%；仍有部分 Champions 專屬效果及招式例外待驗證。</p>
 </div>;
}
