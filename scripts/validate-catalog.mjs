import { readFileSync } from 'node:fs';

const path = new URL('../src/data/champions-md-catalog.json', import.meta.url);
const catalog = JSON.parse(readFileSync(path, 'utf8'));
const errors = [];
const requiredArrays = ['forms', 'moves', 'abilities', 'items', 'natures'];
for (const key of requiredArrays) {
  if (!Array.isArray(catalog[key])) errors.push(`catalog.${key} must be an array`);
}
if (!catalog.learnsets || typeof catalog.learnsets !== 'object' || Array.isArray(catalog.learnsets)) {
  errors.push('catalog.learnsets must be an object');
}
if (errors.length) {
  console.error('Catalog validation failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}

function indexBySlug(label, rows) {
  const index = new Map();
  for (const [i, row] of rows.entries()) {
    if (!row || typeof row.slug !== 'string' || !row.slug.trim()) {
      errors.push(`${label}[${i}] has no stable slug`);
      continue;
    }
    if (index.has(row.slug)) errors.push(`${label} has duplicate slug: ${row.slug}`);
    else index.set(row.slug, row);
  }
  return index;
}
const moves = indexBySlug('moves', catalog.moves);
const abilities = indexBySlug('abilities', catalog.abilities);
const items = indexBySlug('items', catalog.items);
const natures = indexBySlug('natures', catalog.natures);
const forms = new Map();

for (const [i, form] of catalog.forms.entries()) {
  const id = form?.source_slug;
  if (typeof id !== 'string' || !id.trim()) {
    errors.push(`forms[${i}] has no source_slug`);
    continue;
  }
  if (forms.has(id)) errors.push(`forms has duplicate source_slug: ${id}`);
  else forms.set(id, form);
  if (!Number.isInteger(form.national_dex) || form.national_dex < 1) errors.push(`form ${id} has invalid national_dex`);
  for (const field of ['species_name_zh_tw', 'species_name_en', 'form_name_zh_tw', 'type_1', 'sprite_url']) {
    if (typeof form[field] !== 'string' || !form[field].trim()) errors.push(`form ${id} is missing ${field}`);
  }
  if (typeof form.sprite_url === 'string' && !/^https:\/\//i.test(form.sprite_url)) errors.push(`form ${id} has a non-HTTPS sprite_url`);
  if (!Array.isArray(form.ability_slugs)) errors.push(`form ${id} ability_slugs must be an array`);
  else for (const slug of form.ability_slugs) if (!abilities.has(slug)) errors.push(`form ${id} references missing ability ${slug}`);
  if (form.base_slug && !forms.has(form.base_slug) && !catalog.forms.some(x => x?.source_slug === form.base_slug)) {
    errors.push(`form ${id} references missing base_slug ${form.base_slug}`);
  }
}
for (const [formSlug, moveSlugs] of Object.entries(catalog.learnsets)) {
  if (!forms.has(formSlug)) errors.push(`learnset references missing form ${formSlug}`);
  if (!Array.isArray(moveSlugs)) { errors.push(`learnset ${formSlug} must be an array`); continue; }
  for (const slug of moveSlugs) if (!moves.has(slug)) errors.push(`learnset ${formSlug} references missing move ${slug}`);
}
for (const [label, rows, target] of [
  ['moves', catalog.moves, null], ['abilities', catalog.abilities, null],
  ['items', catalog.items, null], ['natures', catalog.natures, null],
]) {
  for (const [i, row] of rows.entries()) {
    for (const field of ['name_zh_tw', 'name_en']) {
      if (typeof row?.[field] !== 'string' || !row[field].trim()) errors.push(`${label}[${i}] is missing ${field}`);
    }
  }
}
if (Array.isArray(catalog.mega_stones)) {
  for (const stone of catalog.mega_stones) {
    if (!items.has(stone.item_slug)) errors.push(`Mega Stone references missing item ${stone.item_slug}`);
    if (!forms.has(stone.mega_form_slug)) errors.push(`Mega Stone references missing Mega form ${stone.mega_form_slug}`);
  }
}

const selectable = catalog.forms.filter(form => form.team_selectable).length;
const megaForms = catalog.forms.filter(form => String(form.source_slug).startsWith('mega-')).length;
if (!selectable) errors.push('catalog has no team-selectable forms');
if (errors.length) {
  console.error(`Catalog validation failed with ${errors.length} issue(s):\n- ` + errors.join('\n- '));
  process.exit(1);
}
console.log(JSON.stringify({
  status: 'passed',
  forms: catalog.forms.length,
  teamSelectableForms: selectable,
  megaForms,
  moves: catalog.moves.length,
  abilities: catalog.abilities.length,
  items: catalog.items.length,
  natures: catalog.natures.length,
  learnsets: Object.keys(catalog.learnsets).length,
  megaStones: catalog.mega_stones?.length ?? 0,
}, null, 2));
