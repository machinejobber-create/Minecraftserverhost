  (() => {
    const $ = (s) => document.querySelector(s);
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const money = (n) => '$' + (Number(n || 0) / 100).toFixed(2);
    // Campaign creative errors are handled here instead of inline onerror attributes (blocked by CSP).
    document.addEventListener('error', (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.closest('.ads-image-frame')) return;
      image.hidden = true;
      const fallback = image.nextElementSibling;
      if (fallback) fallback.hidden = false;
    }, true);
    const days = $('#ad-days');
    const total = () => { if (days) $('#ad-total').textContent = money(Math.max(1, Math.min(90, Number(days.value) || 1)) * 1000); };
    if (days) { days.addEventListener('input', total); total(); }
    async function api(method, url, body) {
      const response = await fetch(url, { method, credentials:'same-origin', headers:body ? {'Content-Type':'application/json'} : {}, body:body ? JSON.stringify(body) : undefined });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      return data;
    }
    let campaignCache = [];
    function imageThumb(url, alt, extraClass = '') {
      return '<span class="ads-image-frame ' + extraClass + '"><img src="' + esc(url) + '" alt="' + esc(alt || '') + '" loading="lazy"><span class="ads-image-fallback" hidden>Image unavailable</span></span>';
    }
    function campaignCard(ad) {
      const status = String(ad.status || 'unknown').replaceAll('_',' ');
      const details = [ad.days + ' days', ad.staffFree ? 'Tree Host staff · $0 due' : money(ad.totalCents), ad.creditAppliedCents ? money(ad.creditAppliedCents) + ' credit applied' : '', ad.endsAt ? 'Ends ' + new Date(ad.endsAt).toLocaleDateString() : ''];
      const editable = ['pending_review','rejected','approved_unpaid','active'].includes(ad.status) && !ad.archived;
      const edit = editable ? '<button data-edit="' + esc(ad.id) + '">Edit ad</button>' : '';
      const pay = ad.status === 'approved_unpaid' && !ad.archived ? '<button data-pay="' + esc(ad.id) + '">' + (ad.staffFree ? 'Run free ad' : 'Continue · use credit') + '</button>' : '';
      const impressions=Number(ad.impressions||0),clicks=Number(ad.clicks||0),ctr=impressions?(clicks/impressions*100).toFixed(1)+'%':'—';
      const canHide = !ad.archived && !['active','payment_pending'].includes(ad.status);
      const archive = ad.archived ? '<button data-restore="' + esc(ad.id) + '">Restore</button>' : canHide ? '<button data-archive="' + esc(ad.id) + '">Hide campaign</button>' : '';
      const hasPaymentHistory = !!(ad.paidAt || ad.hasPaymentHistory);
      const hasCheckout = !!ad.hasCheckoutSession;
      const canDelete = ['removed','rejected','completed'].includes(ad.status) && !hasPaymentHistory && !hasCheckout;
      const remove = canDelete ? '<button data-delete="' + esc(ad.id) + '" class="ads-danger">Permanently delete</button>' : '';
      const forceStatuses = ['pending_review','approved_unpaid','payment_pending','active','removed','rejected','completed'];
      const canForceDelete = window.adCanForceDelete && !hasPaymentHistory && forceStatuses.includes(ad.status);
      const forceRemove = canForceDelete && !canDelete ? '<button data-force-delete="' + esc(ad.id) + '" class="ads-danger">Force delete · staff</button>' : '';
      return '<article class="ads-campaign"><button type="button" class="ads-campaign-open" data-edit="' + esc(ad.id) + '" aria-label="Edit campaign ' + esc(ad.tagline || 'Image ad') + '">' + imageThumb(ad.imageUrl, 'Campaign creative', 'ads-campaign-thumb') + '</button><div><button type="button" class="ads-campaign-title-button" data-edit="' + esc(ad.id) + '">' + esc(ad.tagline || 'Image ad') + '</button><p>' + details.filter(Boolean).map(esc).join(' · ') + '</p><div class="ads-campaign-metrics"><span><b>'+impressions.toLocaleString()+'</b> impressions</span><span><b>'+clicks.toLocaleString()+'</b> clicks</span><span><b>'+ctr+'</b> click rate</span></div><p><a href="' + esc(ad.destinationUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(ad.destinationUrl) + '</a></p><span class="ads-badge">' + esc(status) + '</span>' + (ad.statusReason ? '<p style="margin-top:7px">' + esc(ad.statusReason) + '</p>' : '') + '</div><div class="ads-campaign-actions">' + edit + pay + archive + remove + forceRemove + '</div></article>';
    }
    function renderCampaigns() {
      const filter = $('#ad-status-filter')?.value || 'all';
      const query = ($('#ad-campaign-search')?.value || '').trim().toLowerCase();
      const sort = $('#ad-campaign-sort')?.value || 'newest';
      let shown = campaignCache.filter(ad => (filter === 'archived' ? ad.archived : !ad.archived && (filter === 'all' || ad.status === filter)) && (!query || [ad.tagline,ad.destinationUrl,ad.status].some(value=>String(value||'').toLowerCase().includes(query))));
      shown = [...shown].sort((a,b)=>{
        if(sort==='impressions')return Number(b.impressions||0)-Number(a.impressions||0);
        if(sort==='clicks')return Number(b.clicks||0)-Number(a.clicks||0);
        if(sort==='spend')return Number(b.chargeCents||0)-Number(a.chargeCents||0);
        return new Date(b.createdAt||b.submittedAt||0)-new Date(a.createdAt||a.submittedAt||0);
      });
      $('#ad-campaigns').innerHTML = shown.length ? shown.map(campaignCard).join('') : '<div class="ads-empty">No campaigns match these filters. Try another search or create a campaign.</div>';
    }
    function renderPerformance() {
      const sorted = [...campaignCache].sort((a,b)=>Number(b.impressions||0)-Number(a.impressions||0));
      const top = sorted.slice(0,5);
      const max = Math.max(1,...top.map(ad=>Number(ad.impressions||0)));
      const bars = $('#ad-performance-bars');
      bars.innerHTML = top.length && max > 0 ? top.map(ad=>{
        const impressions=Number(ad.impressions||0), clicks=Number(ad.clicks||0);
        const pct=impressions ? (clicks/impressions*100) : 0;
        return '<div class="ads-performance-row"><strong title="'+esc(ad.tagline||'Image ad')+'">'+esc(ad.tagline||'Image ad')+'</strong><span>'+impressions.toLocaleString()+' impressions</span><div class="ads-performance-track"><i style="width:'+Math.max(2,impressions/max*100)+'%"></i></div><span>'+clicks.toLocaleString()+' clicks · '+pct.toFixed(1)+'% click rate</span></div>';
      }).join('') : '<p class="ads-muted">No campaign impressions yet. Once your ads start receiving traffic, their relative performance will show here.</p>';
      const rows=sorted.slice(0,8);
      $('#ad-overview-table').innerHTML=rows.length?'<table class="ads-report-table"><thead><tr><th>Campaign</th><th>Status</th><th>Impressions</th><th>Clicks</th><th>Click rate</th><th>Spend</th></tr></thead><tbody>'+rows.map(ad=>{
        const impressions=Number(ad.impressions||0),clicks=Number(ad.clicks||0),ctr=impressions?((clicks/impressions)*100).toFixed(1)+'%':'—';
        const spend=ad.paidAt?money(ad.chargeCents||ad.totalCents||0):'—';
        return '<tr><td><button type="button" class="ads-report-edit" data-edit="'+esc(ad.id)+'">'+imageThumb(ad.imageUrl, '', 'ads-report-thumb')+'<strong>'+esc(ad.tagline||'Image ad')+'</strong></button></td><td><span class="ads-status-pill">'+esc(String(ad.status||'unknown').replaceAll('_',' '))+'</span></td><td>'+impressions.toLocaleString()+'</td><td>'+clicks.toLocaleString()+'</td><td>'+ctr+'</td><td>'+spend+'</td></tr>';
      }).join('')+'</tbody></table>':'<p class="ads-muted" style="padding:16px">You have not submitted a campaign yet. Create your first campaign to start tracking results.</p>';
    }
    function renderLedger(ledger) {
      const list = $('#ad-credit-ledger');
      const titles={staff_grant:'Credit added by Tree Host staff',first_100_bonus:'First 100 advertiser bonus',campaign_applied:'Credit used for a campaign',checkout_restored:'Reserved credit restored'};
      list.innerHTML = ledger && ledger.length ? ledger.map(item => '<div class="ads-ledger-row"><div><b>' + esc(titles[item.type] || 'Credit adjustment') + '</b><br><span>' + esc(item.reason || '') + ' · ' + esc(new Date(item.at).toLocaleString()) + '</span></div><b>' + (item.amountCents<0?'-':'+') + money(Math.abs(item.amountCents)) + '</b></div>').join('') : '<div class="ads-empty">No credit activity yet.</div>';
    }
    function renderBilling(billing) {
      const status = $('#ad-billing-status');
      if (billing?.configured && billing.paymentMethod) {
        const pm = billing.paymentMethod;
        status.textContent = 'Saved payment method: ' + pm.brand + ' ending in ' + pm.last4 + (pm.expMonth ? ' · expires ' + String(pm.expMonth).padStart(2,'0') + '/' + pm.expYear : '');
        $('#ad-add-card').textContent = 'Update payment method';
        $('#ad-manage-billing').hidden = false;
      } else {
        status.textContent = 'No saved payment method yet. You can add one securely through Stripe. You can also pay at campaign checkout.';
        $('#ad-add-card').textContent = 'Add payment method';
        $('#ad-manage-billing').hidden = !billing?.canManage;
      }
    }
    async function loadCampaigns() {
      const list = $('#ad-campaigns');
      try {
        const data = await api('GET','/api/ads/mine');
        campaignCache = data.ads || [];
        window.adCanForceDelete = !!data.canForceDelete;
        renderCampaigns();
        renderPerformance();
        const credit = data.credit || {};
        $('#ads-credit-count').textContent = money(credit.balanceCents) + ' credit available · ' + credit.first100 + ' of 100 claimed' + (!credit.claimed && credit.remaining > 0 ? ' · $100 bonus available to claim' : '');
        const claimButton = $('#ad-claim-credit');
        claimButton.hidden = !!data.staffFree || !!credit.claimed || !(credit.remaining > 0);
        claimButton.disabled = !data.profile;
        if (!data.profile && !data.staffFree && !credit.claimed && credit.remaining > 0) claimButton.title = 'Create your advertiser profile first.';
        $('#ad-stat-credit').textContent = money(credit.balanceCents);
        $('#ad-stat-running').textContent = campaignCache.filter(ad => ad.status === 'active').length;
        $('#ad-stat-pending').textContent = campaignCache.filter(ad => ad.status === 'pending_review').length;
        $('#ad-stat-approved').textContent = campaignCache.filter(ad => ad.status === 'approved_unpaid').length;
        $('#ad-stat-rejected').textContent = campaignCache.filter(ad => ad.status === 'rejected').length;
        $('#ad-stat-spent').textContent = money(campaignCache.filter(ad => ad.paidAt).reduce((sum,ad)=>sum+(ad.chargeCents||0),0));
        $('#ad-stat-clicks').textContent = campaignCache.reduce((sum,ad)=>sum+Number(ad.clicks||0),0).toLocaleString();
        $('#ad-stat-impressions').textContent = campaignCache.reduce((sum,ad)=>sum+Number(ad.impressions||0),0).toLocaleString();
        renderLedger(credit.ledger || []);
        const profile = data.profile || {};
        const profileForm = $('#ad-profile-form');
        profileForm.elements.businessName.value = profile.businessName || '';
        profileForm.elements.website.value = profile.website || '';
        profileForm.elements.contactEmail.value = profile.contactEmail || profileForm.elements.contactEmail.value || '';
        const submit = $('#ad-form').querySelector('button[type="submit"]');
        submit.disabled = !data.profile;
        if (!data.profile) $('#ad-form-msg').textContent = 'Save your advertiser profile above before submitting your first campaign.';
        renderBilling(data.billing || {});
      } catch (error) { list.innerHTML = '<div class="ads-empty">' + esc(error.message) + '</div>'; }
    }
    async function init() {
      const auth = await fetch('/api/auth/me',{credentials:'same-origin'}).then(r=>r.json()).catch(()=>({}));
      if (!auth.user) { $('#ads-auth').style.display='block'; $('#ads-workspace').hidden=true; return; }
      if (auth.user.ageGroup !== 'adult') { $('#ads-age-gate').style.display='block'; $('#ads-workspace').hidden=true; return; }
      $('#ads-workspace').hidden=false;
      if (auth.user.email) $('#ad-profile-form').elements.contactEmail.value = auth.user.email;

      await loadCampaigns();
      const params = new URLSearchParams(location.search);
      const sessionId = params.get('session_id');
      if (sessionId && params.get('billing') === 'success') {
        try {
          await api('POST','/api/ads/billing/confirm',{sessionId});
          $('#ad-billing-status').textContent='Your payment method has been saved securely.';
          history.replaceState({},'',location.pathname);
          await loadCampaigns();
        } catch(error) { $('#ad-billing-status').textContent=error.message; }
      } else if (sessionId) {
        try {
          const result = await api('POST','/api/ads/confirm',{sessionId});
          history.replaceState({},'',location.pathname);
          $('#ad-form-msg').textContent = result.paid ? 'Payment received. Your campaign is now active.' : 'Payment is still processing. Your campaign will activate once Stripe confirms it.';
          await loadCampaigns();
        } catch(error) { $('#ad-form-msg').textContent=error.message; }
      }
      if (params.get('billing') === 'cancelled') {
        $('#ad-billing-status').textContent='Card setup was cancelled. No payment method was added.';
        history.replaceState({},'',location.pathname);
      }
      const payment = params.get('payment');
      if (payment === 'cancelled') {
        const adId = params.get('ad_id');
        if (adId) {
          try {
            const result = await api('POST','/api/ads/'+encodeURIComponent(adId)+'/cancel',{});
            $('#ad-form-msg').textContent = result.paid ? 'Payment completed before cancellation. Your ad is active.' : 'Checkout cancelled. Your reserved ad credit has been restored.';
            await loadCampaigns();
          } catch(error) { $('#ad-form-msg').textContent=error.message; }
        } else {
          $('#ad-form-msg').textContent='Checkout cancelled. Your ad remains approved.';
        }
        history.replaceState({},'',location.pathname);
      }
    }
    $('#ad-profile-form').addEventListener('submit',async(event)=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
      const values=Object.fromEntries(new FormData(form).entries());
      button.disabled=true; $('#ad-profile-msg').textContent='Saving advertiser profile…';
      try {
        await api('PATCH','/api/ads/profile',values);
        $('#ad-profile-msg').textContent='Your advertiser account is now linked to this Tree Host login.';
        await loadCampaigns();
      } catch(error) { $('#ad-profile-msg').textContent=error.message; }
      finally { button.disabled=false; }
    });
    $('#ad-claim-credit').addEventListener('click',async()=>{
      const button=$('#ad-claim-credit');if(!campaignCache || !$('#ad-profile-form').elements.businessName.value.trim()){ $('#ad-form-msg').textContent='Create your advertiser profile first.'; return; }button.disabled=true;button.textContent='Claiming…';
      try {
        const result=await api('POST','/api/ads/credit/claim',{});
        $('#ad-form-msg').textContent=result.claimed?'Your $100 advertising credit has been added.':'The first-100 offer has already been claimed or is no longer available.';
        await loadCampaigns();
      } catch(error) { $('#ad-form-msg').textContent=error.message;button.disabled=false;button.textContent='Claim my $100 credit'; }
    });
    $('#ad-add-card').addEventListener('click',async()=>{
      const button=$('#ad-add-card');button.disabled=true;
      try { const result=await api('POST','/api/ads/billing/setup',{});location.href=result.url; }
      catch(error){$('#ad-billing-status').textContent=error.message;button.disabled=false;}
    });
    $('#ad-manage-billing').addEventListener('click',async()=>{
      const button=$('#ad-manage-billing');button.disabled=true;
      try { const result=await api('POST','/api/ads/billing/portal',{});location.href=result.url; }
      catch(error){$('#ad-billing-status').textContent=error.message;button.disabled=false;}
    });
    const managerTabs = Array.from(document.querySelectorAll('[data-ad-tab]'));
    const managerPanels = Array.from(document.querySelectorAll('[data-ad-panel]'));
    function showManagerTab(name) {
      const valid = ['overview','campaigns','create','billing','profile'].includes(name) ? name : 'overview';
      managerTabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.adTab === valid)));
      managerPanels.forEach(panel => { panel.hidden = panel.dataset.adPanel !== valid; });
      if (valid === 'create') $('#ad-form')?.scrollIntoView({block:'start',behavior:'smooth'});
    }
    managerTabs.forEach(tab => tab.addEventListener('click', () => showManagerTab(tab.dataset.adTab)));
    document.querySelectorAll('[data-ad-open]').forEach(button => button.addEventListener('click', () => showManagerTab(button.dataset.adOpen)));
    showManagerTab('overview');
    $('#ad-status-filter').addEventListener('change',renderCampaigns);
    $('#ad-campaign-sort').addEventListener('change',renderCampaigns);
    $('#ad-campaign-search').addEventListener('input',renderCampaigns);
    const bannerEditors = {};
    function setupBannerEditor(prefix, fileInput, preview, wrap) {
      const state={file:null,image:null,url:null,zoom:100,x:50,y:50,size:'1200x300',prefix};
      bannerEditors[prefix]=state;
      const zoom=$('#'+prefix+'-zoom'), horizontal=$('#'+prefix+'-x'), vertical=$('#'+prefix+'-y'), size=$('#'+prefix+'-size');
      function drawPreview(){
        if(!state.image)return;
        const ratio=4, baseW=state.image.width, baseH=state.image.height;
        const cropW=Math.min(baseW,baseH*ratio)/(state.zoom/100), cropH=cropW/ratio;
        const left=(baseW-cropW)*(state.x/100), top=(baseH-cropH)*(state.y/100);
        const canvas=document.createElement('canvas');canvas.width=600;canvas.height=150;
        const ctx=canvas.getContext('2d');ctx.drawImage(state.image,left,top,cropW,cropH,0,0,600,150);
        preview.src=canvas.toDataURL('image/jpeg',.88);if(prefix==='ad-edit')renderEditPreview();
      }
      function setFile(file){
        state.file=file||null;state.image=null;state.ready=Promise.resolve(null);
        if(state.url)URL.revokeObjectURL(state.url);state.url=null;
        if(!file){if(wrap)wrap.hidden=true;return;}
        if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024){fileInput.setCustomValidity('Choose a PNG, JPG or WebP image no larger than 10 MB.');fileInput.reportValidity();return;}
        const url=URL.createObjectURL(file),img=new Image();
        state.ready=new Promise(resolve=>{
        img.onload=()=>{if(img.width<600||img.height<150){URL.revokeObjectURL(url);fileInput.setCustomValidity('Image must be at least 600 × 150 pixels so it can be cropped cleanly.');fileInput.reportValidity();resolve(null);return;}
          fileInput.setCustomValidity('');state.url=url;state.image=img;state.zoom=100;state.x=50;state.y=50;if(zoom)zoom.value=100;if(horizontal)horizontal.value=50;if(vertical)vertical.value=50;if(wrap)wrap.hidden=false;drawPreview();
          const note=$('#'+prefix+'-dimensions');if(note)note.textContent=img.width+' × '+img.height+' source image · cropped to 4:1';
          const crop=$('#ad-edit-crop');if(prefix==='ad-edit'&&crop)crop.hidden=false;
          resolve(img);
        };
        img.onerror=()=>{URL.revokeObjectURL(url);fileInput.setCustomValidity('That image could not be opened.');fileInput.reportValidity();resolve(null);};img.src=url;
        });
      }
      fileInput.addEventListener('change',()=>setFile(fileInput.files&&fileInput.files[0]));
      if(zoom)zoom.addEventListener('input',()=>{state.zoom=Number(zoom.value);drawPreview();});
      if(horizontal)horizontal.addEventListener('input',()=>{state.x=Number(horizontal.value);drawPreview();});
      if(vertical)vertical.addEventListener('input',()=>{state.y=Number(vertical.value);drawPreview();});
      if(size)size.addEventListener('change',()=>state.size=size.value);
      state.setFile=setFile;state.drawPreview=drawPreview;
      state.toBlob=async()=>{if(!state.file)return null;await state.ready;if(!state.image)return null;const [w,h]=state.size.split('x').map(Number),baseW=state.image.width,baseH=state.image.height,cropW=Math.min(baseW,baseH*4)/(state.zoom/100),cropH=cropW/4,left=(baseW-cropW)*(state.x/100),top=(baseH-cropH)*(state.y/100),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.drawImage(state.image,left,top,cropW,cropH,0,0,w,h);return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));};
      return state;
    }
    const createEditor=setupBannerEditor('ad-create',$('#ad-image-file'),$('#ad-image-preview'),$('#ad-image-preview-wrap'));
    const editEditor=setupBannerEditor('ad-edit',$('#ad-edit-image'),$('#ad-edit-preview'),null);
    function renderEditPreview(){
      const form=$('#ad-edit-form');
      const tagline=form.elements.tagline.value.trim();
      const image=$('#ad-edit-preview').src;
      $('#ad-edit-live-image').src=image;
      $('#ad-edit-live-title').textContent=tagline||'Your ad';
      $('#ad-edit-live-tagline').textContent=tagline?'Discover more about this advertiser.':'Your tagline will appear here.';
    }

    $('#ad-form').addEventListener('submit',async(event)=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
      const values=Object.fromEntries(new FormData(form).entries());
      values.days=Number(values.days);
      const originalImageFile = form.elements.imageFile.files && form.elements.imageFile.files[0];
      if (!originalImageFile) { $('#ad-form-msg').textContent='Choose a banner image first.'; return; }
      delete values.imageFile;
      values.imageUrl = '';
      values.agreeGuidelines=form.elements.agreeGuidelines.checked;
      values.noRefund=form.elements.noRefund.checked;
      values.guidelinesVersion='2026-12-15';
      button.disabled=true; $('#ad-form-msg').textContent='Uploading and checking your banner…';
      try {
        const preparedBlob=await createEditor.toBlob();if(!preparedBlob)throw new Error('Select a banner image and adjust its crop first.');
        const uploadResponse = await fetch('/api/ads/upload', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'image/jpeg'},body:preparedBlob});
        const uploadData = await uploadResponse.json().catch(()=>({}));
        if (!uploadResponse.ok) throw new Error(uploadData.error || 'The image upload failed.');
        values.imageUrl = uploadData.imageUrl;
        $('#ad-form-msg').textContent='Submitting your image for review…';
        await api('POST','/api/ads/submit',values);
        $('#ad-form-msg').textContent='Submitted! Your ad is waiting for review. You can pay after it is approved.';
        form.reset(); days.value=7; total();
        createEditor.setFile(null); $('#ad-image-preview-wrap').hidden=true;
        await loadCampaigns();
      } catch(error) { $('#ad-form-msg').textContent=error.message; }
      finally { button.disabled=false; }
    });
    $('#ad-edit-cancel').addEventListener('click',()=>$('#ad-edit-dialog').close());
    $('#ad-edit-x').addEventListener('click',()=>$('#ad-edit-dialog').close());
    $('#ad-edit-form').elements.tagline.addEventListener('input',renderEditPreview);
    $('#ad-edit-form').addEventListener('submit',async(event)=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
      button.disabled=true;$('#ad-edit-msg').textContent='Saving changes and sending the ad for review…';
      try{
        const body={tagline:form.elements.tagline.value,destinationUrl:form.elements.destinationUrl.value};
        const imageFile=form.elements.imageFile.files&&form.elements.imageFile.files[0];
        if(imageFile){
          const preparedBlob=await editEditor.toBlob();if(!preparedBlob)throw new Error('Choose a banner image and adjust its crop first.');
          const uploaded=await fetch('/api/ads/upload',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'image/jpeg'},body:preparedBlob});
          const uploadData=await uploaded.json().catch(()=>({}));
          if(!uploaded.ok) throw new Error(uploadData.error||'The replacement banner upload failed.');
          body.imageUrl=uploadData.imageUrl;
        }
        await api('PATCH','/api/ads/'+encodeURIComponent(form.dataset.adId),body);
        $('#ad-edit-dialog').close();
        $('#ad-form-msg').textContent=campaignCache.find(item=>item.id===form.dataset.adId)?.status==='active'?'Changes submitted for review. This campaign is paused until approval, and its remaining paid time will be preserved.':'Ad updated and sent back for review. It will not run until it is approved again.';
        await loadCampaigns();
      }catch(error){$('#ad-edit-msg').textContent=error.message;}
      finally{button.disabled=false;}
    });
    document.addEventListener('click',async(event)=>{
      const editButton=event.target.closest('[data-edit]');
      if(editButton){
        const ad=campaignCache.find(item=>item.id===editButton.dataset.edit); if(!ad)return;
        const form=$('#ad-edit-form');
        form.dataset.adId=ad.id;
        form.elements.tagline.value=ad.tagline||'';
        form.elements.destinationUrl.value=ad.destinationUrl||'';
        form.elements.imageFile.value='';editEditor.setFile(null);editEditor.zoom=100;editEditor.x=50;editEditor.y=50;
        $('#ad-edit-preview').src=ad.imageUrl;$('#ad-edit-live-image').src=ad.imageUrl;$('#ad-edit-crop').hidden=true;renderEditPreview();
        $('#ad-edit-msg').textContent='';
        $('#ad-edit-dialog').showModal();
        return;
      }
      const archiveButton=event.target.closest('[data-archive],[data-restore]');
      if(archiveButton){
        const archived=!!archiveButton.dataset.archive;
        if(!confirm(archived?'Hide this campaign from your main list? You can restore it later.':'Restore this campaign to your campaign list?'))return;
        archiveButton.disabled=true;
        try{await api('PATCH','/api/ads/'+encodeURIComponent(archiveButton.dataset.archive||archiveButton.dataset.restore)+'/archive',{archived});await loadCampaigns();}
        catch(error){$('#ad-form-msg').textContent=error.message;archiveButton.disabled=false;}
        return;
      }
      const deleteButton=event.target.closest('[data-delete]');
      if(deleteButton){
        if(!confirm('Permanently delete this unpaid, inactive campaign? This cannot be undone. Campaigns with payment history cannot be deleted.'))return;
        deleteButton.disabled=true;
        try{await api('DELETE','/api/ads/'+encodeURIComponent(deleteButton.dataset.delete));await loadCampaigns();}
        catch(error){$('#ad-form-msg').textContent=error.message;deleteButton.disabled=false;}
        return;
      }
      const forceDeleteButton=event.target.closest('[data-force-delete]');
      if(forceDeleteButton){
        const reason=prompt('Why are you force-deleting this campaign? This is recorded in the staff audit log.');
        if(reason===null)return;
        if(reason.trim().length<5){$('#ad-form-msg').textContent='Enter a reason with at least 5 characters.';return;}
        if(!confirm('Force-delete this campaign permanently? Tree Host will first verify and expire any unpaid Stripe checkout. Campaigns with confirmed payment or compensation history are protected.'))return;
        forceDeleteButton.disabled=true;
        try{const result=await api('DELETE','/api/admin/ads/'+encodeURIComponent(forceDeleteButton.dataset.forceDelete)+'/force-delete',{reason:reason.trim()});$('#ad-form-msg').textContent=result.creditRestoredCents?'Campaign deleted. Reserved ad credit was restored.':'Campaign deleted.';await loadCampaigns();}
        catch(error){$('#ad-form-msg').textContent=error.message;forceDeleteButton.disabled=false;}
        return;
      }
      const button=event.target.closest('[data-pay]'); if(!button)return;
      button.disabled=true;
      try {
        const result=await api('POST','/api/ads/'+encodeURIComponent(button.dataset.pay)+'/checkout',{});
        if(result.free){$('#ad-form-msg').textContent=result.staffComped?'Your ad has been activated for free as a Tree Host staff campaign.':'Your promotional credit covered the full campaign. Your ad is now active.';await loadCampaigns();return;}
        location.href=result.url;
      } catch(error) { $('#ad-form-msg').textContent=error.message;button.disabled=false; }
    });
    init();
  })();
