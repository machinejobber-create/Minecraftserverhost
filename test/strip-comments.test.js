'use strict';
// The comment stripper used when serving the website (src/strip-comments.js): comments go, code and strings stay.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { stripJs, stripCss, stripHtml, clean } = require('../src/strip-comments');

test('removes line and block comments, keeps code', () => {
  assert.equal(stripJs('// note\nconst a = 1; // why\n/* block */\nlet b = 2;\n'), 'const a = 1;\nlet b = 2;\n');
  assert.equal(stripJs('f(a /* x */, b)'), 'f(a , b)');
});

test('leaves comment-like text inside strings, templates and regexes alone', () => {
  const src = String.raw`const u = 'https://x.com/a'; const s = "/* not */";
const t = ${'`'}http://y // ${'${'}a /* gone */ + ${'`'}//inner${'`'}} /* kept */${'`'};
const r = /\/\/[/*]/g; const d = a / b / c;
if (x) y = /\/*/.test(y);`;
  const out = stripJs(src);
  for (const keep of ["'https://x.com/a'", '"/* not */"', '`//inner`', '/* kept */', String.raw`/\/\/[/*]/g`, 'a / b / c', String.raw`/\/*/.test`]) {
    assert.ok(out.includes(keep), `kept ${keep}`);
  }
  assert.ok(!out.includes('gone'));
  new vm.Script(out);
});

test('CSS and HTML comments go; raw text blocks are kept', () => {
  assert.equal(stripCss('a{color:red}/* x */\n/* y */\nb{content:"/* s */"}'), 'a{color:red}\nb{content:"/* s */"}');
  const html = '<p>hi</p>\n<!-- secret -->\n<pre><!-- keep --></pre><script>// gone\nlet a=1</script><script type="application/ld+json">{"a":"//x"}</script>';
  const out = stripHtml(html);
  assert.ok(!out.includes('secret') && !out.includes('gone'));
  assert.ok(out.includes('<pre><!-- keep --></pre>') && out.includes('{"a":"//x"}') && out.includes('let a=1'));
});

test('every public script still compiles after cleaning, and cleaning twice changes nothing', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(__dirname, '..', 'public')).filter((f) => f.endsWith('.js'))) {
    const out = clean(fs.readFileSync(f, 'utf8'), '.js');
    new vm.Script(out, { filename: f });
    assert.equal(clean(out, '.js'), out, f);
  }
});
