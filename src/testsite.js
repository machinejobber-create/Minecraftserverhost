'use strict';
// Test site mode (TREEHOST_TEST_SITE=1, set by tools/Start-Testers.ps1): a Tree Host on a home PC that anyone with the
// tester link can try, for example live on stream.
//  - A short feed of what happens (servers made and started) for the stream overlays (public/overlay/).
// Testers' servers are never deleted on a schedule: there is no reset and no countdown anywhere.

class TestSite {
  constructor({ manager }) {
    this.manager = manager;
    this.feed = []; // newest last: { id, at, type, user, server }
    this.seq = 0;
  }

  info() {
    return {
      resetHours: 0,
      nextResetAt: null,
      lastResetAt: null,
      disclaimer: 'This is a test site: servers run on a home PC, not dedicated hardware, so they may be slow.',
    };
  }

  /** Something worth showing on stream. Only names people chose themselves, never emails or addresses. */
  event(type, { user = '', server = '' } = {}) {
    const clean = (v) => String(v || '').replace(/[^\p{L}\p{N} _.!?'-]/gu, '').trim().slice(0, 32);
    this.feed.push({ id: ++this.seq, at: Date.now(), type, user: clean(user), server: clean(server) });
    if (this.feed.length > 100) this.feed.splice(0, this.feed.length - 100);
  }

  start() {}
}

module.exports = { TestSite };
