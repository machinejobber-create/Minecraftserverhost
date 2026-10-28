(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (n) => '$' + (Number(n || 0) / 100).toFixed(2);
  async function api(method,url,body) {
    const response=await fetch(url,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||'Request failed.');
    return data;
  }
  function card(ad) {
    const active=ad.status==='active';
    const actions=active
      ? '<button data-action="remove" data-id="'+esc(ad.id)+'">Remove ad</button>'
      : ['pending_review','approved_unpaid'].includes(ad.status)
        ? (ad.status === 'pending_review' ? '<button class="approve" data-action="approve" data-id="'+esc(ad.id)+'">Approve</button>' : '') + '<button data-action="reject" data-id="'+esc(ad.id)+'">'+(ad.status === 'approved_unpaid' ? 'Revoke approval' : 'Reject')+'</button>'
        : '';
    return '<article class="review-item"><img src="'+esc(ad.imageUrl)+'" alt="Submitted ad creative"><div><h2>'+esc(ad.advertiserProfile?.businessName||ad.username||'Advertiser')+' · '+esc(ad.days)+' days · '+money(ad.totalCents)+'</h2><p>Account: '+esc(ad.username||'')+' · '+esc(ad.email||'No email')+'</p><p>Website: '+esc(ad.advertiserProfile?.website||'Not provided')+' · Contact: '+esc(ad.advertiserProfile?.contactEmail||ad.email||'Not provided')+'</p><p>Destination: <a href="'+esc(ad.destinationUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(ad.destinationUrl)+'</a></p><p>Status: '+esc(String(ad.status||'').replaceAll('_',' '))+' · Credit applied: '+money(ad.creditAppliedCents)+'</p>'+(ad.statusReason?'<p>Reason: '+esc(ad.statusReason)+'</p>':'')+'</div><div class="review-actions">'+actions+'</div></article>';
  }
  // Live review alerts arrive over the same authenticated event stream as Staff Console notices.
  let lastNoticeId = '';
  function setupLiveReviewAlerts() {
    const alert = $('#review-alert');
    if (!alert) return;
    const banner = document.createElement('div');
    banner.id = 'review-live-notice';
    banner.hidden = true;
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.style.cssText = 'display:none;margin:12px 0;padding:13px 16px;border:1px solid rgba(70,195,123,.4);border-radius:12px;background:rgba(70,195,123,.1);color:var(--text,#f4f7f5);font-weight:650;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap';
    alert.insertAdjacentElement('afterend', banner);

    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0';
    const desktop = document.createElement('button');
    desktop.type = 'button';
    desktop.className = 'btn sm';
    desktop.textContent = 'Enable desktop alerts';
    desktop.hidden = !('Notification' in window) || Notification.permission === 'granted' || Notification.permission === 'denied';
    desktop.addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      await Notification.requestPermission();
      desktop.hidden = Notification.permission !== 'default';
      desktop.textContent = Notification.permission === 'granted' ? 'Desktop alerts enabled' : 'Desktop alerts unavailable';
      desktop.disabled = true;
    });
    controls.appendChild(desktop);
    alert.insertAdjacentElement('afterend', controls);

    function announce(data) {
      if (!data || data.title !== 'New ad request' || !data.id || data.id === lastNoticeId) return;
      lastNoticeId = data.id;
      banner.hidden = false;
      banner.style.display = 'flex';
      banner.innerHTML = '<span>New advertiser request from <strong>' + esc(data.who || 'an advertiser') + '</strong>. The review queue has been refreshed.</span><button type="button" class="btn sm primary" id="review-live-view">View request</button>';
      $('#review-live-view').addEventListener('click', () => {
        const first = $('#review-list .review-item');
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        banner.hidden = true;
        banner.style.display = 'none';
      });
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        const notification = new Notification('New Tree Host ad request', {
          body: (data.who || 'An advertiser') + ' submitted an image ad for review.',
          tag: 'treehost-ad-review-' + data.id,
          icon: '/brand/tree-host-logo-512.png',
        });
        notification.onclick = () => { window.focus(); const first = $('#review-list .review-item'); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' }); notification.close(); };
      }
      load();
    }

    try {
      const events = new EventSource('/api/events');
      events.addEventListener('staffnote', (event) => {
        try { announce(JSON.parse(event.data)); } catch {}
      });
    } catch (error) {
      console.warn('Live ad review notifications could not start.', error);
    }
    // Keep the queue current if a browser or proxy drops the live connection.
    window.setInterval(() => { if (!document.hidden) load(); }, 45000);
  }

  async function load() {
    const list=$('#review-list');
    try {
      const data=await api('GET','/api/admin/ads/queue');
      list.innerHTML=data.ads.length?data.ads.map(card).join(''):'<div class="review-state">No image ads have been submitted yet.</div>';
      $('#review-alert').textContent='Staff review access is active. Approving an ad lets its owner pay; it does not publish until payment is confirmed.';
    } catch(error) {
      list.innerHTML='<div class="review-state">'+esc(error.message)+'</div>';
      $('#review-alert').textContent='You need the billing management permission to review advertisements.';
    }
  }
  $('#credit-grant-form').addEventListener('submit',async(event)=>{
    event.preventDefault();
    const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
    const values=Object.fromEntries(new FormData(form).entries());
    values.amountDollars=Number(values.amountDollars);
    button.disabled=true;$('#credit-grant-result').textContent='Granting credit…';
    try{
      const result=await api('POST','/api/admin/ads/credits',values);
      $('#credit-grant-result').textContent='$'+values.amountDollars.toFixed(2)+' credit granted to '+result.username+'. New available balance: '+money(result.credit.balanceCents)+'.';
      form.reset();form.elements.amountDollars.value='10';
    }catch(error){$('#credit-grant-result').textContent=error.message;}
    finally{button.disabled=false;}
  });
  $('#review-list').addEventListener('click',async(event)=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action;
    const reason=action==='approve'?'':(prompt(action==='remove'?'Reason for removing this ad:':'Reason for rejecting this ad:')||'');
    if(action!=='approve'&&!reason)return;
    button.disabled=true;
    try{await api('PATCH','/api/admin/ads/'+encodeURIComponent(button.dataset.id),{action,reason});await load();}
    catch(error){alert(error.message);button.disabled=false;}
  });
  (async()=>{
    const auth=await fetch('/api/auth/me',{credentials:'same-origin'}).then(r=>r.json()).catch(()=>({}));
    if(!auth.user){$('#review-alert').textContent='Sign in with a Tree Host staff account to review ads.';$('#review-list').innerHTML='<div class="review-state">Sign in required.</div>';return;}
    if(!(auth.user.permissions||[]).includes('billing.manage')){$('#review-alert').textContent='Your account does not have billing management permission.';$('#review-list').innerHTML='<div class="review-state">Staff access required.</div>';return;}
    await load();
    setupLiveReviewAlerts();
  })();
})();