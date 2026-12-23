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
const byStatus = catalogue.forms.reduce((out, form) => {
  const status = form.regulation_status || 'missing';
  out[status] = (out[status] || 0) + 1;
  return out;
}, {});
const excluded = catalogue.forms.filter((form) => !form.team_selectable);
const special = catalogue.forms.filter((form) => /rotom|flabebe|floette|florges|alcremie|sinistea|polteageist|pumpkaboo|gourgeist|squawkabilly|tauros|tatsugiri|sinistcha|milcery/i.test(form.source_slug + ' ' + form.species_name_en));
console.log('CATALOG_AUDIT ' + JSON.stringify({
  totalForms: catalogue.forms.length,
  selectable: catalogue.forms.filter((form) => form.team_selectable).length,
  byStatus,
  excluded: excluded.map((form) => [form.source_slug, form.form_name_zh_tw, form.regulation_status]),
  special: special.map((form) => [form.source_slug, form.form_name_zh_tw, form.team_selectable, form.regulation_status])
}));
console.log('Prepared Pokémon Champions M-D catalogue.');
