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

// Rebuild the recruit pool as a dedicated snapshot manifest. Forms below are
// separate recruit identities, even when they share species/learnset data.
const forms = catalogue.forms;
const find = slug => forms.find(form => form.source_slug === slug);
const clone = (baseSlug, slug, label, spriteId) => {
  const base = find(baseSlug);
  if (!base) throw new Error(`Missing base form for recruit manifest: ${baseSlug}`);
  if (forms.some(form => form.source_slug === slug)) return;
  forms.push({
    ...base,
    source_slug: slug,
    base_slug: baseSlug,
    form_name_zh_tw: label,
    sprite_url: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${spriteId}.png`,
    team_selectable: true,
    regulation_status: 'screenshot_roster',
  });
};

// The screenshot shows these independently selectable color/shape variants.
const variants = [
  ...[
    ['紅花色',10161],['黃花色',10162],['橙花色',10163],['藍花色',10164],
  ].map(([label,id])=>['florges',`florges-${id}`,`花潔夫人（${label}）`,id]),
  ...[
    ['奶油草莓',10169],['奶油莓果',10170],['奶油薄荷',10171],['奶油檸檬',10172],
    ['奶油鹹味',10173],['奶油紅寶石',10174],['奶油焦糖',10175],['奶油彩虹',10176],
  ].map(([label,id])=>['alcremie',`alcremie-${id}`,`霜奶仙（${label}）`,id]),
  ['squawkabilly-green-plumage','squawkabilly-blue-plumage','怒鸚哥（藍羽毛）',10260],
  ['squawkabilly-green-plumage','squawkabilly-white-plumage','怒鸚哥（白羽毛）',10262],
  ['sinistcha','sinistcha-masterpiece','來悲粗茶（傑作）',10233],
];
for (const [base,slug,label,sprite] of variants) clone(base,slug,label,sprite);

// Additional forms visible in the supplied roster are separate recruit entries.
const mausholdFour = find('maushold-family-of-four');
if (mausholdFour) { mausholdFour.team_selectable = true; mausholdFour.regulation_status = 'screenshot_roster'; }
// Blue and white plumage are visible as separate entries in the supplied roster.
for (const slug of ['squawkabilly-blue-plumage','squawkabilly-white-plumage']) {
  const form=find(slug);
  if(form){form.team_selectable=true;form.regulation_status='screenshot_roster';}
}
// Eternal Flower Floette is not obtainable from the official M-D featured pool.
for (const form of forms) {
  const isEternalFlowerFloette =
    form.national_dex === 670 &&
    /eternal|永恆之花|永恒之花/i.test(
      [form.source_slug, form.form_name_zh_tw, form.species_name_zh_tw, form.species_name_en].join(' ')
    );
  if (isEternalFlowerFloette) {
    form.team_selectable = false;
    form.regulation_status = 'not_in_md_featured_pool';
  }
}
const recruitable=forms.filter(form=>form.team_selectable);
// Do not validate against a hard-coded roster count. The supplied roster itself
// is the source of truth; the roster contents, not an expected total, determine
// which entries are available for recruitment.
console.log(`Prepared recruit roster from the configured roster entries: ${recruitable.length}.`);
writeFileSync(target, JSON.stringify(catalogue));
