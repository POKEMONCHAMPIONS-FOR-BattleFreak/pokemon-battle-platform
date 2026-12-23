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
console.log('CATALOG_FORMS_BEGIN');
for (const form of catalogue.forms.filter((form) => /rotom|flabebe|floette|florges|alcremie|sinistea|polteageist|pumpkaboo|gourgeist|squawkabilly|tauros|tatsugiri|sinistcha|milcery|vivillon|furfrou|deerling|sawsbuck|minior|oricorio/i.test(form.source_slug + ' ' + form.species_name_en))) {
  console.log('FORM ' + JSON.stringify({slug:form.source_slug,name:form.form_name_zh_tw,species:form.species_name_en,selectable:form.team_selectable,status:form.regulation_status,sprite:form.sprite_url}));
}
console.log('Prepared Pokémon Champions M-D catalogue.');
