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
const selectable = catalogue.forms.filter((form) => form.team_selectable);
const excluded = catalogue.forms.filter((form) => !form.team_selectable);
console.log(JSON.stringify({
  forms: catalogue.forms.length,
  selectable: selectable.length,
  excluded: excluded.map((form) => ({ slug: form.source_slug, name: form.form_name_zh_tw, species: form.species_name_en, dex: form.national_dex, status: form.regulation_status })),
  special: selectable.filter((form) => /rotom|flabebe|floette|florges|alcremie|sinistea|polteageist|pumpkaboo|gourgeist|squawkabilly|tauros|tatsugiri|sinistcha/i.test(form.source_slug + ' ' + form.species_name_en)).map((form) => ({ slug: form.source_slug, name: form.form_name_zh_tw, species: form.species_name_en }))
}, null, 2));
console.log('Prepared Pokémon Champions M-D catalogue.');
