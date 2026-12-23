import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'src/data/champions-md-catalog.json.gz');
const target = resolve(root, 'src/data/champions-md-catalog.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, gunzipSync(readFileSync(source)));
const catalogue = JSON.parse(readFileSync(target, 'utf8'));
const selected = catalogue.forms.filter(x => x.team_selectable);
const keys = /rotom|flabebe|floette|florges|alcremie|sinistea|polteageist|pumpkaboo|gourgeist|squawkabilly|tauros|tatsugiri|sinistcha|milcery/i;
console.log('ROSTER_COUNT', selected.length);
for (const x of catalogue.forms) console.log('CATALOG_FORM', JSON.stringify({slug:x.source_slug,name:x.species_name_zh_tw,form:x.form_name_zh_tw,selectable:x.team_selectable,status:x.regulation_status,dex:x.national_dex,sprite:x.sprite_url}));
console.log('Prepared Pokémon Champions M-D catalogue.');
