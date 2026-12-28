#!/usr/bin/env node
// poll.mjs — poll the site's RSS feeds and fetch articles not yet in the corpus.
//
//   node scripts/poll.mjs [--feeds a,b] [--max N] [--budget-minutes N] [--headless] [--dry-run]
//
// Writes articles/YYYY/MM/DD/<id>.md (frontmatter `sections`: the profile sections whose tag id
// is in the page HTML, as the sweep records them), state/seen.json (id -> outcome; failed/barrier
// items are retried until MAX_LIVES) and one summary line per run in articles/latest.log.
// An id that resolves to another article (a live-blog post -> its blog) is stored once, under
// the target id, and only if the target is not in the corpus yet.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser } from '../lib/browser.mjs';
import { corpusIds, saveArticle } from '../lib/corpus.mjs';
import { articleStatus, fetchArticleWithRetry, pageFactsJs } from '../lib/page.mjs';
import { aliasOf, dataDir, sectionTable, site, slugOf } from '../lib/site.mjs';
import { pollTodo, sweepSections } from '../lib/state.mjs';
import { cli, log as mklog, nextAttempt, sleep, UA, writeAtomic } from '../lib/util.mjs';

const args = cli({ feeds: site.rss.feeds.join(','), max: undefined, 'budget-minutes': undefined, headless: false, 'dry-run': false });
const feeds = args.feeds.split(',').map((s) => s.trim()).filter(Boolean);
const max = args.max ? Number(args.max) : Infinity;
const budgetMs = args['budget-minutes'] ? Number(args['budget-minutes']) * 60_000 : Infinity;
const outDir = dataDir('articles');
const stateFile = dataDir('state', 'seen.json');
const log = mklog('[poll]');
mkdirSync(outDir, { recursive: true });
mkdirSync(dataDir('state'), { recursive: true });

// ---------- RSS ----------
function parseRss(xml, feed) {
  const items = [];
  for (const [, block] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const grab = (tag) => (block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? '')
      .replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();
    const url = grab('link').split('?')[0];
    const slug = slugOf(url);
    if (slug) items.push({ feed, slug, url, title: grab('title'), pubDate: grab('pubDate') });
  }
  return items;
}

const seen = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
const existing = corpusIds(outDir); // never refetch (or overwrite) an article already in the corpus
const startedAt = new Date();

// 1. gather new items across feeds (dedupe by id)
const all = new Map(), feedErrors = [];
for (const feed of feeds) {
  try {
    const res = await fetch(site.rss.url(feed), { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const it of parseRss(await res.text(), feed)) if (!all.has(it.slug)) all.set(it.slug, it);
  } catch (e) { feedErrors.push(`${feed}: ${e.message}`); }
  await sleep(400);
}
const todo = pollTodo([...all.values()], seen, existing, max);
log(`${all.size} items across ${feeds.length} feeds, ${todo.length} new`);
for (const e of feedErrors) log(`feed error: ${e}`);
if (args['dry-run']) { for (const it of todo) console.log(JSON.stringify(it)); process.exit(0); }

// 2. fetch
const tally = { fetched: 0, barriered: 0, failed: 0, gaveup: 0, alias: 0 };
const FACTS_JS = pageFactsJs(site), TABLE = sectionTable();
const conn = todo.length ? await openBrowser({ port: 9222, headless: args.headless }) : null;
try {
  for (const it of todo) {
    if (Date.now() - startedAt > budgetMs) { log('budget exhausted, rest next run'); break; }
    const res = await fetchArticleWithRetry(conn, it.url, { site, label: 'poll', extraJs: FACTS_JS });
    const prev = seen[it.slug];
    const fetched = nextAttempt(articleStatus(res), prev?.attempts);
    const alias = fetched.status === 'ok' ? aliasOf(it.slug, res.article.url) : null;
    const { status, attempts } = alias ? { status: 'alias', attempts: fetched.attempts } : fetched;
    const saveAs = alias ? (existing.has(alias) ? null : alias) : status === 'ok' ? it.slug : null;
    if (saveAs) {
      const sections = res.extra ? sweepSections(res.extra.ids, TABLE, { live: res.extra.live }) : [];
      saveArticle(outDir, saveAs, res.article, { feed: it.feed, sections, // an alias's RSS title/date are the post's
        title: alias ? res.article.title : it.title, pubDate: alias ? res.article.published : it.pubDate,
        tags: res.article.tags ?? [], source: 'poll' }, startedAt);
      existing.add(saveAs);
    }
    seen[it.slug] = { firstSeen: prev?.firstSeen ?? startedAt.toISOString(), feed: it.feed, title: it.title,
      ok: status === 'ok' || status === 'alias', barrier: status === 'ok' || status === 'alias' ? null : res.article?.barrier ?? null,
      attempts, ...(alias ? { alias } : {}) };
    tally[{ ok: 'fetched', barrier: 'barriered' }[status] ?? status]++;
    writeAtomic(stateFile, seen); // incremental: a killed run must not refetch everything
    log(`${status} ${it.slug}${alias ? ` -> ${alias}${saveAs ? '' : ' (in corpus)'}` : ''} "${(res.article?.title ?? it.title).slice(0, 70)}"`);
    await sleep(1500);
  }
} finally { conn?.close(); }

// 3. summary
const summary = { ranAt: startedAt.toISOString(), feeds, feedErrors, items: all.size, new: todo.length, ...tally };
appendFileSync(join(outDir, 'latest.log'), JSON.stringify(summary) + '\n');
log(`done: ${JSON.stringify(tally)}`);
