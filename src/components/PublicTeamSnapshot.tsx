import rawCatalog from '../data/champions-md-catalog.json';

type Entry={slug:string;name_zh_tw:string;name_en:string;type?:string};
type Form={source_slug:string;species_name_en:string;form_name_zh_tw:string;sprite_url:string;type_1:string;type_2:string|null};
const catalog=rawCatalog as unknown as {forms:Form[];moves:Entry[];abilities:Entry[];items:Entry[];natures:Entry[]};
const typeLabels:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精'};
const typeColors:Record<string,string>={normal:'#A8A77A',fire:'#EE8130',water:'#6390F0',electric:'#F7D02C',grass:'#7AC74C',ice:'#96D9D6',fighting:'#C22E28',poison:'#A33EA1',ground:'#E2BF65',flying:'#A98FF3',psychic:'#F95587',bug:'#A6B91A',rock:'#B6A136',ghost:'#735797',dragon:'#6F35FC',dark:'#705746',steel:'#B7B7CE',fairy:'#D685AD'};
type Pokemon={species:string;form?:string;nickname?:string;item?:string;ability?:string;nature?:string;moves?:string[]};
type Team={pokemon?:Pokemon[];partner_team?:Team;duo_team_name?:string};
function translated(entries:Entry[],slug?:string,empty='未設定'){return slug?entries.find(x=>x.slug===slug)?.name_zh_tw||slug:empty;}

function TeamColumn({team,label}:{team:Team;label:string}){
 const pokemon=team?.pokemon||[];
 return <div className="mt-3">
  <p className="mb-2 text-xs font-bold text-cyan-200">{label}</p>
  <div className="grid gap-2 sm:grid-cols-2">{pokemon.map((p,index)=>{
   const form=catalog.forms.find(x=>x.source_slug===p.form&&x.species_name_en===p.species)||catalog.forms.find(x=>x.species_name_en===p.species);
   const moves=(p.moves||[]).filter(Boolean).map(slug=>catalog.moves.find(x=>x.slug===slug)).filter((x):x is Entry=>Boolean(x));
   return <article key={index} className="flex min-w-0 gap-2 rounded-lg border border-white/10 bg-slate-900 p-2.5">
    {form?.sprite_url&&<img src={form.sprite_url} alt={form.form_name_zh_tw} loading="lazy" className="h-16 w-16 shrink-0 object-contain"/>}
    <div className="min-w-0 flex-1 text-xs">
     <strong className="block text-sm text-white">{index+1}. {form?.form_name_zh_tw||p.species}{p.nickname?' · '+p.nickname:''}</strong>
     <p className="mt-1 text-slate-300">特性：{translated(catalog.abilities,p.ability)}</p>
     <p className="text-slate-300">性格：{translated(catalog.natures,p.nature)}</p>
     <p className="text-slate-300">道具：{translated(catalog.items,p.item,'不攜帶')}</p>
     <div className="mt-2 flex flex-wrap gap-1">{moves.map((move,i)=><span key={i} className="rounded-md px-2 py-1 font-semibold text-white" style={{background:typeColors[move.type||'']||'#64748b'}}>{move.name_zh_tw} · {typeLabels[move.type||'']||'—'}</span>)}</div>
    </div>
   </article>;
  })}</div>
 </div>;
}

export function PublicTeamSnapshot({teamData,title='查看隊伍完整配置'}:{teamData:Team;title?:string}){
 return <details className="mt-3 rounded-lg border border-cyan-300/15 bg-slate-950/60 p-3">
  <summary className="cursor-pointer text-xs font-semibold text-cyan-200">{title}</summary>
  {teamData?.duo_team_name&&<p className="mt-3 text-sm font-bold text-violet-200">雙人隊伍：{teamData.duo_team_name}</p>}
  <TeamColumn team={teamData} label={teamData?.duo_team_name?'隊長隊伍':'對手隊伍'}/>
  {teamData?.partner_team&&<TeamColumn team={teamData.partner_team} label="隊友隊伍"/>}
 </details>;
}
