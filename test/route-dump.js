'use strict';
// Helper for test/route-protection.test.js: loads src/server.js with its route list exposed and prints every route's
// protection as JSON, then exits. Run with TREEHOST_DATA (a temp folder) and TREEHOST_PORT set.
const Module = require('module');
const path = require('path');
const target = path.resolve(__dirname, '..', 'src', 'server.js');
const compile = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  if (path.resolve(filename) === target) {
    content = content.replace('routes.push({ method, re, keys, handler, opts });', 'routes.push({ method, re, keys, handler, opts, pattern }); global.__routes = routes;');
  }
  return compile.call(this, content, filename);
};
console.log = () => {}; // the server's start-up chatter
console.warn = () => {};
require(target);
setTimeout(() => {
  const rows = (global.__routes || []).map((r) => ({
    method: r.method, pattern: r.pattern, public: !!r.opts.public, perm: r.opts.perm || null, src: r.handler.toString(),
  }));
  process.stdout.write(`${JSON.stringify(rows)}\n`, () => process.exit(0));
}, 2000);
