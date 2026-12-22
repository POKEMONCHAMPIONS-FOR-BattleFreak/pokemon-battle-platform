import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { emptyPokemonSet, explainDbError, getDb, loadTeams, saveTeam, validateTeam, type PokemonSet, type StatPointKey, type TeamData } from '../lib/db';
import { parseShowdownTeam } from '../lib/showdown';
import rawCatalog from '../data/champions-md-catalog.json';

type TeamItem = Awaited<ReturnType<typeof loadTeams>>[number];
type Form = {
 source_slug:string;species_name_en:string;species_name_zh_tw:string;form_name_zh_tw:string;
 national_dex:number;type_1:string;type_2:string|null;base_stats:Record<string,number>;ability_slugs:string[];team_selectable:boolean;regulation_status:string;
};
type CatalogEntry = {slug:string;name_zh_tw:string;name_en:string;description?:string};
type Catalog = {forms:Form[];moves:CatalogEntry[];abilities:CatalogEntry[];items:CatalogEntry[];natures:CatalogEntry[];learnsets:Record<string,string[]>;mega_stones:{species_name_en:string;item_slug:string;mega_form_slug:string}[];metadata:{data_version:string;regulation:string}};
const catalog=rawCatalog as unknown as Catalog;
const megaStoneSlugs=new Set(catalog.mega_stones.map(x=>x.item_slug));
const rosterForms=catalog.forms.filter(f=>f.team_selectable);
const stats:{key:StatPointKey;label:string}[]=[
 {key:'hp',label:'HP'},{key:'atk',label:'æ”»æ“Š'},{key:'def',label:'é˜²ç¦¦'},
 {key:'spa',label:'ç‰¹æ”»'},{key:'spd',lab¶»§q«^