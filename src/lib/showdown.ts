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
function parseStatLine(line:string,target:Pokemon¶»§q«^