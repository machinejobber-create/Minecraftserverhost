#!/usr/bin/env node
'use strict';
// Posts GitHub activity to the team's Discord channel as embeds: who did it, what, where, and the details that matter
// (every commit with its line changes, a PR's branches, size, reviewers and labels, review verdicts, CI results).
// Runs in .github/workflows/discord.yml. No npm packages. The webhook URL comes from the DISCORD_WEBHOOK secret and is
// never printed. Discord limits: 10 embeds, 4096-character descriptions, 1024-character field values.

const fs = require('fs');

const WEBHOOK = process.env.DISCORD_WEBHOOK;
const EVENT = process.env.GITHUB_EVENT_NAME;
const TOKEN = process.env.GITHUB_TOKEN;
const REPO = process.env.GITHUB_REPOSITORY;
const p = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));

// Tree Host's own colours (public/site.css) and logo, so posts look like the rest of Tree Host. The logo must be a PNG
// on a public address (Discord can't show SVG); change it here if the site moves.
const LOGO = 'https://demo.treehost.online/brand/tree-host-logo-512.png';
const COLOR = { brand: 0x46c37b, leaf: 0x7beaa6, red: 0xf08a84, gold: 0xe8c27a, grey: 0x9fb0a5, deep: 0x2c9a5c };
const cut = (s, n) => {
  const t = String(s || '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const firstLine = (s) => String(s || '').split('\n')[0];
// The rest of a commit message (the "why"), as a Discord quote under the commit.
const notes = (msg, n = 400) => {
  const body = String(msg || '').split('\n').slice(1).join('\n').trim();
  return body ? `\n${cut(body, n).split('\n').map((l) => `> ${l}`).join('\n')}` : '';
};
// One line per file: what happened to it and its line changes.
const fileLine = (f) => `${{ added: '🆕', removed: '🗑️', renamed: '↪️' }[f.status] || '✏️'} \`${f.filename}\` +${f.additions} −${f.deletions}`;
const branchOf = (ref) => String(ref || '').replace(/^refs\/(heads|tags)\//, '');
const who = (u) => (u ? { name: u.login, url: u.html_url, icon_url: u.avatar_url } : undefined);
const repoName = p.repository ? p.repository.full_name : REPO;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function gh(path) {
  if (!TOKEN) return null;
  const res = await fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' } });
  return res.ok ? res.json() : null;
}

async function push() {
  if (p.deleted) return null; // the delete event covers a removed branch
  const branch = branchOf(p.ref);
  const commits = p.commits || [];
  if (!commits.length) return null; // a new branch with nothing new on it: the create event covers it
  // Line counts aren't in the push payload: ask the API for the first 10 commits.
  const stats = await Promise.all(commits.slice(0, 10).map((c) => gh(`/repos/${REPO}/commits/${c.id}`).catch(() => null)));
  let add = 0;
  let del = 0;
  const files = new Map(); // filename -> { status, additions, deletions } over all the commits
  const lines = commits.slice(0, 10).map((c, i) => {
    const st = stats[i];
    if (st && st.stats) {
      add += st.stats.additions;
      del += st.stats.deletions;
      for (const f of st.files || []) {
        const was = files.get(f.filename) || { filename: f.filename, status: f.status, additions: 0, deletions: 0 };
        was.additions += f.additions;
        was.deletions += f.deletions;
        files.set(f.filename, was);
      }
    }
    const change = st && st.stats ? ` \`+${st.stats.additions} −${st.stats.deletions}\`` : '';
    const author = c.author && (c.author.username || c.author.name);
    // Each commit: its title in bold, its line changes, and the rest of its message (the notes) quoted below.
    return `[\`${c.id.slice(0, 7)}\`](${c.url}) **${cut(firstLine(c.message), 90)}**${change}${author && p.sender && author !== p.sender.login ? ` · ${author}` : ''}${notes(c.message, commits.length > 3 ? 200 : 600)}`;
  });
  if (commits.length > 10) lines.push(`…and ${commits.length - 10} more`);
  const fields = [
    { name: 'Branch', value: `\`${branch}\``, inline: true },
    { name: 'Commits', value: String(commits.length), inline: true },
  ];
  if (stats.some(Boolean)) {
    fields.push({ name: 'Lines', value: `+${add} −${del}`, inline: true });
    const list = [...files.values()].sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions));
    fields.push({ name: `Files changed (${list.length})`, value: cut(list.slice(0, 15).map(fileLine).join('\n') + (list.length > 15 ? `\n…and ${list.length - 15} more` : ''), 1024) || '–' });
  }
  if (p.forced) fields.push({ name: 'Warning', value: 'Force-push: history on this branch was rewritten.' });
  return {
    author: who(p.sender),
    title: cut(`🌱 ${plural(commits.length, 'commit')} pushed to ${branch}`, 256),
    url: p.compare,
    description: cut(lines.join('\n'), 4096),
    color: p.forced ? COLOR.gold : COLOR.brand,
    fields,
  };
}

async function prEmbed(pr, verb, color, mark, detail = false) {
  const fields = [
    { name: 'Branches', value: `\`${pr.head.ref}\` → \`${pr.base.ref}\``, inline: true },
    { name: 'Size', value: `${plural(pr.commits || 0, 'commit')} · ${plural(pr.changed_files || 0, 'file')} · +${pr.additions || 0} −${pr.deletions || 0}`, inline: true },
    { name: 'Opened by', value: `[${pr.user.login}](${pr.user.html_url})`, inline: true },
  ];
  const reviewers = (pr.requested_reviewers || []).map((r) => r.login);
  if (reviewers.length) fields.push({ name: 'Reviewers requested', value: reviewers.join(', '), inline: true });
  const labels = (pr.labels || []).map((l) => l.name);
  if (labels.length) fields.push({ name: 'Labels', value: labels.join(', '), inline: true });
  if (pr.draft) fields.push({ name: 'Draft', value: 'Not ready for review yet', inline: true });
  if (pr.merged && pr.merged_by) fields.push({ name: 'Merged by', value: pr.merged_by.login, inline: true });
  if (detail) {
    // What the PR changes: its commits and every file with its line changes.
    const [commits, files] = await Promise.all([
      gh(`/repos/${REPO}/pulls/${pr.number}/commits?per_page=50`).catch(() => null),
      gh(`/repos/${REPO}/pulls/${pr.number}/files?per_page=100`).catch(() => null),
    ]);
    if (commits && commits.length) {
      const shown = commits.slice(-10).map((c) => `[\`${c.sha.slice(0, 7)}\`](${c.html_url}) ${cut(firstLine(c.commit.message), 80)}`);
      fields.push({ name: `Commits (${commits.length})`, value: cut(shown.join('\n') + (commits.length > 10 ? `\n…and ${commits.length - 10} earlier` : ''), 1024) });
    }
    if (files && files.length) {
      const sorted = files.slice().sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions));
      fields.push({ name: `Files changed (${files.length})`, value: cut(sorted.slice(0, 15).map(fileLine).join('\n') + (files.length > 15 ? `\n…and ${files.length - 15} more` : ''), 1024) });
    }
  }
  return {
    author: who(p.sender),
    title: cut(`${mark} PR #${pr.number} ${verb}: ${pr.title}`, 256),
    url: pr.html_url,
    description: cut(pr.body || '_No description._', detail ? 2500 : 600),
    color,
    fields,
  };
}

