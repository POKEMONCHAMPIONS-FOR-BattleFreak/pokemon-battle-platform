const labels:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精'};
const colors:Record<string,string>={normal:'#858585',fire:'#ef4b20',water:'#1689df',electric:'#f2c900',grass:'#29ad35',ice:'#25b9d4',fighting:'#f39a00',poison:'#8735c8',ground:'#a77a32',flying:'#83bce9',psychic:'#e94c78',bug:'#8aa91b',rock:'#9a9b59',ghost:'#6e367d',dragon:'#3848c9',dark:'#333238',steel:'#54a9c2',fairy:'#e66bda'};
const typeIds:Record<string,number>={normal:1,fighting:2,flying:3,poison:4,ground:5,rock:6,bug:7,ghost:8,steel:9,fire:10,water:11,grass:12,electric:13,psychic:14,ice:15,dragon:16,dark:17,fairy:18};
export const teraTypeColor=(type:string)=>{const key=Object.keys(labels).find(k=>labels[k]===type)||type.toLowerCase();return colors[key]||'#64748b';};
export function TeraTypeIcon({type,size=22,className=''}:{type:string;size?:number;className?:string}){
 const key=Object.keys(labels).find(k=>labels[k]===type)||type.toLowerCase();
 const label=labels[key]||type;
 const id=typeIds[key];
 return <span title={label+'屬性'} aria-label={label+'屬性'} className={'inline-flex shrink-0 items-center justify-center overflow-hidden '+className} style={{width:size,height:size,background:colors[key]||'#64748b',borderRadius:Math.max(3,size*.16)}}>
  {id ? <img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/types/generation-ix/scarlet-violet/small/Tera/${id}.png`} alt="" width={size*.82} height={size*.82} className="object-contain" loading="lazy"/> : <span className="text-white">◇</span>}
 </span>;
}
