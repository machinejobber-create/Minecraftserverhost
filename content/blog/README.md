# Tree Host blog posts

One post per file: `content/blog/<slug>.json`. The site picks them up on the next deploy (src/blog-content.js),
lists them on /blog, puts them in the sitemap, llms.txt and llms-full.txt, and gives each one Article + FAQ +
breadcrumb schema. A daily cloud agent writes one post a day from `TOPICS.md` and opens a pull request. You can
write them by hand too.

Check a post before opening the PR (it must pass):

```
node tools/check-blog-post.js content/blog/<slug>.json
```

## The file

```json
{
  "slug": "how-to-whitelist-a-minecraft-server",
  "title": "How to Whitelist a Minecraft Server (Java and Bedrock)",
  "description": "Turn on the whitelist, add and remove players by name, and fix the 'You are not whitelisted' error on Paper, Fabric and Vanilla servers.",
  "keywords": ["how to whitelist a minecraft server", "minecraft whitelist command", "..."],
  "published": "2026-11-06",
  "updated": "2026-11-06",
  "faq": [{ "q": "Does the whitelist work for Bedrock players?", "a": "..." }],
  "body": [
    { "p": "The direct answer, in under 70 words." },
    { "h2": "1. Turn the whitelist on" },
    { "list": ["Step one", "Step two"] },
    { "table": { "head": ["Command", "What it does"], "rows": [["`/whitelist on`", "..."]] } },
    { "cta": { "text": "One line that ties the post to Tree Host.", "primary": "See plans", "demo": "Try the demo server" } }
  ]
}
```

Text can use `**bold**`, `` `code` `` and links to the site's own pages: `[the RAM guide](/blog/how-much-ram-does-a-minecraft-server-need)`,
`[Billing help](/help/billing)`, `[plans](/pricing)`. No links to other sites.

## What gets a post found (on Google and by AI assistants)

1. **One searched question per post.** The main search phrase is `keywords[0]` and it goes in the title.
2. **Answer first.** The first block is a paragraph that answers the question in under 70 words. That's what Google's
   snippets and ChatGPT, Claude and Perplexity quote.
3. **Title 30-65 characters, description 110-160.** So Google shows them whole.
4. **900-3,500 words, 4+ `h2` sections**, numbered steps for how-tos, a table where there's something to compare.
5. **3-8 FAQ questions** people actually ask (they become FAQ rich results). Each answer stands on its own.
6. **Links:** at least 2 other blog posts, plus /pricing, /features, /why, /contribute or a /help/ guide. Every link
   must be a real page (the checker tests this).
7. **End with a `cta` block.**
8. **Specific and correct beats long.** Real commands, real file names, real numbers. Name the Minecraft versions it
   applies to.

## House style

- Plain, friendly English for Minecraft server owners (many are teenagers). Short sentences. Say "you".
- No em dashes; use a colon, a comma or a new sentence.
- No hype words ("ultimate", "game-changing", "unleash"), no filler intro ("In today's world…").
- Never compare against or name other hosting companies.

## Facts about Tree Host (never make these up)

- Before writing anything about Tree Host, check it in the repo: `src/billing.js` (plans), `public/docs/*.md` (how
  features work), `public/features.html`, and the existing posts in `src/blog.js`.
- **Prices change.** Take them from the live site: `https://demo.treehost.online/api/plans` (`priceCents`). If you
  can't read it, say "plans from $5 a month" or link to /pricing instead of quoting a price.
- **Tree Host hasn't launched yet.** Creating your own servers opens at launch; anyone signed in can try the shared demo
  server. Pre-launch payments are covered by a full refund if Tree Host doesn't launch.
- If you're not sure a feature exists, leave it out.
