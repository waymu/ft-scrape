// site.mjs — load the active site profile (SITE env var, default 'ft') from sites/<name>/site.mjs.
import { join } from 'node:path';
import { HERE } from './util.mjs';

const NAME = process.env.SITE || 'ft';
if (!/^[a-z0-9-]+$/.test(NAME)) throw new Error(`bad SITE ${NAME}`);
export const site = (await import(`../sites/${NAME}/site.mjs`)).default;

export const dataDir = (...p) => join(HERE, site.dataRoot ?? '', ...p);
export const slugOf = (url) => String(url ?? '').split(/[?#]/)[0].match(site.articleUrlRe)?.[1] ?? null;
export const sectionTable = () => site.sections.map(([name, id]) => ({ name, id }));
// The id a fetched page actually is, when it differs from the requested one: a live-blog post
// id resolves to its parent blog (/content/<parent>#post-<id>), a republished article to its
// new id. Such pages are aliases — the target is (or will be) stored under its own id.
export const aliasOf = (slug, finalUrl) => { const s = slugOf(finalUrl); return s && s !== slug ? s : null; };