async function pullRequest() {
  const pr = p.pull_request;
  switch (p.action) {
    case 'opened': return prEmbed(pr, 'opened', COLOR.leaf, '🌿', true);
    case 'reopened': return prEmbed(pr, 'reopened', COLOR.leaf, '🌿');
    case 'ready_for_review': return prEmbed(pr, 'ready for review', COLOR.leaf, '🌿', true);
    case 'converted_to_draft': return prEmbed(pr, 'turned back into a draft', COLOR.grey, '✏️');
    case 'review_requested': return prEmbed(pr, `review requested from ${p.requested_reviewer ? p.requested_reviewer.login : 'a team'}`, COLOR.gold, '👀');
    case 'closed': return pr.merged ? prEmbed(pr, 'merged', COLOR.deep, '🌳', true) : prEmbed(pr, 'closed without merging', COLOR.red, '🍂');
    default: return null;
  }
}

function review() {
  if (p.action !== 'submitted') return null;
  const r = p.review;
  const verdict = { approved: ['approved', COLOR.leaf, '✅'], changes_requested: ['asked for changes on', COLOR.gold, '📝'], commented: ['commented on', COLOR.grey, '💬'] }[r.state] || [r.state, COLOR.grey, '💬'];
  if (r.state === 'commented' && !r.body) return null; // inline comments arrive as their own event
  return {
    author: who(r.user),
    title: cut(`${verdict[2]} ${r.user.login} ${verdict[0]} PR #${p.pull_request.number}: ${p.pull_request.title}`, 256),
    url: r.html_url,
    description: cut(r.body || '', 2000),
    color: verdict[1],
  };
}

