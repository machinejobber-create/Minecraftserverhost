'use strict';
// Removes developer comments from the JavaScript, CSS and HTML the website serves, so "View source" (Ctrl+U) and
// DevTools show the code without our internal notes. The files on disk keep every comment.
//
// The JavaScript stripper is a small tokenizer: it understands strings, template literals (with nested ${...}) and
// regular expression literals, so a // or /* inside any of them is left alone. As a safety net the result must
// compile; if it does not, the original file is served instead. Code itself is never renamed or rewritten.
const vm = require('vm');

// Words after which a "/" starts a regular expression, not a division.
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const isIdStart = (c) => /[A-Za-z_$#\u0080-￿]/.test(c);
const isIdPart = (c) => /[\w$\u0080-￿]/.test(c);

// The output is built from untouched slices of the source with only the comments cut out (never char by char), and
// every look-around reads the source, so cleaning stays linear in the file's size.

/**
 * Cuts the comment src[a, b) out. A comment alone on its line(s) takes the whole line with it; otherwise the spaces
 * before it go and it becomes a line break (if it spanned lines), nothing (at the end of a line) or a single space.
 */
function cutter(src) {
  const parts = [];
  let last = 0;
  const cut = (a, b) => {
    let s = a;
    while (s > last && (src[s - 1] === ' ' || src[s - 1] === '\t')) s--;
    const lineStart = s === 0 || src[s - 1] === '\n';
    let e = b;
    while (e < src.length && (src[e] === ' ' || src[e] === '\t')) e++;
    const eol = src[e] === '\n' ? 1 : src[e] === '\r' && src[e + 1] === '\n' ? 2 : 0;
    const atEol = eol > 0 || e >= src.length;
    let rep = '';
    if (lineStart && atEol) e += eol; // the whole line was the comment: drop the line
    else if (!atEol) { rep = src.slice(a, b).includes('\n') ? '\n' : ' '; e = b; } // keeps tokens apart
    parts.push(src.slice(last, s), rep);
    last = e;
  };
  const done = () => (parts.length ? parts.join('') + src.slice(last) : src);
  return { cut, done };
}

function stripJs(src) {
  const n = src.length;
  const { cut, done } = cutter(src);
  let i = 0;
  let regexOk = true; // would a "/" here start a regular expression?
  const stack = []; // open braces: 'b' a normal block/object, 't' a template literal's ${

  // Skips a template literal's text from i (just after ` or }) to its end or its next ${.
  const template = () => {
    while (i < n) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i++; regexOk = false; return; }
      if (c === '$' && src[i + 1] === '{') { i += 2; stack.push('t'); regexOk = true; return; }
      i++;
    }
  };

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    // Comments
    if (c === '/' && (d === '/' || d === '*')) {
      let j;
      if (d === '/') {
        j = src.indexOf('\n', i);
        if (j < 0) j = n;
        else if (src[j - 1] === '\r') j--;
      } else {
        j = src.indexOf('*/', i + 2);
        j = j < 0 ? n : j + 2;
      }
      cut(i, j);
      i = j;
      continue;
    }
    // Strings
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; else if (src[j] === '\n') break; j++; }
      i = j + 1;
      regexOk = false;
      continue;
    }
    // Template literals
    if (c === '`') { i++; template(); continue; }
    // Regular expression literals
    if (c === '/' && regexOk) {
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < n) {
        const r = src[j];
        if (r === '\\') { j += 2; continue; }
        if (r === '\n' || r === '\r') break;
        if (r === '[') inClass = true;
        else if (r === ']') inClass = false;
        else if (r === '/' && !inClass) { ok = true; break; }
        j++;
      }
      if (ok) {
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        i = j;
        regexOk = false;
        continue;
      }
    }
    // Words and numbers
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isIdPart(src[j])) j++;
      const word = src.slice(i, j);
      let k = i - 1;
      while (k >= 0 && /\s/.test(src[k])) k--;
      const afterDot = src[k] === '.' && src[k - 1] !== '.'; // a property name (x.return), not a spread (...rest)
      i = j;
      regexOk = !afterDot && REGEX_AFTER_WORD.has(word);
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(d || ''))) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) j++;
      i = j;
      regexOk = false;
      continue;
    }
    // Braces (they also close a template literal's ${ ... })
    if (c === '{') { stack.push('b'); i++; regexOk = true; continue; }
    if (c === '}') {
      i++;
      if (stack.pop() === 't') { template(); continue; }
      regexOk = true;
      continue;
    }
    i++;
    if (/\s/.test(c)) continue;
    // Any other punctuation: ) and ] end a value, everything else expects one next.
    regexOk = !(c === ')' || c === ']');
  }
  return done();
}

function stripCss(src) {
  const n = src.length;
  const { cut, done } = cutter(src);
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; j++; }
      i = j + 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      let j = src.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      cut(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return done();
}

/** An inline <script> or <style> element with its comments removed (JSON, modules and anything odd: unchanged). */
function cleanInline(el) {
  const m = /^(<(script|style)\b([^>]*)>)([\s\S]*?)(<\/\2\s*>)$/i.exec(el);
  if (!m) return el;
  const [, open, tag, attrs, body, close] = m;
  if (tag.toLowerCase() === 'style') return open + stripCss(body) + close;
  const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1];
  if (type && !/^(text|application)\/javascript$/i.test(type)) return el; // JSON-LD, modules, templates
  const out = stripJs(body);
  return compiles(body) && compiles(out) ? open + out + close : el;
}

/** HTML comments go; inline scripts and styles lose their comments; textarea and pre are left exactly as they are. */
function stripHtml(src) {
  return src
    .split(/(<(script|style|textarea|pre)\b[\s\S]*?<\/\2\s*>)/i)
    .map((part, k) => {
      if (k % 3 === 2) return ''; // the captured tag name
      if (k % 3 === 1) return cleanInline(part); // a raw-text element
      return part
        .replace(/\n[ \t]*<!--(?!\[if)[\s\S]*?-->[ \t]*(?=\r?\n)/g, '')
        .replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
    })
    .join('');
}

const compiles = (code) => {
  try { new vm.Script(code); return true; } catch { return false; }
};

/** The cleaned file for an extension; the original when the type isn't handled or a cleaned script wouldn't compile. */
function clean(text, ext) {
  try {
    if (ext === '.js') {
      const out = stripJs(text);
      // Serve the cleaned script only when both it and the original compile (anything unexpected: the original).
      return compiles(text) && compiles(out) ? out : text;
    }
    if (ext === '.css') return stripCss(text);
    if (ext === '.html') return stripHtml(text);
  } catch {}
  return text;
}

module.exports = { stripJs, stripCss, stripHtml, clean };
