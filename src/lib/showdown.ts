import { emptyPokemonSet, type PokemonSet, type TeamData } from './db';

const stats = {hp:'hp',atk:'atk',def:'def',spa:'spa',spd:'spd',spe:'spe'} as const;

export function parseShowdownTeam(text:string):TeamData {
  const blocks=text.trim().split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean).slice(0,6);
  const pokemon:PokemonSet[]=blocks.map(block=>{
    const lines=block.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const set=emptyPokemonSet();
    const first=lines.shift()||'';
    const head=first.split('@');
    const speciesPart=head[0].trim();
    set.item=(head[1]||'').trim();
    const match=speciesPart.match(/^(.*?)\s*\(([^)]+)\)$/);
    if(match){set.nickname=match[1].trim();set.species=match[2].trim();}
    else set.species=speciesPart;
    for(const line of lines){
      if(line.startsWith('Ability:')) set.ability=line.slice(8).trim();
      else if(line.startsWith('Level:')) set.level=Number(line.slice(6).trim())||50;
      else if(line.startsWith('Tera Type:')) set.teraType=line.slice(10).trim();
      else if(line.startsWith('- ')){const empty=set.moves.findIndex(x=>!x);if(empty>=0)set.moves[empty]=line.slice(2).trim();}
      else if(line.includes(' Nature')) set.nature=line.replace(/\s*Nature\s*/,'').trim();
      else if(line.startsWith('EVs:')){
        for(const part of line.slice(4).split('/')){const m=part.trim().match(/^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i);if(m){const key=Object.entries(stats).find(([,label])=>label.toLowerCase()===m[2].toLowerCase())?.[0] as keyof typeof stats|undefined;if(key)set.evs[key]=Number(m[1]);}}
      }
      else if(line.startsWith('IVs:')){
        for(const part of line.slice(4).split('/')){const m=part.trim().match(/^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i);if(m){const key=Object.entries(stats).find(([,label])=>label.toLowerCase()===m[2].toLowerCase())?.[0] as keyof typeof stats|undefined;if(key)set.ivs[key]=Number(m[1]);}}
      }
    }
    return set;
  });
  return {pokemon};
}
