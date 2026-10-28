'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date = (v) => v ? new Date(v).toLocaleString() : '—';
  const request = async (url, options={}) => {
    const r = await fetch(url, { credentials:'same-origin', headers:{'Content-Type':'application/json',...(options.headers||{})}, ...options });
    const data = await r.json().catch(()=>({}));
    if (!r.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  };
  async function report() {
    const el=$('#cp-report'), note=$('#cp-report-note');
    try {
      const d=await request('/api/protection/public-report');
      const cards=[
        ['Requests received',d.requestsReceived],
        ['Rejected or challenged',d.requestsRejectedOrChallenged],
        ['Required action',d.requestsRequiringAction],
        ['Resolved',d.requestsResolved],
        ['Customer appeals',d.customerAppeals],
        ['Appeals changed',d.appealsChanged],
        ['Appeals upheld',d.appealsUpheld],
        ['Recorded disclosures',d.disclosuresRecorded],
      ];
      el.innerHTML=cards.map(([label,value])=>'<article class="cp-card"><div class="cp-stat">'+Number(value||0)+'</div><p>'+esc(label)+'</p></article>').join('');
      note.textContent=d.note+' Generated '+date(d.generatedAt)+'.';
    } catch(e) { el.innerHTML='<div class="cp-notice">'+esc(e.message)+'</div>'; }
  }
  function caseHtml(c) {
    const appeals=(c.appeals||[]).map(a=>'<div class="cp-case"><span class="cp-status">'+esc(a.status)+'</span><p><b>Your appeal:</b> '+esc(a.message)+'</p>'+(a.response?'<p><b>Tree Host response:</b> '+esc(a.response)+'</p>':'')+'<p class="small">Updated '+date(a.updatedAt)+'</p></div>').join('');
    const hasAppeal=(c.appeals||[]).length>0;
    const appealForm=hasAppeal?'<p class="cp-notice">An appeal has already been submitted for this request. Contact support if you need to add information.</p>':'<form class="cp-appeal cp-form" data-case="'+esc(c.id)+'"><label class="form-field">Tell us why you believe this request or action should be reconsidered<textarea name="message" required minlength="20" maxlength="4000"></textarea></label><button class="btn-cta" type="submit">Submit appeal for human review</button></form>';
    return '<article class="cp-case"><div class="row" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>'+esc(c.organization||'External request')+'</b><span class="cp-status">'+esc(c.status)+'</span></div><p>'+esc(c.customerSummary||'Tree Host is reviewing a request that may affect your service. Contact support if you need more information.')+'</p><p class="small">Received '+date(c.createdAt)+(c.deadline?' · Response date '+esc(c.deadline):'')+'</p>'+appeals+appealForm+'</article>';
  }
  async function customerCases() {
    const status=$('#cp-account'), list=$('#cp-cases');
    try {
      const d=await request('/api/protection/cases');
      status.textContent='Signed in. External request records linked to your account appear below.';
      list.innerHTML=d.cases.length?d.cases.map(caseHtml).join(''):'<div class="cp-notice">There are no external enforcement cases linked to your account.</div>';
      list.querySelectorAll('.cp-appeal').forEach(form=>form.addEventListener('submit',async e=>{
        e.preventDefault(); const btn=form.querySelector('button'); btn.disabled=true;
        try { await request('/api/protection/appeals',{method:'POST',body:JSON.stringify({caseId:form.dataset.case,message:form.message.value})}); form.innerHTML='<p class="cp-notice">Your appeal was submitted for human review. We will update your Tree Host notifications when it is reviewed.</p>'; }
        catch(err) { alert(err.message); btn.disabled=false; }
      }));
    } catch(e) {
      status.innerHTML=esc(e.message)+' <a href="/dashboard?signup">Sign in or create an account</a> to view your cases and submit an appeal.';
      list.innerHTML='';
    }
  }

  report(); customerCases();
})();
