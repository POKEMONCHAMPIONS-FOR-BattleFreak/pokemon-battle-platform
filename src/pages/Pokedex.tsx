import { useMemo, useState } from 'react';
import rawCatalog from '../data/champions-md-catalog.json';

type Tab = 'pokemon' | 'moves' | 'abilities' | 'items' | 'natures';
type Form = {
  source_slug:string; national_dex:number; species_name_en:string; species_name_zh_tw:string;
  form_name_zh_tw:string; type_1:string; type_2:string|null;
  base_stats:Record<string,number>; ability_slugs:string[]; mega_stone_slug?:string; sprite_url:string;
  team_selectable:boolean; regulation_status:string;
};
type Entry = {slug:string;name_zh_tw:string;name_en:string;description?:string;type?:string;category?:string;power?:number|null;accuracy?:number|null;pp?:number|null;stat_up?:string|null;stat_down?:string|null};
type Catalog = {
 metadata:{data_version:string;regulation:string;counts:Record<string,number>};
 forms:Form[]; moves:Entry[]; abilities:Entry[]; items:Entry[]; natures:Entry[];
 learnsets:Record<string,string[]>;
 type_chart:Record<string,Record<string,number>>;
};
const catalog=rawCatalog as unknown as Catalog;
const tabs:{id:Tab;label:string}[]=[
 {id:'pokemon',label:'寶可夢'},{id:'moves',label:'招式'},{id:'abilities',label:'特性'},
 {id:'items',label:'道具'},{id:'natures',label:'性格'},
];
const statKeys:[string,string][]=[['hp','HP'],['atk','攻擊'],['def','防禦'],['spa','特攻'],['spd','特防'],['spe','速度']];
const typeZh:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',g���q�^