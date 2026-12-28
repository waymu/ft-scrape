#!/usr/bin/env node
// dedupe_aliases.mjs — one-off corpus repair: collapse alias copies onto their target.
//
//   node scripts/dedupe_aliases.mjs [--dry-run] [--dir articles]
//
// Before 2026-12-28 every live-blog post id in the sitemaps was stored as its own article,
// each a copy of the parent blog page (url: /content/<parent>#post-<id>); a few republished
// ids likewise held their new id's page. For every file whose url resolves to another id,
// the longest body among the target's own file and its copies is kept under the target id
// (url without the #post- fragment) and the copies are deleted. State files are untouched:
// the copied ids stay terminal there, so nothing refetches them. Regenerates the indexes.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rebuildIndex, walkArticles } from '../lib/corpus.mjs';
import { aliasOf, dataDir, site } from '../lib/site.mjs';
import { cli } from '../lib/util.mjs';

const args = cli({ 'dry-run': false, dir: undefined });
const outDir = args.dir ?? dataDir('articles');

const urlOf = (text) => { const m = text.match(/^url: (".*")$/m); try { return m ? JSON.parse(m[1]) : null; } catch { return null; } };
// body size, ignoring the #post-<id> fragments that make every copy's header longer
const bodyLen = (text) => text.slice(text.indexOf('\n---\n', 4)).replaceAll(/#post-[0-9a-f-]{36}/g, '').length;

const files = new Map(); // id -> path
const groups = new Map(); // target id -> [alias paths]
for (const it of walkArticles(outDir)) {
  files.set(it.id, it.file);
  const target = aliasOf(it.id, urlOf(readFileSync(it.file, 'utf8')));
  if (target) (groups.get(target) ?? groups.set(target, []).get(target)).push(it.file);
}

let removed = 0, replaced = 0, created = 0;
for (const [target, copies] of groups) {
  const own = files.get(target);
  const candidates = [...(own ? [own] : []), ...copies].map((f) => ({ f, text: readFileSync(f, 'utf8') }));
  const best = candidates.reduce((a, b) => (bodyLen(b.text) > bodyLen(a.text) ? b : a));
  const dest = own ?? join(dirname(copies[0]), `${target}.md`);
  if (best.f !== own) {
    const text = best.text.replace(/^url: (".*")$/m, (_, u) => `url: ${JSON.stringify(JSON.parse(u).split('#')[0])}`)
      .replaceAll(/\]\((https:\/\/[^)\s]*)#post-[0-9a-f-]{36}\)/g, ']($1)');
    if (!args['dry-run']) writeFileSync(dest, text);
    own ? replaced++ : created++;
  }
  for (const f of copies) { if (!args['dry-run'] && existsSync(f) && f !== dest) unlinkSync(f); removed++; }
}
console.log(`${groups.size} targets: ${removed} alias copies removed, ${replaced} targets replaced by a longer copy, ${created} created${args['dry-run'] ? ' (dry run)' : ''}`);
if (!args['dry-run'] && groups.size) console.log(`${rebuildIndex(outDir, { title: site.title })} articles indexed`);
