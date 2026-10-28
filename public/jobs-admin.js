'use strict';
// Staff Console → Jobs: reading applications to work at Tree Host (src/jobs.js).
//
// The list deliberately carries no date of birth, no email and no answers. Those arrive only when
// someone opens one application, and opening it is written to the audit log. Triaging a pile of
// applications should not mean reading forty people's dates of birth.

const JOB_STATUS = {
  new: ['New', 'green'],
  reading: ['Being read', 'blue'],
  interview: ['Call booked', 'yellow'],
  accepted: ['Accepted', 'green'],
  declined: ['Declined', ''],
};
const jobWhen = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** A <input type="datetime-local"> wants local time with no zone, not an ISO string. */
const localInput = (ms) => {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

async function consoleJobs(body, sub) {
  const state = { status: 'open', job: '' };

  const draw = async () => {
    const q = new URLSearchParams({ status: state.status, ...(state.job ? { job: state.job } : {}) });
    const d = await api('GET', `/api/admin/jobs?${q}`);
    const s = d.stats;
    body.innerHTML = `
      <div class="stat-row">
        <div class="stat"><div class="stat-num">${s.new}</div><div class="stat-label">Waiting to be read</div></div>
        <div class="stat"><div class="stat-num">${s.reading}</div><div class="stat-label">Being read</div></div>
        <div class="stat"><div class="stat-num">${s.interview}</div><div class="stat-label">Calls booked</div></div>
        <div class="stat"><div class="stat-num">${s.accepted}</div><div class="stat-label">Accepted</div></div>
        <div class="stat"><div class="stat-num">${s.declined}</div><div class="stat-label">Declined</div></div>
      </div>
      <div class="card">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          ${[['open', 'Open'], ['new', 'New'], ['interview', 'Call booked'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['all', 'Everything']]
            .map(([k, l]) => `<button class="chip ${state.status === k ? 'on' : ''}" data-st="${k}">${l}</button>`).join('')}
          <span style="flex:1"></span>
          <select id="jb-job" style="width:auto">
            <option value="">Every role</option>
            ${d.openings.map((j) => `<option value="${esc(j.id)}" ${state.job === j.id ? 'selected' : ''}>${esc(j.title)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="card stack">
        <div class="row" style="justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
          <h3 style="margin:0">The jobs on the page</h3>
          <button class="btn sm primary" id="jb-new">${ic('plus')} Add a job</button>
        </div>
        <table class="small"><thead><tr><th>Job</th><th>Role given</th><th>Places</th><th>On the page</th><th></th></tr></thead><tbody>${
          d.openings.map((o) => `<tr>
            <td><b>${esc(o.title)}</b><div class="muted">${esc(o.id)}</div></td>
            <td>${esc(o.role)}</td>
            <td>${o.spots === null
              ? '<span class="muted">until removed</span>'
              : `${o.filled} of ${o.spots}${o.left <= 0 ? ' <span class="badge">filled</span>' : ''}`}</td>
            <td>${o.open ? '<span class="badge green">Open</span>' : `<span class="badge">${o.closed ? 'Closed' : 'Filled'}</span>`}</td>
            <td class="actions-cell"><button class="btn sm" data-edit="${esc(o.id)}">Edit</button>
              <button class="btn sm danger" data-rm="${esc(o.id)}">Remove</button></td>
          </tr>`).join('')}</tbody></table>
        <p class="hint" style="margin:0">A job with a number of places closes itself when they are filled. One with no
          number stays on the page until you close or remove it. Removing a job keeps the applications people already sent.</p>
      </div>
      <div class="card" id="jb-list">${
        d.applications.length
          ? `<table><thead><tr><th>Applicant</th><th>Role</th><th>Sent</th><th>Sent us</th><th>Status</th><th></th></tr></thead><tbody>${
            d.applications.map((a) => `<tr>
              <td><b>${esc(a.username)}</b></td>
              <td class="small">${esc(a.jobTitle)}</td>
              <td class="small">${when(a.at)}</td>
              <td class="small">${[a.cv ? 'CV' : '', a.links ? `${a.links} link${a.links === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || '<span class="muted">nothing</span>'}</td>
              <td><span class="badge ${(JOB_STATUS[a.status] || ['', ''])[1]}">${esc((JOB_STATUS[a.status] || [a.status])[0])}</span>${
                a.interviewAt ? `<div class="small muted">${esc(jobWhen(a.interviewAt))}</div>` : ''}${
                a.decidedBy ? `<div class="small muted">by ${esc(a.decidedBy)}</div>` : ''}</td>
              <td class="actions-cell"><button class="btn sm" data-open="${esc(a.id)}">Read</button></td>
            </tr>`).join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">Nothing here.</p>'
      }</div>
      <p class="hint" style="margin:10px 0 0">Opening an application shows its date of birth, email and Discord name, and
        is written to the Audit log. The list above deliberately shows none of that.</p>`;

    $$('[data-st]', body).forEach((b) => b.addEventListener('click', () => { state.status = b.dataset.st; draw(); }));
    $('#jb-job', body).addEventListener('change', (e) => { state.job = e.target.value; draw(); });
    $$('[data-open]', body).forEach((b) => b.addEventListener('click', () => openApplication(b.dataset.open, draw)));
    $('#jb-new', body).addEventListener('click', () => editOpening(null, d.roles, draw));
    $$('[data-edit]', body).forEach((b) => b.addEventListener('click', () => editOpening(d.openings.find((o) => o.id === b.dataset.edit), d.roles, draw)));
    $$('[data-rm]', body).forEach((b) => b.addEventListener('click', async () => {
      const o = d.openings.find((x) => x.id === b.dataset.rm);
      if (!confirm(`Take "${o.title}" off the jobs page? Applications people already sent are kept.`)) return;
      try {
        const r = await api('DELETE', `/api/admin/jobs/openings/${encodeURIComponent(o.id)}`);
        toast(`Removed. ${r.applications} application${r.applications === 1 ? '' : 's'} kept.`);
        draw();
      } catch (err) { toast(err.message, 'error'); }
    }));
  };

  await draw();
  if (sub) openApplication(sub, draw);
}

/**
 * Adding or changing a job on the public page.
 *
 * The questions are the part that matters: a job with a generic "tell us about yourself" box gets
 * generic answers, and then nobody can tell the applicants apart. Each one has a minimum length
 * because that is what stops a one-line application arriving at all.
 */
function editOpening(o, roles, redraw) {
  const isNew = !o;
  const q = (o && o.questions.length ? o.questions : [{ id: 'why', label: '', hint: '', min: 100 }]);
  const row = (x, i) => `<div class="card stack" style="padding:10px 12px;gap:6px" data-qrow>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <label class="field" style="width:130px;margin:0">Short id<input name="qid" maxlength="30" value="${esc(x.id || '')}" placeholder="why"></label>
      <label class="field" style="flex:1;min-width:200px;margin:0">The question<input name="qlabel" maxlength="300" value="${esc(x.label || '')}" placeholder="Why do you want this job?"></label>
      <label class="field" style="width:110px;margin:0">Min length<input name="qmin" type="number" min="0" max="1000" value="${x.min || 0}"></label>
    </div>
    <label class="field" style="margin:0">Hint under the box <span class="muted small" style="font-weight:400">optional</span>
      <input name="qhint" maxlength="300" value="${esc(x.hint || '')}" placeholder="What we are actually looking for."></label>
    <div><button type="button" class="btn sm danger" data-qdel>Remove this question</button></div>
  </div>`;

  const { root, close } = openModal(`
    <h2>${ic('inbox')} ${isNew ? 'Add a job' : esc(o.title)}</h2>
    <form id="jo-form" class="stack">
      <div class="row" style="gap:10px;flex-wrap:wrap">
        <label class="field" style="flex:1;min-width:200px">Title<input name="title" maxlength="60" required value="${esc(o ? o.title : '')}" placeholder="Video editor"></label>
        <label class="field" style="width:170px">Short id<input name="id" maxlength="40" required value="${esc(o ? o.id : '')}" ${isNew ? '' : 'readonly'} placeholder="video-editor"></label>
      </div>
      <label class="field">What the job is<textarea name="blurb" rows="2" maxlength="400" required placeholder="One or two sentences. Plain words.">${esc(o ? o.blurb : '')}</textarea></label>
      <label class="field">What it takes <span class="muted small" style="font-weight:400">optional</span>
        <textarea name="stack" rows="2" maxlength="400" placeholder="Tools, knowledge, the thing this job actually turns on.">${esc(o ? o.stack : '')}</textarea></label>
      <label class="field">What they would be given <span class="muted small" style="font-weight:400">optional, but say it</span>
        <textarea name="access" rows="2" maxlength="400" placeholder="Which parts of Tree Host this job can see. Be specific about what it CANNOT see.">${esc(o ? o.access : '')}</textarea></label>
      <div class="row" style="gap:10px;flex-wrap:wrap">
        <label class="field" style="width:200px">Role if accepted
          <select name="role">${(roles || []).map((r) => `<option value="${esc(r.id)}" ${o && o.role === r.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
        <label class="field" style="width:120px">Minimum age<input name="minAge" type="number" min="13" max="99" value="${o ? o.minAge : 18}"></label>
        <label class="field" style="width:150px">Places
          <input name="spots" type="number" min="1" max="99" value="${o && o.spots !== null ? o.spots : ''}" placeholder="any number"></label>
      </div>
      <p class="hint" style="margin:-6px 0 0">Leave <b>Places</b> empty to keep the job on the page until you remove it.
        Put a number in and it closes itself once that many people have been accepted.</p>
      <div class="row" style="gap:14px;flex-wrap:wrap">
        <label class="check"><input type="checkbox" name="trial" ${o && o.trial ? 'checked' : ''}> Starts on a trial period</label>
        <label class="check"><input type="checkbox" name="closed" ${o && o.closed ? 'checked' : ''}> Closed (hidden from the page)</label>
      </div>

      <h3 style="margin:8px 0 0;font-size:16px">Questions</h3>
      <p class="hint" style="margin:0">Ask things only someone who wants <i>this</i> job can answer well.</p>
      <div class="stack" id="jo-qs">${q.map(row).join('')}</div>
      <div><button type="button" class="btn sm" id="jo-addq">${ic('plus')} Add a question</button></div>

      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn primary" id="jo-save">${isNew ? 'Add it to the page' : 'Save'}</button>
      </div>
    </form>`);

  const qs = $('#jo-qs', root);
  const bindDel = () => $$('[data-qdel]', qs).forEach((b) => b.addEventListener('click', () => {
    if ($$('[data-qrow]', qs).length <= 1) return toast('A job needs at least one question.', 'error');
    b.closest('[data-qrow]').remove();
  }));
  bindDel();
  $('#jo-addq', root).addEventListener('click', () => {
    qs.insertAdjacentHTML('beforeend', row({ id: '', label: '', hint: '', min: 100 }));
    bindDel();
  });

  $('#jo-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const questions = $$('[data-qrow]', qs).map((r, i) => ({
      id: r.querySelector('[name=qid]').value.trim() || `q${i + 1}`,
      label: r.querySelector('[name=qlabel]').value.trim(),
      hint: r.querySelector('[name=qhint]').value.trim(),
      min: Number(r.querySelector('[name=qmin]').value) || 0,
    })).filter((x) => x.label);
    const btn = $('#jo-save', root);
    btn.disabled = true;
    try {
      await api('PUT', `/api/admin/jobs/openings/${encodeURIComponent(f.id.value.trim())}`, {
        title: f.title.value, blurb: f.blurb.value, stack: f.stack.value, access: f.access.value,
        role: f.role.value, minAge: Number(f.minAge.value), trial: f.trial.checked, closed: f.closed.checked,
        spots: f.spots.value === '' ? null : Number(f.spots.value),
        questions,
      });
      toast(isNew ? 'Added to the jobs page.' : 'Saved.');
      close();
      redraw();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

async function openApplication(id, redraw) {
  const a = await api('GET', `/api/admin/jobs/${encodeURIComponent(id)}`).catch((e) => (toast(e.message, 'error'), null));
  if (!a) return;
  const decided = a.status === 'accepted' || a.status === 'declined';
  const { root, close } = openModal(`
    <h2>${ic('inbox')} ${esc(a.username)} — ${esc(a.jobTitle)}</h2>
    <div class="card stack">
      <h3 style="margin:0">Who they are</h3>
      <table>
        <tr><td class="muted">Tree Host account</td><td>${hasPerm('users.view')
          ? `<a href="#people/${encodeURIComponent(a.userId)}">${esc(a.username)}</a>` : `<b>${esc(a.username)}</b>`}</td></tr>
        <tr><td class="muted">Discord</td><td><b>${esc(a.discord)}</b></td></tr>
        <tr><td class="muted">Minecraft</td><td>${esc(a.mcName)}</td></tr>
        <tr><td class="muted">Email</td><td><a href="mailto:${esc(a.email)}">${esc(a.email)}</a></td></tr>
        <tr><td class="muted">Age</td><td>${a.age}${a.job ? ` <span class="small muted">(this job needs ${a.job.minAge}+)</span>` : ''}</td></tr>
        <tr><td class="muted">Sent</td><td>${when(a.at)}</td></tr>
      </table>
    </div>
    <div class="card stack">
      <h3 style="margin:0">Their CV</h3>
      ${a.cv
        ? `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
            <span>${esc(a.cv.name)} <span class="muted small">(${Math.max(1, Math.round(a.cv.size / 1024))} KB, added ${when(a.cv.at)})</span></span>
            <a class="btn sm" href="/api/admin/jobs/${encodeURIComponent(a.id)}/cv" download>${ic('download')} Download</a>
          </div>
          <p class="hint" style="margin:0">It downloads rather than opening here: a PDF from someone you have never met is a file from a stranger. Open it somewhere you are happy to.</p>`
        : '<p class="muted small" style="margin:0">They did not attach one. Not every job needs one.</p>'}
    </div>
    ${a.links.length ? `<div class="card stack">
      <h3 style="margin:0">Links</h3>
      <div class="stack" style="gap:6px">${a.links.map((l) => `<div><span class="badge">${esc(l.label)}</span>
        <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.url)}</a></div>`).join('')}</div>
      <p class="hint" style="margin:0">Opens in a new tab with no referrer. Treat anything you download from one of these the way you would any file from a stranger.</p>
    </div>` : ''}
    <div class="card stack">
      <h3 style="margin:0">Their answers</h3>
      ${(a.job ? a.job.questions : []).map((q) => `<div>
        <b class="small">${esc(q.label)}</b>
        <div class="pre small" style="margin-top:4px">${esc(a.answers[q.id] || '')}</div>
      </div>`).join('')}
    </div>
    <div class="card stack">
      <h3 style="margin:0">Notes <span class="small muted" style="font-weight:400">only staff see these</span></h3>
      <div class="stack" style="gap:6px">${(a.notes || []).length
        ? a.notes.map((n) => `<div class="small"><b>${esc(n.by)}</b> <span class="muted">${when(n.at)}</span><div>${esc(n.text)}</div></div>`).join('')
        : '<span class="muted small">None yet.</span>'}</div>
      <form id="jb-note" class="row" style="gap:8px"><input name="text" maxlength="1000" placeholder="What you thought" style="flex:1">
        <button class="btn sm">Add</button></form>
    </div>
    ${decided ? '' : `<div class="card stack">
      <h3 style="margin:0">The call</h3>
      ${a.interview
        ? `<div><b>${esc(a.interview.provider)}, ${esc(jobWhen(a.interview.at))}</b>
            <div class="small muted">Booked by ${esc(a.interview.by || 'someone')}. They have the link in their inbox and by email.</div>
            ${a.interview.note ? `<div class="small" style="margin-top:4px">${esc(a.interview.note)}</div>` : ''}
            <div style="margin-top:8px"><a class="btn sm" href="${esc(a.interview.url)}" target="_blank" rel="noopener">Open the call</a>
              <button class="btn sm" id="jb-remeet">Move it</button>
              <button class="btn sm danger" id="jb-nomeet">Cancel</button></div></div>`
        : `<p class="hint" style="margin:0">Got through the first part? Book a call. They are sent the time and the link
            straight away, in their Tree Host inbox and by email.</p>
           <button class="btn primary" id="jb-meet">${ic('video')} Book a call</button>`}
    </div>`}
    ${decided
      ? `<div class="card"><b>${esc((JOB_STATUS[a.status] || [a.status])[0])}</b> by ${esc(a.decidedBy || 'someone')} ${when(a.decidedAt)}.</div>`
      : `<div class="card stack">
          <h3 style="margin:0">Decide</h3>
          <p class="hint" style="margin:0">They are told either way, in their Tree Host inbox and by email. Accepting gives
            their account the <b>${esc(a.role)}</b> role straight away.</p>
          <label class="field">A line to send them <span class="muted small" style="font-weight:400">optional</span>
            <textarea id="jb-msg" rows="2" maxlength="1000" placeholder="Anything you want to say."></textarea></label>
          <div class="row" style="gap:8px">
            <button class="btn primary" id="jb-accept">${ic('check')} Accept and give the role</button>
            <button class="btn" id="jb-decline">Decline</button>
          </div>
        </div>`}
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);

  $('#jb-note', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', `/api/admin/jobs/${encodeURIComponent(a.id)}/note`, { text: e.target.text.value });
      close();
      openApplication(a.id, redraw);
    } catch (err) { toast(err.message, 'error'); }
  });

  const decide = async (accept) => {
    const what = accept ? `Accept ${a.username} and make them ${a.role}?` : `Decline ${a.username}?`;
    if (!confirm(`${what} They are told either way.`)) return;
    try {
      await api('POST', `/api/admin/jobs/${encodeURIComponent(a.id)}/decide`, { accept, message: ($('#jb-msg', root) || {}).value || '' });
      toast(accept ? `${a.username} is now ${a.role}.` : 'Declined, and they have been told.');
      close();
      redraw();
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#jb-accept', root)?.addEventListener('click', () => decide(true));
  $('#jb-decline', root)?.addEventListener('click', () => decide(false));

  const book = () => {
    const iv = a.interview;
    const { root: r2, close: close2 } = openModal(`
      <h2>${ic('video')} ${iv ? 'Move the call' : 'Book a call'} with ${esc(a.username)}</h2>
      <form id="jm-form" class="stack">
        <label class="field">Meeting link
          <input name="url" maxlength="400" required value="${esc(iv ? iv.url : '')}" placeholder="https://meet.google.com/abc-defg-hij" autocomplete="off" spellcheck="false">
          <span class="muted small">Google Meet, Zoom, Teams, Discord or Whereby. Make the meeting first, then paste its link.</span></label>
        <label class="field" style="max-width:260px">When
          <input name="at" type="datetime-local" required value="${iv ? localInput(iv.at) : ''}">
          <span class="muted small">Your time. They are told the time in UTC as well, so there is no confusion.</span></label>
        <label class="field">Anything to tell them <span class="muted small" style="font-weight:400">optional</span>
          <textarea name="note" rows="2" maxlength="500" placeholder="How long it will take, who will be on it, anything to bring.">${esc(iv ? iv.note : '')}</textarea></label>
        <div class="modal-actions">
          <button type="button" class="btn" data-close>Cancel</button>
          <button class="btn primary" id="jm-save">${iv ? 'Move it and tell them' : 'Book it and tell them'}</button>
        </div>
      </form>`);
    $('#jm-form', r2).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = $('#jm-save', r2);
      btn.disabled = true;
      try {
        await api('POST', `/api/admin/jobs/${encodeURIComponent(a.id)}/interview`, {
          url: f.url.value, at: new Date(f.at.value).getTime(), note: f.note.value,
        });
        toast(`${a.username} has been sent the time and the link.`);
        close2();
        close();
        openApplication(a.id, redraw);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });
  };
  $('#jb-meet', root)?.addEventListener('click', book);
  $('#jb-remeet', root)?.addEventListener('click', book);
  $('#jb-nomeet', root)?.addEventListener('click', async () => {
    if (!confirm('Cancel the call? They are not told automatically - tell them yourself.')) return;
    try {
      await api('DELETE', `/api/admin/jobs/${encodeURIComponent(a.id)}/interview`);
      close();
      openApplication(a.id, redraw);
    } catch (err) { toast(err.message, 'error'); }
  });
}
