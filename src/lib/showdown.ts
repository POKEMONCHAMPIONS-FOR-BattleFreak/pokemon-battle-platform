import { emptyPokemonSet, type PokemonSet, type TeamData, type StatPointKey } from './db';
import rawCatalog from '../data/champions-md-catalog.json';

type Entry = { slug:string; name_zh_tw:string; name_en:string };
type Form = { source_slug:string; species_name_en:string; form_name_zh_tw:string };
const catalog = rawCatalog as unknown as {
  forms:Form[]; moves:Entry[]; abilities:Entry[]; items:Entry[]; natures:Entry[];
};
const statNames:Record<string,StatPointKey> = {
  hp:'hp', atk:'atk', def:'def', spa:'spa', spd:'spd', spe:'spe',
};
const normalize = (value:string) => value.toLocaleLowerCase().replace(/[^a-z0-9]/g,'');
function lookup(entries:Entry[],value:string) {
  const key=normalize(value);
  if(!key)return '';
  return entries.find(x=>normalize(x.slug)===key||normalize(x.name_en)===key||normalize(x.name_zh_tw)===key)?.slug || '';
}
function findForm(value:string):Form|undefined {
  const key=normalize(value);
  if(!key)return undefined;
  const candidates=[key,key.replace('mega',''),key.replace('alola','alolan'),key.replace('galar','galarian'),key.replace('hisui','hisuian'),key.replace('paldea','paldean')];
  return catalog.forms.find(f=>candidates.includes(normalize(f.source_slug)) || normalize(f.source_slug).replace('mega','')===key.replace('mega',''))
    || catalog.forms.find(f=>candidates.includes(normalize(f.species_name_en)))
    || catalog.forms.find(f=>candidates.includes(normalize(f.form_name_zh_tw)));
}
// Champions stat points reproduce level-50 stat gains: the first 4 EVs
// grant 1 SP, then each additional 8 EVs grants another SP.
// Examples: 4 EV = 1 SP, 12 EV = 2 SP, 252 EV = 32 SP.
export function evToStatPoints(evs:number):number {
  if(!Number.isFinite(evs)||evs<=0)return 0;
  return Math.min(32,Math.floor((Math.floor(evs)+4)/8));
}
function parseStatLine(line:string,target:PokemonSet['statPoints']) {
  for(const segment of line.split('/')) {
    const match=segment.trim().match(/^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i);
    if(!match)continue;
    const key=statNames[match[2].toLowerCase()];
    if(key) target[key]=evToStatPoints(Number(match[1]));
  }
}
function parseBlock(block:string):PokemonSet {
  const lines=block.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const set=emptyPokemonSet();
  const first=lines.shift()||'';
  const [identity,itemPart='']=first.split('@');
  const itemName=itemPart.trim();
  if(itemName)set.item=lookup(catalog.items,itemName)||itemName;
  const match=identity.trim().match(/^(.*?)\s*\(([^)]+)\)$/);
  const nickname=match?.[1]?.trim()||'';
  const requestedForm=match?.[2]?.trim()||identity.trim();
  const form=findForm(requestedForm);
  if(form){
    set.species=form.species_name_en;
    set.form=form.source_slug;
  } else {
    set.species=requestedForm;
  }
  set.nickname=nickname;
  for(const line of lines){
    if(line.startsWith('Ability:'))set.ability=lookup(catalog.abilities,line.slice(8).trim())||line.slice(8).trim();
    else if(line.startsWith('Level:'))set.level=50;
    else if(line.startsWith('Tera Type:'))continue;
    else if(line.startsWith('- ')){
      const idx=set.moves.findIndex(x=>!x);
      if(idx>=0){const name=line.slice(2).trim();set.moves[idx]=lookup(catalog.moves,name)||name;}
    }
    else if(line.endsWith(' Nature'))set.nature=lookup(catalog.natures,line.replace(/\s*Nature\s*$/,'').trim())||line.replace(/\s*Nature\s*$/,'').trim();
    else if(line.startsWith('EVs:'))parseStatLine(line.slice(4),set.statPoints);
    else if(line.startsWith('IVs:'))continue;
  }
  if(set.species==='greninja')set.ability='battle-bond';
  return set;
}
export function parseShowdownTeam(text:string):TeamData {
  const blocks=text.trim().split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
  if(!blocks.length)throw new Error('請貼上 Pokémon Showdown 隊伍文字。');
  if(blocks.length>6)throw new Error('隊伍最多只能包含六隻寶可夢。');
  const pokemon=blocks.map(parseBlock);
  return {pokemon};
}
