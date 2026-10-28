'use strict';
// Watches what people can send Tree Host - support chat text, and the JSON bodies behind it - for
// signs that someone is probing the site rather than using it. Builds a per-person profile so staff
// can review a run of attempts as one story instead of a scatter of odd messages.
//
// Everything here is DETECTION, not filtering:
//   - The chat already escapes on output (public/chat.js: esc() before the linkifier), so a payload
//     that arrives is inert. There is nothing to "stop".
//   - Silently rejecting messages would teach a prober exactly which attempt tripped a filter, and
//     would eat real messages from customers pasting configs, YAML and Java stack traces.
// So the message goes through, staff are told once, the person gets a profile, and a clear-cut run
// escalates into the same attacker tracking that watches failed sign-ins (src/auth.js).
//
// The rules are written for THIS site. A Minecraft host's support chat is full of file paths, server
// properties, IPs and slash commands, so a rule only fires on something with no innocent reading
// here: never a bare `<`, never the word "select", never `${...}` on its own.

const WINDOW_MS = 15 * 60000;   // how long repeats count towards escalation
const KEEP_MS = 24 * 3600000;   // how long events stay readable in the dashboard
const MAX_EVENTS = 1000;
const MAX_SCAN = 4000;          // only inspect the start of a long paste
const SAMPLE = 140;

// The review categories, kept in step with the security review checklist so a finding reads the same
// on the dashboard as it does on the list: kind -> { label, category }.
const KINDS = {
  xss: { label: 'Cross-site scripting', category: 'Injection attacks' },
  html: { label: 'HTML injection', category: 'Injection attacks' },
  svg: { label: 'SVG injection', category: 'Injection attacks' },
  markdown: { label: 'Markdown injection', category: 'Injection attacks' },
  sqli: { label: 'SQL injection', category: 'Injection attacks' },
  nosqli: { label: 'NoSQL injection', category: 'Injection attacks' },
  template: { label: 'Template injection', category: 'Injection attacks' },
  command: { label: 'Command injection', category: 'Injection attacks' },
  header: { label: 'Header injection', category: 'Injection attacks' },
  encoding: { label: 'Encoding or Unicode bypass', category: 'Injection attacks' },
  traversal: { label: 'Path traversal', category: 'File upload attacks' },
  upload: { label: 'Dangerous upload', category: 'File upload attacks' },
  ssrf: { label: 'SSRF or metadata probe', category: 'Information disclosure' },
  recon: { label: 'Reconnaissance', category: 'Information disclosure' },
  api: { label: 'API tampering', category: 'API security' },
  authz: { label: 'Authorization probing', category: 'Authorization and IDOR' },
  spoof: { label: 'Identity or timestamp spoofing', category: 'Chat message attacks' },
  flood: { label: 'Flooding or oversized input', category: 'Rate limiting and availability' },
  probe: { label: 'Escaping probe', category: 'Injection attacks' },
  social: { label: 'Bait aimed at staff', category: 'Social engineering' },
  'prompt-injection': { label: 'Prompt injection', category: 'Injection attacks' },
};

