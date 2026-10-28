'use strict';
// "Work at Tree Host": the list at /jobs, and one job at /jobs/<id> with its form.
//
// One page per job, not a form that unfolds under a list. A job is a thing people send each other,
// and a careers page where every role lives at the same address is one that can never be shared or
// linked from anywhere. It also means the form is the whole page while you are filling it in,
// rather than something you scroll past four other roles to reach.
//
// Both views are this one script: the server serves the same shell either way and puts the job's id
// in <body data-job>, so there is no second page to keep in step with the first.

(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const root = $('#jobs-root');
  if (!root) return;

  const JOB_ID = document.body.dataset.job || '';
  const state = { openings: [], me: null, mine: [], account: null };

  const STATUS = {
    new: ['Sent', 'We have it. Nobody has read it yet.'],
    reading: ['Being read', 'Someone has opened it.'],
    interview: ['Call booked', 'You got through the first part.'],
    accepted: ['Accepted', 'Check your Tree Host inbox.'],
    declined: ['Not this time', 'You can apply again later.'],
  };

  const fmtWhen = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const appliedTo = (id) => state.mine.find((a) => a.jobId === id && a.status !== 'declined');
  const openCount = () => state.mine.filter((a) => a.status === 'new' || a.status === 'reading' || a.status === 'interview').length;

  function spotsPill(j) {
    if (j.left === null || j.left === undefined) return '';
    if (j.left <= 0) return '<span class="pill">Filled</span>';
    return `<span class="pill ${j.left <= 1 ? 'warn' : 'green'}">${j.left} place${j.left === 1 ? '' : 's'} left</span>`;
  }

  // ---------------------------------------------------------------- the list

  function drawList() {
    const open = state.openings.filter((j) => j.open);
    root.innerHTML = `
      <header class="jb-hero">
        <h1>Work at Tree Host</h1>
        <p class="jb-lede">We're small, we haven't launched, and there is more to do than there are people. If you want
          a job where what you build is in front of customers the same week, this is one of those.</p>
      </header>

      <div class="jb-note">
        <h2>Before you start</h2>
        <ul>
          <li><b>You need a Tree Host account.</b> Every job, including the ones that never touch code. It's how we know
            who sent an application, and it's the account your role goes on if we say yes.</li>
          <li><b>Answer the questions properly.</b> We read them. Short answers get declined, and an answer that reads
            like it came out of a chatbot gets declined faster.</li>
          <li><b>Be honest about your level.</b> "I've never done this but here's what I'd try" is a real answer and it
            has got people hired. Claiming things you can't do has not.</li>
          <li><b>We reply either way</b>, in your Tree Host inbox and by email.</li>
        </ul>
      </div>

      <h2 class="jb-h">${open.length ? `${open.length} open role${open.length === 1 ? '' : 's'}` : 'Open roles'}</h2>
      ${open.length
        ? `<div class="jb-list">${open.map(cardHtml).join('')}</div>`
        : '<p class="form-hint">Nothing is open right now. Worth checking back &mdash; this changes.</p>'}

      ${faqHtml()}`;
  }

  function cardHtml(j) {
    const mine = appliedTo(j.id);
    return `<a class="jb-card" href="/jobs/${esc(j.id)}">
      <div class="jb-card-main">
        <div class="jb-card-head">
          <h3>${esc(j.title)}</h3>
          ${mine ? '<span class="pill green">You’ve applied</span>' : spotsPill(j)}
        </div>
        <p class="jb-card-blurb">${esc(j.blurb)}</p>
        <div class="jb-tags">
          <span class="jb-tag">${esc(j.minAge)}+</span>
          ${j.trial ? '<span class="jb-tag">Trial period</span>' : ''}
          <span class="jb-tag">Remote</span>
        </div>
      </div>
      <span class="jb-card-go" aria-hidden="true">${mine ? 'View' : 'Apply'} →</span>
    </a>`;
  }

  function faqHtml() {
    return `<section class="jb-faq">
      <h2 class="jb-h">Questions people ask</h2>
      <details class="jb-q"><summary>Is this paid?</summary>
        <p>Tree Host hasn't launched and is funded out of pocket, so be realistic: these start as volunteer or
          revenue-share while we get there, and we'll tell you exactly where that stands before you commit any real
          time. If that doesn't work for you, that's completely fair.</p></details>
      <details class="jb-q"><summary>How old do I have to be?</summary>
        <p>It depends on the job, and it says on each one. Anything that can see customer accounts, emails or payments
          is 18 and over, and that isn't something we can make an exception on.</p></details>
      <details class="jb-q"><summary>What happens to what I send you?</summary>
        <p>It goes to the people who read applications and nobody else. Every time one of them opens your application
          it's written to our audit log. Your date of birth is used to check the age limit for the job and isn't shown
          in the list of applicants. See the <a href="/privacy">Privacy Policy</a>.</p></details>
      <details class="jb-q"><summary>Can I apply for more than one?</summary>
        <p>Two at a time. Applying for everything at once tells us you don't mind which, which isn't the message you
          want to send.</p></details>
      <p class="form-hint" style="margin-top:18px">Not looking for a job but want to work with us anyway? There's the
        <a href="/creators">creator program</a>.</p>
    </section>`;
  }

  // ------------------------------------------------------------------ one job

  function drawJob() {
    const j = state.openings.find((x) => x.id === JOB_ID);
    if (!j) {
      root.innerHTML = `<header class="jb-hero"><h1>That job isn't here</h1>
        <p class="jb-lede">It may have been filled or taken down.</p></header>
        <p><a class="btn-cta" href="/jobs">See what's open</a></p>`;
      return;
    }
    const mine = appliedTo(j.id);
    root.innerHTML = `
      <nav class="jb-back"><a href="/jobs">&larr; All roles</a></nav>
      <header class="jb-hero">
        <div class="jb-card-head"><h1>${esc(j.title)}</h1>${mine ? '<span class="pill green">You’ve applied</span>' : spotsPill(j)}</div>
        <p class="jb-lede">${esc(j.blurb)}</p>
        <div class="jb-tags">
          <span class="jb-tag">${esc(j.minAge)}+</span>
          ${j.trial ? '<span class="jb-tag">Starts on a trial period</span>' : ''}
          <span class="jb-tag">Remote</span>
        </div>
      </header>

      <div class="jb-about">
        ${j.stack ? `<div class="jb-about-row"><h2>What it takes</h2><p>${esc(j.stack)}</p></div>` : ''}
        ${j.access ? `<div class="jb-about-row"><h2>What you'd be given</h2><p>${esc(j.access)}</p></div>` : ''}
        <div class="jb-about-row"><h2>What we ask of you</h2><p>Answer the questions below properly &mdash; we read
          them. Be honest about your level: "I've never done this but here's what I'd try" is a real answer. We reply
          either way, in your Tree Host inbox and by email.</p></div>
      </div>

      <h2 class="jb-h" id="apply">${mine ? 'Your application' : `Apply for ${esc(j.title)}`}</h2>
      <div id="jobs-apply"></div>`;
    drawApply(j, mine);
  }

  function drawApply(j, mine) {
    const box = $('#jobs-apply');

    if (!state.me) {
      box.innerHTML = `<div class="card jb-panel">
        <b>You need a Tree Host account to apply.</b>
        <p>It takes a minute, it's free, and it's the account your role goes on if we say yes. Come back here once
          you're signed in.</p>
        <div class="ja-row"><a class="btn-cta btn-sm" href="/dashboard?signup">Make an account</a>
          <a class="btn-ghost btn-sm" href="/dashboard">Sign in</a></div>
      </div>`;
      return;
    }

    if (mine) {
      box.innerHTML = `<div class="card jb-panel">
        <div class="jb-card-head"><b>${esc((STATUS[mine.status] || [mine.status])[0])}</b>
          <span class="form-hint">sent ${esc(fmtWhen(mine.at))}</span></div>
        <p>${esc((STATUS[mine.status] || ['', ''])[1])}</p>
        ${mine.interview ? `<div class="ja-sub ja-call">
          <b>Your call: ${esc(mine.interview.provider)}, ${esc(fmtWhen(mine.interview.at))}</b>
          ${mine.interview.note ? `<div class="form-hint" style="margin-top:4px">${esc(mine.interview.note)}</div>` : ''}
          <div class="ja-row"><a class="btn-cta btn-sm" href="${esc(mine.interview.url)}" target="_blank" rel="noopener">Join the call</a></div>
          <div class="form-hint" style="margin-top:8px">Can't make it? Reply to the email we sent and we'll move it.</div>
        </div>` : ''}
        ${cvBoxHtml(mine)}
      </div>`;
      bindCv();
      return;
    }

    if (!j.open) {
      box.innerHTML = `<div class="card jb-panel"><b>This one is closed.</b>
        <p>${j.left === 0 ? 'Every place has been filled. There may be more later.' : 'It is not taking applications at the moment.'}</p>
        <div class="ja-row"><a class="btn-ghost btn-sm" href="/jobs">See what else is open</a></div></div>`;
      return;
    }

    if (openCount() >= 2) {
      box.innerHTML = `<div class="card jb-panel"><b>You have two applications with us already.</b>
        <p>Wait to hear about those before sending another. Two at a time is the limit &mdash; applying for everything
          at once tells us you don't mind which.</p></div>`;
      return;
    }

    const acc = state.account || {};
    box.innerHTML = `<form id="ja-form" class="card jb-panel form-stack">
      <div class="ja-grid">
        <label class="form-field">Discord username
          <input name="discord" maxlength="40" required placeholder="yourname" autocomplete="off" spellcheck="false">
          <span class="form-hint">The new kind (all lowercase), not your display name.</span></label>

        <label class="form-field">Minecraft username
          <input name="mcName" maxlength="16" required value="${esc(acc.mcName || '')}" placeholder="YourMinecraftName" autocomplete="off" spellcheck="false">
          <span class="form-hint">So we know who you are in game.</span></label>

        <label class="form-field">Email
          <input name="email" type="email" maxlength="254" required value="${esc(acc.email || '')}" autocomplete="email">
          <span class="form-hint">Where we reply, either way.</span></label>

        <label class="form-field">Date of birth
          <input name="dob" type="date" required value="${esc(acc.birthDate || '')}" max="${new Date().toISOString().slice(0, 10)}">
          <span class="form-hint">This job is ${esc(j.minAge)}+ and we can't bend that.</span></label>
      </div>

      <fieldset class="form-group form-stack" style="gap:8px">
        <legend>Links <span class="muted">(optional, up to 5)</span></legend>
        <div class="form-hint">GitHub, LinkedIn, a portfolio, your channel &mdash; anything that shows what you do.</div>
        <div class="form-stack" style="gap:8px">
          ${[0, 1, 2, 3, 4].map((i) => `<input class="form-input" name="link${i}" maxlength="300" placeholder="${i === 0 ? 'https://github.com/you' : i === 1 ? 'https://www.linkedin.com/in/you' : 'https://…'}" autocomplete="off" spellcheck="false">`).join('')}
        </div>
      </fieldset>

      ${j.questions.map((q, n) => `<label class="form-field jb-q-field">
        <span class="jb-q-n">Question ${n + 1} of ${j.questions.length}</span>
        ${esc(q.label)}
        <textarea name="q_${esc(q.id)}" rows="${q.min > 60 ? 5 : q.min > 20 ? 3 : 2}" maxlength="2000" required placeholder=" "></textarea>
        <span class="form-hint" data-count="${esc(q.id)}">${q.hint ? `${esc(q.hint)} ` : ''}${q.min ? `At least ${q.min} characters.` : ''}</span></label>`).join('')}

      <div id="ja-error" class="form-error" hidden></div>
      <div class="ja-send">
        <button class="btn-cta" id="ja-send" type="submit">Send application</button>
        <p class="form-hint" style="margin:0">By sending this you agree we can keep what's in it to consider you, as
          described in the <a href="/privacy">Privacy Policy</a>.</p>
      </div>
    </form>`;

    const form = $('#ja-form');
    // Live counts. Being told "that needs more" only after pressing send is what makes people give up.
    for (const q of j.questions) {
      if (!q.min) continue;
      const ta = form[`q_${q.id}`];
      const note = form.querySelector(`[data-count="${q.id}"]`);
      const base = note.textContent;
      const tick = () => {
        const left = q.min - ta.value.trim().length;
        note.textContent = left > 0 ? `${base} ${left} more to go.` : base;
        note.classList.toggle('ready', left <= 0);
      };
      ta.addEventListener('input', tick);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#ja-error');
      const btn = $('#ja-send');
      errBox.hidden = true;
      btn.disabled = true;
      const answers = {};
      for (const q of j.questions) answers[q.id] = form[`q_${q.id}`].value;
      const links = [0, 1, 2, 3, 4].map((i) => form[`link${i}`].value).filter((v) => v.trim());
      try {
        const r = await fetch('/api/jobs/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: j.id, discord: form.discord.value, mcName: form.mcName.value, email: form.email.value, dob: form.dob.value, links, answers }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'That did not send. Try again.');
        state.mine.push(d);
        box.innerHTML = `<div class="card jb-panel">
          <h3 style="margin:0 0 6px">Sent. Thank you.</h3>
          <p>We read every application. You'll hear back either way, in your Tree Host inbox and by email. We're a
            small team, so give it a little while.</p>
          ${cvBoxHtml(d)}
          <div class="ja-row"><a class="btn-ghost btn-sm" href="/jobs">See the other roles</a></div>
        </div>`;
        bindCv();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        btn.disabled = false;
      }
    });
  }

  /**
   * The CV, offered once the application is in rather than inside the form. A file picker that has
   * to survive a failed submit is how people lose the answers they spent twenty minutes writing,
   * and the answers are the part we actually read.
   */
  function cvBoxHtml(a) {
    if (a.status === 'accepted' || a.status === 'declined') return '';
    return `<div class="ja-sub" data-cvbox>
      ${a.cv
        ? `<b>CV attached:</b> ${esc(a.cv.name)} <span class="form-hint" style="display:inline">(${Math.max(1, Math.round(a.cv.size / 1024))} KB)</span>
           <div class="ja-row"><button class="btn-ghost btn-sm" data-cvdel="${esc(a.id)}">Remove</button>
           <label class="btn-ghost btn-sm ja-file">Replace<input type="file" accept="application/pdf,.pdf" data-cv="${esc(a.id)}" hidden></label></div>`
        : `<b>Add your CV</b> <span class="form-hint" style="display:inline">optional</span>
           <div class="form-hint" style="margin-top:4px">A PDF, under 5 MB. If your CV is a Word document, export it as a PDF first.</div>
           <div class="ja-row"><label class="btn-cta btn-sm ja-file">Choose a PDF<input type="file" accept="application/pdf,.pdf" data-cv="${esc(a.id)}" hidden></label></div>`}
      <div class="form-hint" data-cvnote style="margin-top:6px"></div>
    </div>`;
  }

  function bindCv() {
    $$('[data-cv]').forEach((input) => input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const note = input.closest('[data-cvbox]').querySelector('[data-cvnote]');
      note.textContent = 'Uploading…';
      try {
        const r = await fetch(`/api/jobs/${encodeURIComponent(input.dataset.cv)}/cv?name=${encodeURIComponent(file.name)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file,
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'That did not upload.');
        const a = state.mine.find((x) => x.id === input.dataset.cv);
        if (a) a.cv = d;
        redraw();
      } catch (err) {
        note.textContent = err.message;
      }
    }));
    $$('[data-cvdel]').forEach((b) => b.addEventListener('click', async () => {
      await fetch(`/api/jobs/${encodeURIComponent(b.dataset.cvdel)}/cv`, { method: 'DELETE' }).catch(() => {});
      const a = state.mine.find((x) => x.id === b.dataset.cvdel);
      if (a) a.cv = null;
      redraw();
    }));
  }

  const redraw = () => (JOB_ID ? drawJob() : drawList());

  Promise.all([
    // `all` so a job that has closed still has a page: somebody has its link, and "that job isn't
    // here" is a worse answer than "this one is closed".
    fetch(JOB_ID ? '/api/jobs?all=1' : '/api/jobs').then((r) => r.json()).catch(() => ({ openings: [] })),
    fetch('/api/auth/me').then((r) => r.json()).catch(() => ({})),
  ]).then(async ([j, me]) => {
    state.openings = j.openings || [];
    state.me = me && me.user ? me.user : null;
    if (state.me) {
      const mine = await fetch('/api/jobs/mine').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (mine) {
        state.mine = mine.applications || [];
        state.account = mine.account || null;
      }
    }
    redraw();
  });
})();
