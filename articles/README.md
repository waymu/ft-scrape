# FT article corpus

172935 articles, filed by publication date (UTC) as `YYYY/MM/DD/<id>.md`.

| Year | Articles |
|---|---|
| [2027](2027/) | 44 |
| [2026](2026/) | 32799 |
| [2025](2025/) | 33731 |
| [2024](2024/) | 34458 |
| [2023](2023/) | 34763 |
| [2022](2022/) | 34474 |
| [2021](2021/) | 2650 |
| [2020](2020/) | 11 |
| [2018](2018/) | 1 |
| [2017](2017/) | 1 |
| [2014](2014/) | 1 |
| [2011](2011/) | 1 |
| [2008](2008/) | 1 |

## Filtering

Every month has a `manifest.jsonl` (one JSON object per article): `id`, `date`, `published`, `title`,
`feed`, `sections`, `source`, `words`, `paragraphs`, `bytes`. The article file is `YYYY/MM/DD/<id>.md`.

- `sections`: tracked sections (the site profile) whose id appears in the article page's HTML (may include
  sidebar links; live blogs have none); older `listing` files have the listing's section; `[]` = none;
  `null` = not recorded (RSS-polled files before 2026-12-28: use their `tags`).
- `source`: `sweep` (archive sitemaps), `poll` (RSS), `listing` (section listings, before 2026-12-16), `null` = older files.
- Article frontmatter also has `tags` (the topic/section ids tagged on the page), the stricter signal.
- A live blog is one file under its own id; its post ids (which resolve to the blog) are not stored.

```sh
cat articles/*/*/manifest.jsonl | jq -c 'select(.sections != null and (.sections | index("markets")))'
```

```python
import glob, pandas as pd
df = pd.concat(pd.read_json(f, lines=True) for f in glob.glob('articles/*/*/manifest.jsonl'))
```