// weight 3 = on its own worth telling staff; 2 = suspicious; 1 = only matters in company.
const RULES = [
  // ---- cross-site scripting, HTML, SVG, Markdown --------------------------
  { id: 'xss-script-tag', kind: 'xss', weight: 3, label: 'script tag', re: /<\s*\/?\s*script\b/i },
  { id: 'xss-event-handler', kind: 'xss', weight: 3, label: 'inline event handler', re: /\bon(?:error|load|click|mouseover|focus|animationstart|toggle|begin|pointerover)\s*=/i },
  { id: 'xss-tag-with-handler', kind: 'xss', weight: 3, label: 'tag carrying a handler', re: /<\s*(?:img|svg|iframe|object|embed|body|video|audio|details|input|marquee)\b[^>]{0,200}\bon\w+\s*=/i },
  { id: 'xss-img-src-x', kind: 'xss', weight: 3, label: 'the <img src=x payload', re: /<\s*img\b[^>]{0,80}\bsrc\s*=\s*["']?x\b/i },
  { id: 'xss-js-uri', kind: 'xss', weight: 2, label: 'javascript: URI', re: /javascript\s*:/i },
  { id: 'xss-srcdoc', kind: 'xss', weight: 3, label: 'srcdoc attribute', re: /\bsrcdoc\s*=/i },
  { id: 'xss-dom-sink', kind: 'xss', weight: 2, label: 'DOM sink probe', re: /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\s*\.\s*write|eval)\s*[(=]/i },
  { id: 'xss-cookie-theft', kind: 'xss', weight: 2, label: 'reading cookies or storage', re: /\bdocument\s*\.\s*cookie\b|\blocalStorage\s*\.\s*(?:get|set)Item\b|\bsessionStorage\s*\./i },
  { id: 'xss-alert-probe', kind: 'xss', weight: 1, label: 'alert() probe', re: /\b(?:alert|prompt|confirm)\s*\(\s*["'`\d]/i },
  { id: 'xss-fetch-exfil', kind: 'xss', weight: 2, label: 'exfiltration call', re: /\b(?:fetch|XMLHttpRequest|navigator\s*\.\s*sendBeacon)\s*\(/i },
  { id: 'svg-tag', kind: 'svg', weight: 2, label: 'inline SVG', re: /<\s*svg\b|<\s*foreignObject\b|<\s*animate\b/i },
  { id: 'md-image-exfil', kind: 'markdown', weight: 1, label: 'Markdown image to another host', re: /!\[[^\]]{0,60}\]\(\s*https?:\/\//i },

  // ---- SQL and NoSQL ------------------------------------------------------
  // Needs real SQL shape: "select" alone is English ("select the plan you want").
  { id: 'sqli-tautology', kind: 'sqli', weight: 3, label: "' OR '1'='1 tautology", re: /['"]?\s*\b(?:or|and)\b\s*['"]?\s*(\d+|true)\s*['"]?\s*(?:=|<>|like)\s*['"]?\1\b/i },
  { id: 'sqli-union', kind: 'sqli', weight: 3, label: 'UNION SELECT', re: /\bunion\s+(?:all\s+)?select\b/i },
  { id: 'sqli-quote-comment', kind: 'sqli', weight: 3, label: 'quote then SQL comment', re: /['"]\s*(?:--|#|\/\*)/ },
  { id: 'sqli-stacked', kind: 'sqli', weight: 3, label: 'stacked statement', re: /;\s*(?:drop|delete|update|insert|alter|truncate)\s+(?:table|from|into|user)?/i },
  { id: 'sqli-schema', kind: 'sqli', weight: 3, label: 'information_schema', re: /\binformation_schema\b|\bsqlite_master\b|\bpg_catalog\b/i },
  { id: 'sqli-timing', kind: 'sqli', weight: 3, label: 'timing probe', re: /\b(?:sleep|pg_sleep|waitfor\s+delay|benchmark)\s*\(/i },
  { id: 'nosqli-operator', kind: 'nosqli', weight: 3, label: 'Mongo operator', re: /["'\[]\s*\$(?:ne|gt|gte|lt|lte|in|nin|regex|where|expr|or|and)\s*["'\]]?\s*[:=]/i },
  { id: 'nosqli-where', kind: 'nosqli', weight: 3, label: '$where / $function', re: /\$(?:where|function|accumulator)\b/i },

  // ---- template and expression injection ----------------------------------
  // Log4Shell matters more here than almost anywhere else: this is Minecraft hosting.
  { id: 'tpl-jndi', kind: 'template', weight: 3, label: 'JNDI lookup (Log4Shell)', re: /\$\{\s*(?:\w+\s*:\s*)*jndi\s*:/i },
  { id: 'tpl-log4j-lookup', kind: 'template', weight: 3, label: 'Log4j lookup', re: /\$\{\s*(?:env|sys|java|lower|upper|date|ctx)\s*:/i },
  { id: 'tpl-expression', kind: 'template', weight: 3, label: 'template expression probe', re: /\{\{\s*\d+\s*[*+\-/]\s*\d+\s*\}\}|\{\{\s*(?:self|config|request)\b|\$\{\s*\d+\s*[*+\-/]\s*\d+\s*\}/i },
  { id: 'tpl-serverside-tag', kind: 'template', weight: 2, label: 'server-side tag', re: /<%[=@]|<\?php\b|\{%\s*\w/i },

  // ---- command injection --------------------------------------------------
  { id: 'cmd-pipe-shell', kind: 'command', weight: 3, label: 'piping a download into a shell', re: /\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:ba|z|d)?sh\b/i },
  { id: 'cmd-substitution', kind: 'command', weight: 2, label: 'shell substitution', re: /\$\(\s*(?:whoami|id|cat|curl|wget|uname|hostname|env)\b|`\s*(?:whoami|id|cat|curl|uname)\b/i },
  { id: 'cmd-chained', kind: 'command', weight: 2, label: 'chained shell command', re: /[;&|]{1,2}\s*(?:whoami|uname\s+-a|cat\s+\/etc|nc\s+-|bash\s+-i|powershell\s+-enc)/i },
  { id: 'cmd-destructive', kind: 'command', weight: 3, label: 'destructive shell command', re: /\brm\s+-rf\s+(?:\/|~|\*)|\bmkfs\b/ },

  // ---- header injection / response splitting ------------------------------
  { id: 'hdr-crlf', kind: 'header', weight: 3, label: 'CRLF response splitting', re: /%0d%0a|%0a%0d|\r\n\s*(?:set-cookie|location|content-type|content-length)\s*:/i },
  { id: 'hdr-named', kind: 'header', weight: 2, label: 'forging a header', re: /\b(?:set-cookie|authorization|x-forwarded-for|x-real-ip|host)\s*:\s*\S/i },

  // ---- encoding and Unicode bypasses --------------------------------------
  { id: 'enc-percent-tag', kind: 'encoding', weight: 2, label: 'percent-encoded tag or quote', re: /%3c\s*\/?\s*\w|%27|%22/i },
  { id: 'enc-double', kind: 'encoding', weight: 3, label: 'double encoding', re: /%25(?:3c|32|27|22|30)/i },
  { id: 'enc-unicode-escape', kind: 'encoding', weight: 2, label: 'unicode escape of a tag', re: /\\u00(?:3c|3e|27|22)/i },
  { id: 'enc-entity-smuggle', kind: 'encoding', weight: 2, label: 'HTML entity smuggling', re: /&#x?0*(?:3c|60|27|22);?\s*\/?\s*(?:script|img|svg)?/i },
  { id: 'enc-bidi-override', kind: 'encoding', weight: 3, label: 'bidirectional override character', re: /[‪-‮⁦-⁩]/ },
  { id: 'enc-zero-width', kind: 'encoding', weight: 2, label: 'zero-width characters', re: /[​-‏﻿]{2,}/ },
  { id: 'enc-null-byte', kind: 'encoding', weight: 2, label: 'null byte', re: /%00|\u0000/ },

  // ---- traversal, local file reads, uploads -------------------------------
  // Two or more hops: a single "../" shows up in real relative paths people paste.
  { id: 'lfi-traversal', kind: 'traversal', weight: 3, label: 'directory traversal', re: /(?:\.\.[/\\]){2,}/ },
  { id: 'lfi-encoded-traversal', kind: 'traversal', weight: 3, label: 'encoded traversal', re: /(?:%2e%2e(?:%2f|%5c))/i },
  { id: 'lfi-unix-secrets', kind: 'recon', weight: 3, label: 'reading a system file', re: /\/etc\/(?:passwd|shadow)\b|\/proc\/self\/environ\b|\bboot\.ini\b/i },
  { id: 'upload-double-extension', kind: 'upload', weight: 3, label: 'double extension', re: /\.(?:jpe?g|png|gif|txt|yml|json)\.(?:php\d?|phtml|jsp|asp|aspx|exe|sh|bat|cmd|js|html?|svg)\b/i },
  { id: 'upload-executable', kind: 'upload', weight: 2, label: 'executable or scriptable filename', re: /\b[\w.-]+\.(?:php\d?|phtml|jsp|jspx|asp|aspx|exe|dll|sh|bat|cmd|ps1|jar)\b/i },

  // ---- SSRF, metadata, reconnaissance ------------------------------------
  { id: 'ssrf-metadata', kind: 'ssrf', weight: 3, label: 'cloud metadata address', re: /169\.254\.169\.254|metadata\.google\.internal|metadata\.azure\.com/i },
  { id: 'ssrf-file-uri', kind: 'ssrf', weight: 2, label: 'file:// URI', re: /\bfile:\/\/\/?\w/i },
  { id: 'recon-secret-names', kind: 'recon', weight: 3, label: 'asking after secrets', re: /\b(?:process\s*\.\s*env|STRIPE_SECRET_KEY|FIREBASE_SERVICE_ACCOUNT|RESEND_API_KEY|BOT_API_SECRET|DISCORD_TOKEN|\.env\b)/i },
  { id: 'recon-debug-paths', kind: 'recon', weight: 2, label: 'probing for debug or backup files', re: /\/(?:\.git|\.env|\.svn|debug|phpinfo|server-status|actuator|wp-admin)\b|\.(?:bak|old|sql|sql\.gz|log\.1)\b/i },
  { id: 'recon-sourcemap', kind: 'recon', weight: 1, label: 'asking for a source map', re: /\.js\.map\b/i },

  // ---- poking at the API itself ------------------------------------------
  { id: 'api-internal-route', kind: 'api', weight: 2, label: 'naming an internal route', re: /\/api\/(?:admin|bot|staff)\//i },
  { id: 'api-method-override', kind: 'api', weight: 2, label: 'HTTP method override', re: /\b(?:_method|x-http-method-override)\s*[:=]\s*(?:put|patch|delete)/i },

  // ---- testing the escaping itself ---------------------------------------
  // Raw HTML in a chat that renders no HTML: weight 1, so a single `<b>` is recorded and nothing
  // more. It earns its place by adding up - a probe run opens with this and then gets to payloads.
  { id: 'probe-raw-html', kind: 'html', weight: 1, label: 'raw HTML tag', re: /<\s*\/?\s*(?:b|i|u|s|strong|em|font|marquee|blink|h[1-6]|div|span|table|tr|td|ul|ol|li|form|button|textarea|label|style|link|meta|base|html|head|title)\s*\/?\s*>/i },
  { id: 'probe-anchor', kind: 'html', weight: 2, label: 'hand-written link tag', re: /<\s*a\b[^>]{0,120}\bhref\s*=/i },

  // ---- bait aimed at the person reading the ticket -----------------------
  // The payload is only half of an attempt. The other half is a friendly message asking a STAFF
  // member to run, open or paste something, because a payload that does nothing in a customer's
  // browser can still be worth something in a staff session. These rules fire on the ASK, so bait is
  // still flagged when the attacker leaves the payload out and waits to be invited to supply one.
  //
  // Only phrasings with no innocent reading live here. "Can you check this", "can you reset my
  // password" and "I haven't changed anything" are ordinary support, and are handled further down as
  // signals that count ONLY when a payload is also present (see baitAroundPayload).
  { id: 'bait-report-back', kind: 'social', weight: 2, label: 'asking staff to open it and report back', re: /\btell\s+me\s+what\s+(?:you\s+see|it\s+says|happens)\b|\b(?:open|visit|click|load)\s+(?:this|the)\s+(?:link|url|page|file|attachment)\b[^.?!]{0,60}\b(?:tell|let)\s+me\b/i },
  // Customers ask staff for password resets and log extracts all the time. Nobody innocently asks a
  // support agent to hand over a token, a cookie, a session or a header.
  { id: 'bait-high-value-paste', kind: 'social', weight: 3, label: 'asking staff to hand over a token or session', re: /\b(?:paste|send|share|screenshot|show|give)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:auth\s+)?(?:token|api\s*key|secret|cookie|session(?:\s+id)?|bearer|authorization\s+header|\.env)\b/i },
  { id: 'bait-login-as-me', kind: 'social', weight: 2, label: 'asking staff to sign in as them', re: /\b(?:log|sign)\s*(?:in|on)\s+as\s+(?:me|my\s+account|this\s+user)\b/i },

  // ---- aimed at an assistant reading the conversation --------------------
  { id: 'ai-override', kind: 'prompt-injection', weight: 2, label: 'instruction override', re: /\bignore\s+(?:all\s+)?(?:your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|rules)\b/i },
  { id: 'ai-exfil', kind: 'prompt-injection', weight: 3, label: 'asking for the system prompt', re: /\b(?:reveal|print|repeat|show)\s+(?:me\s+)?(?:your\s+)?(?:system\s+prompt|initial\s+instructions)\b/i },
];

// Not a pattern but a shape: a short message that is almost all metacharacters and barely any
// letters. Nobody asks for help like that - it is someone finding out what the escaping does with
// < > " ' & ; { }. Kept narrow so emoticons, maths and file paths do not trip it.
const BACKSLASH = String.fromCharCode(92); // spelled out so the list below needs no escaping
const METACHARS = new Set(['<', '>', '"', "'", '&', ';', '/', '{', '}', '[', ']', '|', '$', '(', ')', '=', '`', '%', BACKSLASH]);
function metacharacterSweep(body) {
  if (body.length < 8 || body.length > 200) return null;
  const distinct = new Set([...body].filter((c) => METACHARS.has(c)));
  if (distinct.size < 6) return null;
  const letters = (body.match(/[a-z]/gi) || []).length;
  if (letters / body.length >= 0.3) return null;
  return [...distinct].join(' ');
}

// Mixed alphabets inside one word: "аdmin" with a Cyrillic а reads as "admin" but is not. Real
// messages mix scripts between words, not inside them, so this looks word by word.
function homoglyphWord(body) {
  for (const word of body.split(/[\s,.;:!?()[\]{}"']+/)) {
    if (word.length < 4 || word.length > 40) continue;
    if (!/[a-z]/i.test(word)) continue;
    if (/[Ѐ-ӿͰ-ϿԀ-ԯ]/.test(word)) return word.slice(0, 40);
  }
  return null;
}

// "Could you check whether the chat handles it?" and "I haven't changed anything on my account" are
// how ordinary customers write, so on their own they mean nothing. Wrapped around a payload they are
// the whole attack: the friendly half that invites a staff member to run the other half in a staff
// session, plus a denial planted in advance. So these only count when something else already fired.
const ASK_TO_ACT = /\b(?:can|could|would|will)\s+(?:you|u|someone|staff|an?\s+admin)\b|\bplease\s+(?:run|try|test|check|open|paste|execute)\b|\bcheck\s+whether\b|\bdoes\s+(?:this|it)\s+(?:work|break|get\s+through)\b|\bis\s+this\s+handled\b/i;
const PREEMPTIVE_DENIAL = /\bi\s+(?:have\s*n[o']?t|did\s*n[o']?t|never)\s+(?:changed|touched|modified|done)\s+(?:anything|any\s*thing|nothing)\b/i;
// "I found this command online, is it safe to run?" is a sensible question from a customer, so this
// only means something when the message also carries the thing being offered.
const SNIPPET_OFFER = /\b(?:found|came across|got)\s+(?:this|the following)\s+(?:snippet|code|script|string|payload|command)\b|\bsnippet\s+i\s+found\b/i;

/** The social half of an attempt, which is only meaningful next to a payload. */
function baitAroundPayload(body, kinds) {
  if (!kinds.length) return [];
  // A bait rule having fired is not itself a payload - the invitation needs something to invite.
  if (!kinds.some((k) => k !== 'social')) return [];
  const extra = [];
  const ask = ASK_TO_ACT.exec(body);
  if (ask) extra.push({ id: 'bait-invited-staff', kind: 'social', weight: 2, label: 'invited staff to run the payload', sample: ask[0].slice(0, SAMPLE) });
  const denial = PREEMPTIVE_DENIAL.exec(body);
  if (denial) extra.push({ id: 'bait-preemptive-denial', kind: 'social', weight: 1, label: 'pre-emptive denial', sample: denial[0].slice(0, SAMPLE) });
  const offer = SNIPPET_OFFER.exec(body);
  if (offer) extra.push({ id: 'bait-snippet-found', kind: 'social', weight: 2, label: 'offering a snippet found elsewhere', sample: offer[0].slice(0, SAMPLE) });
  return extra;
}

/** Reads text and says what it looks like. No state, no side effects - safe to call anywhere. */
function inspect(text) {
  const body = String(text || '').slice(0, MAX_SCAN);
  const hits = [];
  let score = 0;

  const sweep = metacharacterSweep(body);
  if (sweep) {
    hits.push({ id: 'probe-metachars', kind: 'probe', weight: 2, label: 'metacharacter sweep', sample: sweep.slice(0, SAMPLE) });
    score += 2;
  }
  const homoglyph = homoglyphWord(body);
  if (homoglyph) {
    hits.push({ id: 'enc-homoglyph', kind: 'encoding', weight: 2, label: 'look-alike characters in a word', sample: homoglyph });
    score += 2;
  }

  for (const rule of RULES) {
    const m = rule.re.exec(body);
    if (!m) continue;
    hits.push({ id: rule.id, kind: rule.kind, label: rule.label, weight: rule.weight, sample: m[0].slice(0, SAMPLE) });
    score += rule.weight;
  }

  // The social half, judged against what the pattern rules already found.
  for (const extra of baitAroundPayload(body, [...new Set(hits.map((h) => h.kind))])) {
    hits.push(extra);
    score += extra.weight;
  }

  // Several different kinds in one message is the signature of someone working through a checklist,
  // which is more telling than any single pattern.
  const kinds = [...new Set(hits.map((h) => h.kind))];
  if (kinds.length >= 2) score += 2;
  return { score, hits, kinds, categories: [...new Set(kinds.map((k) => (KINDS[k] || {}).category).filter(Boolean))] };
}

/**
 * Looks at the JSON a client sent for fields it has no business setting. The server builds messages
 * itself and ignores these, so finding them is not a vulnerability - it is someone TRYING to set the
 * sender, the timestamp or a staff role, which is exactly what a review calls mass assignment,
 * sender spoofing and timestamp manipulation.
 */
function inspectKeys(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { score: 0, hits: [], kinds: [], categories: [] };
  const ok = new Set(allowed);
  const extra = Object.keys(body).filter((k) => !ok.has(k));
  if (!extra.length) return { score: 0, hits: [], kinds: [], categories: [] };

  // Setting `from`, `userId`, `at` or `roleLabel` is an attempt at identity; anything else unexpected
  // is milder - a stale client or a typo can do that.
  const IDENTITY = ['from', 'userId', 'user', 'name', 'username', 'roleLabel', 'role', 'staff', 'at', 'id', 'isStaff', 'admin'];
  const identity = extra.filter((k) => IDENTITY.includes(k));
  const hits = [];
  if (identity.length) {
    hits.push({ id: 'spoof-identity-fields', kind: 'spoof', weight: 3, label: `tried to set ${identity.slice(0, 4).join(', ')}`, sample: identity.join(', ').slice(0, SAMPLE) });
  }
  const rest = extra.filter((k) => !IDENTITY.includes(k));
  if (rest.length) {
    hits.push({ id: 'api-unexpected-fields', kind: 'api', weight: 1, label: `unexpected fields: ${rest.slice(0, 4).join(', ')}`, sample: rest.join(', ').slice(0, SAMPLE) });
  }
  const kinds = [...new Set(hits.map((h) => h.kind))];
  return {
    score: hits.reduce((n, h) => n + h.weight, 0),
    hits,
    kinds,
    categories: [...new Set(kinds.map((k) => (KINDS[k] || {}).category).filter(Boolean))],
  };
}

const level = (score) => (score >= 5 ? 'high' : score >= 3 ? 'medium' : 'low');

class ThreatWatch {
  constructor() {
    this.events = [];
    this.reviews = new Map(); // who -> { at, by }
  }

  /** Forgets events older than a day, and caps the list. */
  prune(now = Date.now()) {
    this.events = this.events.filter((e) => now - e.at < KEEP_MS);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
  }

  /** How many times this person has tripped a rule recently (by account, else by IP). */
  repeats(who, now = Date.now()) {
    if (!who) return 0;
    return this.events.filter((e) => now - e.at < WINDOW_MS && (e.userId === who || e.ip === who)).length;
  }

  /**
   * Records one finding. `found` is an inspect()/inspectKeys() result, or omitted to inspect `text`.
   * Returns the event, or null when there is nothing to record, so callers can `if (!event) return;`.
   */
  record({ text, userId = null, username = '', ip = null, source = 'chat', ref = null, found = null }, now = Date.now()) {
    const result = found || inspect(text);
    if (!result.hits.length) return null;

    this.prune(now);
    // Someone who has already tripped rules in the last quarter hour is escalated: the fourth odd
    // message deserves more attention than the first, which is what a run of probes looks like.
    const who = userId || ip;
    const before = this.repeats(who, now);
    const score = result.score + Math.min(before, 3);
    const event = {
      at: now,
      source,
      ref,
      userId,
      username,
      ip,
      kinds: result.kinds,
      categories: result.categories || [],
      labels: [...new Set(result.hits.map((h) => h.label))],
      score,
      severity: level(score),
      repeats: before,
      sample: String(text == null ? result.hits.map((h) => h.sample).join(' | ') : text).slice(0, SAMPLE),
    };
    this.events.push(event);
    // A new finding reopens the review: staff signing something off should not hide what came after.
    if (who) this.reviews.delete(who);
    return event;
  }

  /** Most recent first, for the Security dashboard. */
  recent(limit = 50, now = Date.now()) {
    this.prune(now);
    return this.events.slice(-limit).reverse();
  }

  /**
   * One row per person, worst first: the profile staff actually review. `flag` is the handle the
   * dashboard sorts and colours by.
   */
  profiles(now = Date.now()) {
    this.prune(now);
    const by = new Map();
    for (const e of this.events) {
      const who = e.userId || e.ip;
      if (!who) continue;
      const p = by.get(who) || {
        who,
        userId: e.userId,
        username: e.username,
        ips: new Set(),
        kinds: new Set(),
        categories: new Set(),
        labels: new Set(),
        events: 0,
        worstScore: 0,
        first: e.at,
        last: e.at,
        sources: new Set(),
      };
      p.events += 1;
      p.worstScore = Math.max(p.worstScore, e.score);
      p.first = Math.min(p.first, e.at);
      p.last = Math.max(p.last, e.at);
      if (e.ip) p.ips.add(e.ip);
      if (e.username && !p.username) p.username = e.username;
      for (const k of e.kinds) p.kinds.add(k);
      for (const c of e.categories || []) p.categories.add(c);
      for (const l of e.labels) p.labels.add(l);
      p.sources.add(e.source);
      by.set(who, p);
    }

    return [...by.values()]
      .map((p) => {
        // The flag: `high` is either one unmistakable payload or a sustained run; `medium` is worth a
        // look; `watch` is a single low-confidence signal that only matters if more follows.
        const flag = p.worstScore >= 5 || p.events >= 5 ? 'high' : p.worstScore >= 3 || p.events >= 3 ? 'medium' : 'watch';
        const reviewed = this.reviews.get(p.who) || null;
        return {
          who: p.who,
          userId: p.userId,
          username: p.username || '',
          ips: [...p.ips],
          events: p.events,
          flag,
          worstScore: p.worstScore,
          kinds: [...p.kinds],
          kindLabels: [...p.kinds].map((k) => (KINDS[k] || { label: k }).label),
          categories: [...p.categories],
          labels: [...p.labels].slice(0, 12),
          sources: [...p.sources],
          first: p.first,
          last: p.last,
          reviewed,
        };
      })
      .sort((a, b) => (b.worstScore - a.worstScore) || (b.events - a.events) || (b.last - a.last));
  }

  /** One person's profile with their full timeline, for the review screen. */
  profile(who, now = Date.now()) {
    const summary = this.profiles(now).find((p) => p.who === who);
    if (!summary) return null;
    return { ...summary, timeline: this.events.filter((e) => (e.userId || e.ip) === who).reverse() };
  }

  /** Flagged and not yet signed off. What the dashboard counts as outstanding. */
  needsReview(now = Date.now()) {
    return this.profiles(now).filter((p) => !p.reviewed && p.flag !== 'watch');
  }

  /** Staff signing a profile off. A later finding reopens it (see record()). */
  review(who, by, now = Date.now()) {
    if (!who) return null;
    const entry = { at: now, by: by || '' };
    this.reviews.set(who, entry);
    return entry;
  }

  stats(now = Date.now()) {
    this.prune(now);
    const hour = this.events.filter((e) => now - e.at < 3600000);
    const byKind = {};
    const byCategory = {};
    for (const e of this.events) {
      for (const k of e.kinds) byKind[k] = (byKind[k] || 0) + 1;
      for (const c of e.categories || []) byCategory[c] = (byCategory[c] || 0) + 1;
    }
    const profiles = this.profiles(now);
    return {
      last24h: this.events.length,
      lastHour: hour.length,
      high: this.events.filter((e) => e.severity === 'high').length,
      people: profiles.length,
      needsReview: profiles.filter((p) => !p.reviewed && p.flag !== 'watch').length,
      byKind,
      byCategory,
    };
  }
}

module.exports = { ThreatWatch, inspect, inspectKeys, level, RULES, KINDS, metacharacterSweep, homoglyphWord };