function reviewComment() {
  if (p.action !== 'created') return null;
  const c = p.comment;
  return {
    author: who(c.user),
    title: cut(`💬 Comment on PR #${p.pull_request.number}: ${p.pull_request.title}`, 256),
    url: c.html_url,
    description: cut(c.body, 1500),
    color: COLOR.grey,
    fields: [{ name: 'On', value: `\`${c.path}\`${c.line ? ` line ${c.line}` : ''}`, inline: true }],
  };
}

function issue() {
  const i = p.issue;
  const map = { opened: ['opened', COLOR.gold, '🐛'], closed: ['closed', COLOR.leaf, '✔️'], reopened: ['reopened', COLOR.gold, '🐛'] };
  if (!map[p.action]) return null;
  const labels = (i.labels || []).map((l) => l.name);
  return {
    author: who(p.sender),
    title: cut(`${map[p.action][2]} Issue #${i.number} ${map[p.action][0]}: ${i.title}`, 256),
    url: i.html_url,
    description: p.action === 'opened' ? cut(i.body || '_No description._', 1500) : '',
    color: map[p.action][1],
    fields: labels.length ? [{ name: 'Labels', value: labels.join(', '), inline: true }] : [],
  };
}

function issueComment() {
  if (p.action !== 'created') return null;
  const kind = p.issue.pull_request ? 'PR' : 'issue';
  return {
    author: who(p.comment.user),
    title: cut(`💬 Comment on ${kind} #${p.issue.number}: ${p.issue.title}`, 256),
    url: p.comment.html_url,
    description: cut(p.comment.body, 1500),
    color: COLOR.grey,
  };
}

function commitComment() {
  return {
    author: who(p.comment.user),
    title: `💬 Comment on commit ${p.comment.commit_id.slice(0, 7)}`,
    url: p.comment.html_url,
    description: cut(p.comment.body, 1500),
    color: COLOR.grey,
  };
}

function release() {
  if (p.action !== 'published') return null;
  const r = p.release;
  return {
    author: who(p.sender),
    title: cut(`🎉 Release ${r.name || r.tag_name}${r.prerelease ? ' (pre-release)' : ''}`, 256),
    url: r.html_url,
    description: cut(r.body || '', 3000),
    color: COLOR.gold,
    fields: [{ name: 'Tag', value: `\`${r.tag_name}\``, inline: true }],
  };
}

function createDelete(created) {
  const what = p.ref_type === 'tag' ? 'Tag' : 'Branch';
  return {
    author: who(p.sender),
    title: cut(`${created ? '🌱' : '🍂'} ${what} ${created ? 'created' : 'deleted'}: ${p.ref}`, 256),
    url: created ? `${p.repository.html_url}/tree/${encodeURIComponent(p.ref)}` : p.repository.html_url,
    color: created ? COLOR.leaf : COLOR.red,
  };
}

function workflowRun() {
  const r = p.workflow_run;
  if (p.action !== 'completed') return null;
  const ok = r.conclusion === 'success';
  if (r.conclusion === 'skipped' || r.conclusion === 'cancelled') return null;
  return {
    author: who(r.triggering_actor || r.actor),
    title: cut(`${ok ? '✅' : '❌'} ${r.name} ${ok ? 'passed' : r.conclusion === 'failure' ? 'failed' : `failed (${r.conclusion})`} on ${r.head_branch}`, 256),
    url: r.html_url,
    description: cut(`[\`${r.head_sha.slice(0, 7)}\`](${p.repository.html_url}/commit/${r.head_sha}) ${firstLine(r.head_commit && r.head_commit.message)}`, 500),
    color: ok ? COLOR.leaf : COLOR.red,
  };
}

const builders = {
  push,
  pull_request: pullRequest,
  pull_request_review: review,
  pull_request_review_comment: reviewComment,
  issues: issue,
  issue_comment: issueComment,
  commit_comment: commitComment,
  release,
  create: () => createDelete(true),
  delete: () => createDelete(false),
  workflow_run: workflowRun,
};

(async () => {
  if (!WEBHOOK) {
    console.log('DISCORD_WEBHOOK is not set; nothing sent.');
    return;
  }
  const build = builders[EVENT];
  const embed = build ? await build() : null;
  if (!embed) {
    console.log(`Nothing to post for ${EVENT}${p.action ? `/${p.action}` : ''}.`);
    return;
  }
  embed.footer = { text: `Tree Host · ${repoName}`, icon_url: LOGO };
  embed.timestamp = new Date().toISOString();
  const res = await fetch(`${WEBHOOK}?wait=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Tree Host', avatar_url: LOGO, embeds: [embed], allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) {
    console.error(`Discord answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    process.exit(1);
  }
  console.log(`Posted ${EVENT}${p.action ? `/${p.action}` : ''}.`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
