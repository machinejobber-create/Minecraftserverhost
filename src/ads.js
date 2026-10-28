'use strict';
const crypto = require('crypto');
const store = require('./store');
const { stripeApi, stripeReady } = require('./billing');
const DAY = 86400000;
const PRICE_CENTS_PER_DAY = 1000;
const FIRST_ADVERTISERS = 100;
const CREDIT_CENTS = 10000;
const clean = (v, n) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
function safeHttps(value, label, image = false) {
  const raw = clean(value, 1000);
  let u;
  try { u = new URL(raw); } catch { throw httpError(400, label + ' must be a valid HTTPS link.'); }
  if (u.protocol !== 'https:' || u.username || u.password) throw httpError(400, label + ' must be a valid HTTPS link. Credentials and non-HTTPS links are not allowed.'); 
  if (image && !/\.(?:png|jpe?g|webp|gif)(?:$|[?#])/i.test(u.href)) throw httpError(400, 'Use a direct PNG, JPG, JPEG, WebP or GIF image URL.');
  return u.toString();
}
class Ads {
  constructor() { this.items = []; this.credits = {}; this.creditUsers = []; this.creditLedger = []; this.profiles = {}; this.billingCustomers = {}; }
  async init() {
    // Keep the existing "ads" store: older campaigns must survive this feature update.
    this.items = await store.load('ads') || [];
    if (!Array.isArray(this.items)) this.items = [];
    this.credits = await store.load('adCredits') || {};
    if (!this.credits || typeof this.credits !== 'object' || Array.isArray(this.credits)) this.credits = {};
    this.creditUsers = await store.load('adCreditUsers') || Object.keys(this.credits);
    if (!Array.isArray(this.creditUsers)) this.creditUsers = Object.keys(this.credits);
    this.creditLedger = await store.load('adCreditLedger') || [];
    if (!Array.isArray(this.creditLedger)) this.creditLedger = [];
    this.profiles = await store.load('adProfiles') || {};
    if (!this.profiles || typeof this.profiles !== 'object' || Array.isArray(this.profiles)) this.profiles = {};
    this.billingCustomers = await store.load('adBillingCustomers') || {};
    if (!this.billingCustomers || typeof this.billingCustomers !== 'object' || Array.isArray(this.billingCustomers)) this.billingCustomers = {};
  }
  async save() {
    await store.save('ads', this.items);
    await store.save('adCredits', this.credits);
    await store.save('adCreditUsers', this.creditUsers);
    await store.save('adCreditLedger', this.creditLedger);
    await store.save('adProfiles', this.profiles);
    await store.save('adBillingCustomers', this.billingCustomers);
  }
  get(id) { return this.items.find(a => a.id === id) || null; }
  byId(id) { return this.get(String(id)); }
  public(a) {
    const { id, title, destination, creativeUrl, creativeText, days, totalCents, status, reviewNote, createdAt, approvedAt, startsAt, endsAt, paidAt } = a;
    return { id, title, destination, creativeUrl, creativeText, days, totalCents, status, reviewNote: reviewNote || '', createdAt, approvedAt: approvedAt || null, startsAt: startsAt || null, endsAt: endsAt || null, paidAt: paidAt || null };
  }
  owned(user) { return this.items.filter(a => a.userId === user.id && !a.imageOnly).sort((a,b) => b.createdAt-a.createdAt); }
  creditFor(userId) {
    const c = this.credits[userId];
    return { eligible: !!c, claimed: this.creditUsers.includes(userId), balanceCents: c?.balanceCents || 0, grantedCents: c?.grantedCents || 0, claimedAt: c?.claimedAt || null, first100: this.creditUsers.length, remaining: Math.max(0, FIRST_ADVERTISERS - this.creditUsers.length), ledger: this.creditLedger.filter(x => x.userId === userId).slice(-20).reverse() };
  }
  claimCredit(user) {
    if (this.creditUsers.includes(user.id) || this.creditUsers.length >= FIRST_ADVERTISERS) return false;
    this.creditUsers.push(user.id);
    const credit = this.credits[user.id] || { balanceCents:0, grantedCents:0 };
    credit.balanceCents = (credit.balanceCents || 0) + CREDIT_CENTS;
    credit.grantedCents = (credit.grantedCents || 0) + CREDIT_CENTS;
    credit.claimedAt = Date.now();
    this.credits[user.id] = credit;
    this.creditLedger.push({id:crypto.randomUUID(),userId:user.id,type:'first_100_bonus',amountCents:CREDIT_CENTS,balanceCents:credit.balanceCents,reason:'First 100 advertiser promotion',at:Date.now()});
    return true;
  }
  async claimFirst100(user) {
    const claimed = this.claimCredit(user);
    if (claimed) await this.save();
    return { claimed, credit: this.creditFor(user.id) };
  }
  publicItem(a) {
    return {
      id:a.id, imageUrl:a.imageUrl, destinationUrl:a.destinationUrl, tagline:a.tagline || '', days:a.days, totalCents:a.totalCents, clicks:Number(a.clicks)||0, impressions:Number(a.impressions)||0,
      creditAppliedCents:a.creditAppliedCents || 0, chargeCents:a.chargeCents ?? a.totalCents, staffFree:!!a.staffFree,
      hasPaymentHistory:!!(a.paidAt || a.paymentIntent || a.paymentMethod), hasCheckoutSession:!!a.checkoutSession,
      status:a.status==='active' && a.endsAt && a.endsAt<=Date.now() ? 'completed' : a.status, statusReason:a.statusReason || '', archived:!!a.archived, archivedAt:a.archivedAt || null, createdAt:a.createdAt, paidAt:a.paidAt || null,
      approvedAt:a.approvedAt || null, startsAt:a.startsAt || null, endsAt:a.endsAt || null,
    };
  }
  mine(userId) {
    return this.items.filter(a => a.imageOnly && a.userId === userId).sort((a,b) => b.createdAt-a.createdAt).map(a => this.publicItem(a));
  }
  async setArchived(user, id, archived) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly || ad.userId!==user.id) throw httpError(404,'Ad not found.');
    if(archived && ['active','payment_pending'].includes(ad.status)) throw httpError(409,'Stop or finish this campaign before archiving it.');
    ad.archived=!!archived; ad.archivedAt=archived?Date.now():null;
    await this.save(); return this.publicItem(ad);
  }
  async permanentlyDelete(user, id) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly || ad.userId!==user.id) throw httpError(404,'Ad not found.');
    if(!['removed','rejected','completed'].includes(ad.status) || ad.paidAt || ad.paymentIntent || ad.checkoutSession) throw httpError(409,'Only removed, rejected or completed campaigns with no payment history can be permanently deleted. Paid campaigns must remain for billing records.');
    this.items=this.items.filter(item=>item.id!==ad.id);
    await this.save(); return {deleted:true,id:ad.id};
  }
  async forceDeleteUnpaid(id, staff) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly) throw httpError(404,'Campaign not found.');
    // Never remove a campaign once a payment, comp, or promotional-credit activation was recorded.
    if(ad.paidAt || ad.paymentIntent || ad.paymentMethod) throw httpError(409,'This campaign has payment or credit-compensation history and must remain for billing records.');
    if(ad.checkoutSession) {
      if(!stripeReady()) throw httpError(503,'Cannot safely verify the pending Stripe checkout right now. Try again when billing is available.');
      let session;
      try { session=await stripeApi('GET','/checkout/sessions/'+encodeURIComponent(ad.checkoutSession),{}); }
      catch { throw httpError(503,'Could not verify the Stripe checkout. The campaign was not deleted.'); }
      if(session.payment_status==='paid' || session.status==='complete') {
        if(session.payment_status==='paid') await this.markPaid(session);
        throw httpError(409,'Stripe shows this checkout as completed or paid. The campaign was not deleted.');
      }
      if(session.status==='open') {
        try { session=await stripeApi('POST','/checkout/sessions/'+encodeURIComponent(ad.checkoutSession)+'/expire',{}); }
        catch { throw httpError(503,'Could not safely expire the pending Stripe checkout. The campaign was not deleted.'); }
        if(session.payment_status==='paid' || session.status==='complete') {
          if(session.payment_status==='paid') await this.markPaid(session);
          throw httpError(409,'Stripe completed this checkout before it could be cancelled. The campaign was not deleted.');
        }
      }
      if(session.status!=='expired') throw httpError(409,'The Stripe checkout is not confirmed expired. The campaign was not deleted.');
    }
    // Restore any reserved promotional credit before removing the campaign.
    const reserved=Number(ad.creditReservedCents)||0;
    if(reserved>0) {
      const credit=this.credits[ad.userId] || {balanceCents:0,grantedCents:0};
      credit.balanceCents=(credit.balanceCents||0)+reserved;
      this.credits[ad.userId]=credit;
      this.creditLedger.push({id:crypto.randomUUID(),userId:ad.userId,type:'checkout_restored',amountCents:reserved,balanceCents:credit.balanceCents,reason:'Staff force-deleted unpaid campaign '+ad.id,staffId:staff.id,staffUsername:staff.username,at:Date.now()});
    }
    this.items=this.items.filter(item=>item.id!==ad.id);
    await this.save();
    return {deleted:true,id:ad.id,creditRestoredCents:reserved};
  }
  adminList() {
    return this.items.filter(a => a.imageOnly).slice().sort((a,b) => b.createdAt-a.createdAt)
      .map(a => ({ ...this.publicItem(a), userId:a.userId, username:a.username, email:a.email || '', advertiserProfile:this.profileFor(a.userId) }));
  }
  profileFor(userId) { return this.profiles[userId] ? { ...this.profiles[userId] } : null; }
  async updateProfile(user, body) {
    const businessName=clean(body.businessName,80);
    const website=safeHttps(body.website,'Business website');
    const contactEmail=clean(body.contactEmail || user.email,254).toLowerCase();
    if(businessName.length<2) throw httpError(400,'Enter your business, project or advertiser name.');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw httpError(400,'Enter a valid advertiser contact email.');
    const profile={businessName,website,contactEmail,updatedAt:Date.now()};
    this.profiles[user.id]=profile; await this.save(); return profile;
  }
  async grantCredit(userId, amountCents, reason, staff) {
    if(!Number.isInteger(amountCents) || amountCents<1000 || amountCents>100000 || amountCents%1000!==0) throw httpError(400,'Credit must be in $10 increments, from $10 to $1,000 per grant.');
    const note=clean(reason,300); if(note.length<5) throw httpError(400,'Add a reason for this credit adjustment.');
    const credit=this.credits[userId] || {balanceCents:0,grantedCents:0,claimedAt:null};
    credit.balanceCents=(credit.balanceCents||0)+amountCents; credit.grantedCents=(credit.grantedCents||0)+amountCents;
    this.credits[userId]=credit;
    this.creditLedger.push({id:crypto.randomUUID(),userId,type:'staff_grant',amountCents,balanceCents:credit.balanceCents,reason:note,staffId:staff.id,staffUsername:staff.username,at:Date.now()});
    await this.save(); return this.creditFor(userId);
  }
  async billingSetup(user, origin) {
    if(!stripeReady()) throw httpError(503,'Card setup is not available right now. Please try again later.');
    let record=this.billingCustomers[user.id];
    if(!record?.customerId){
      const customer=await stripeApi('POST','/customers',{email:user.email||undefined,name:this.profiles[user.id]?.businessName||user.username,metadata:{treehostUserId:user.id,kind:'treehost_advertiser'}});
      record={customerId:customer.id,createdAt:Date.now()}; this.billingCustomers[user.id]=record; await this.save();
    }
    const session=await stripeApi('POST','/checkout/sessions',{mode:'setup',currency:'usd',customer:record.customerId,success_url:origin+'/advertise?billing=success&session_id={CHECKOUT_SESSION_ID}',cancel_url:origin+'/advertise?billing=cancelled',setup_intent_data:{metadata:{kind:'treehost_ad_billing_setup',userId:user.id}},metadata:{kind:'treehost_ad_billing_setup',userId:user.id}});
    record.pendingSetupSession=session.id; await this.save(); return {url:session.url};
  }
  async confirmBillingSetup(user, sessionId) {
    const record=this.billingCustomers[user.id]; if(!record?.customerId) throw httpError(404,'Advertiser billing profile not found.');
    const session=await stripeApi('GET','/checkout/sessions/'+encodeURIComponent(clean(sessionId,200)),{});
    if(session.customer!==record.customerId || session.metadata?.kind!=='treehost_ad_billing_setup' || session.metadata?.userId!==user.id || !session.setup_intent) throw httpError(404,'That billing setup could not be found.');
    const setup=await stripeApi('GET','/setup_intents/'+encodeURIComponent(session.setup_intent),{});
    if(setup.status!=='succeeded' || !setup.payment_method) throw httpError(409,'Your card setup has not completed yet.');
    await stripeApi('POST','/customers/'+encodeURIComponent(record.customerId),{invoice_settings:{default_payment_method:setup.payment_method}});
    const pm=await stripeApi('GET','/payment_methods/'+encodeURIComponent(setup.payment_method),{});
    record.paymentMethod={brand:pm.card?.brand||'Card',last4:pm.card?.last4||'',expMonth:pm.card?.exp_month||null,expYear:pm.card?.exp_year||null};
    record.pendingSetupSession=null; record.updatedAt=Date.now(); await this.save();
    return {configured:true,paymentMethod:record.paymentMethod};
  }
  async billingPortal(user, origin) {
    const record=this.billingCustomers[user.id]; if(!record?.customerId) throw httpError(404,'Add a payment method first.');
    const session=await stripeApi('POST','/billing_portal/sessions',{customer:record.customerId,return_url:origin+'/advertise'});
    return {url:session.url};
  }
  billingProfile(userId) { const record=this.billingCustomers[userId]; return {configured:!!record?.paymentMethod,paymentMethod:record?.paymentMethod||null,canManage:!!record?.customerId}; }
  async submitImage(user, body, consent, staffFree = false) {
    const imageUrl = clean(body.imageUrl, 200);
    if (!/^\/api\/ads\/image\/[a-f0-9-]+\.(?:png|jpg|webp)$/.test(imageUrl)) throw httpError(400, 'Upload a PNG, JPG or WebP banner image before submitting.');
    const destinationUrl = safeHttps(body.destinationUrl, 'Destination URL');
    const tagline = clean(body.tagline, 120);
    const days = Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw httpError(400, 'Choose between 1 and 90 days.');
    if (body.agreeGuidelines !== true || body.noRefund !== true || body.guidelinesVersion !== '2026-12-15') throw httpError(400, 'Please read and accept the current Ad Guidelines and ad removal policy.');
    if (!this.profiles[user.id]) throw httpError(409, 'Create your advertiser profile before submitting a campaign.', 'AD_PROFILE_REQUIRED');
    const claimed = staffFree ? false : this.claimCredit(user);
    const ad = {
      id: crypto.randomUUID(), imageOnly:true, userId:user.id, username:user.username, email:user.email || '', staffFree:!!staffFree,
      imageUrl, destinationUrl, tagline, days, clicks:0, impressions:0, totalCents:days*PRICE_CENTS_PER_DAY,
      creditAppliedCents:0, chargeCents:days*PRICE_CENTS_PER_DAY,
      status:'pending_review', statusReason:'', createdAt:Date.now(), approvedAt:null, startsAt:null, endsAt:null,
      paidAt:null, checkoutSession:null, paymentIntent:null, creditReservedCents:0,
      consent:{at:Date.now(),ip:consent.ip || null,userAgent:clean(consent.userAgent,300),guidelines:true,guidelinesVersion:'2026-12-15',noRefund:true,termsVersion:'2026-12-15'},
    };
    this.items.push(ad);
    await this.save();
    return { ad:this.publicItem(ad), credit:this.creditFor(user.id), creditClaimed:claimed };
  }
  async checkoutImage(user, adId, origin, staffFree = false) {
    const ad=this.byId(adId);
    if(!ad || !ad.imageOnly || ad.userId!==user.id) throw httpError(404,'Ad not found.');
    if(ad.status!=='approved_unpaid') throw httpError(409,'Your ad must be approved before checkout.');
    if (ad.staffFree && staffFree) {
      ad.status='active'; ad.paidAt=Date.now(); ad.startsAt=Date.now(); ad.endsAt=ad.startsAt+ad.days*DAY;
      ad.paymentMethod='staff_comp'; ad.creditAppliedCents=0; ad.chargeCents=0; ad.creditReservedCents=0;
      await this.save();
      return {free:true,staffComped:true,ad:this.publicItem(ad),credit:this.creditFor(user.id)};
    }
    const credit=this.credits[user.id] || {balanceCents:0,grantedCents:0};
    const creditApplied=Math.min(credit.balanceCents || 0,ad.totalCents);
    const charge=ad.totalCents-creditApplied;
    credit.balanceCents=(credit.balanceCents || 0)-creditApplied;
    if(creditApplied>0) this.creditLedger.push({id:crypto.randomUUID(),userId:user.id,type:'campaign_applied',amountCents:-creditApplied,balanceCents:credit.balanceCents,reason:'Applied to advertising campaign '+ad.id,at:Date.now()});
    ad.creditAppliedCents=creditApplied; ad.chargeCents=charge; ad.creditReservedCents=creditApplied;
    if(charge===0){
      ad.status='active'; ad.paidAt=Date.now(); ad.startsAt=Date.now(); ad.endsAt=ad.startsAt+ad.days*DAY;
      ad.paymentMethod='promotional_credit'; ad.creditReservedCents=0;
      await this.save();
      return {free:true,ad:this.publicItem(ad),credit:this.creditFor(user.id)};
    }
    if(!stripeReady()){
      credit.balanceCents+=creditApplied;
      if(creditApplied>0) this.creditLedger.push({id:crypto.randomUUID(),userId:user.id,type:'checkout_restored',amountCents:creditApplied,balanceCents:credit.balanceCents,reason:'Checkout unavailable; reserved credit restored',at:Date.now()});
      ad.creditReservedCents=0; ad.creditAppliedCents=0; ad.chargeCents=ad.totalCents;
      await this.save();
      throw httpError(503,'Online ad payments are not available right now. Please contact billing@treehost.online.');
    }
    ad.status='payment_pending';
    ad.checkoutAttemptId=crypto.randomUUID();
    await this.save();
    try {
      const session=await stripeApi('POST','/checkout/sessions',{
        mode:'payment',
        success_url:origin+'/advertise?payment=success&session_id={CHECKOUT_SESSION_ID}',
        cancel_url:origin+'/advertise?payment=cancelled&ad_id='+encodeURIComponent(ad.id),
        client_reference_id:ad.id,
        customer:this.billingCustomers[user.id]?.customerId || undefined,
        customer_email:this.billingCustomers[user.id]?.customerId ? undefined : (user.email || undefined),
        expires_at:Math.floor(Date.now()/1000)+1800,
        metadata:{kind:'treehost_ad',adId:ad.id,userId:user.id},
        payment_intent_data:{setup_future_usage:'off_session',metadata:{kind:'treehost_ad',adId:ad.id,userId:user.id}},
        line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:charge,product_data:{name:'Tree Host sponsored image ad',description:ad.days+' day campaign; $'+(creditApplied/100).toFixed(2)+' promotional credit applied.'}}}],
      },{idempotencyKey:'treehost-ad-'+ad.id+'-'+ad.checkoutAttemptId});
      ad.checkoutSession=session.id;
      await this.save();
      return {url:session.url,ad:this.publicItem(ad),credit:this.creditFor(user.id)};
    } catch(error) {
      credit.balanceCents+=creditApplied;
      if(creditApplied>0) this.creditLedger.push({id:crypto.randomUUID(),userId:user.id,type:'checkout_restored',amountCents:creditApplied,balanceCents:credit.balanceCents,reason:'Checkout could not be created; reserved credit restored',at:Date.now()});
      ad.creditReservedCents=0; ad.creditAppliedCents=0; ad.chargeCents=ad.totalCents; ad.checkoutSession=null;
      ad.status='approved_unpaid'; await this.save(); throw error;
    }
  }
  async markPaid(session) {
    const meta=session?.metadata || {};
    if(meta.type==='treehost_ad' && !meta.kind) {
      const legacy=this.byId(meta.adId);
      if(!legacy || legacy.imageOnly || legacy.userId!==meta.userId || legacy.stripeSessionId!==session.id || session.payment_status!=='paid') return false;
      if(legacy.status==='awaiting_payment') await this.paid(legacy.id,session.id,legacy.userId);
      return ['active','scheduled','completed'].includes(legacy.status);
    }
    if(meta.kind!=='treehost_ad') return false;
    const ad=this.byId(meta.adId);
    if(!ad || !ad.imageOnly || ad.userId!==meta.userId || (ad.checkoutSession && ad.checkoutSession!==session.id) || session.payment_status!=='paid') return false;
    if(ad.status==='payment_pending') {
      ad.status='active'; ad.paidAt=Date.now(); ad.startsAt=Date.now(); ad.endsAt=ad.startsAt+ad.days*DAY;
      ad.creditReservedCents=0; ad.paymentIntent=session.payment_intent || null;
      await this.save();
    }
    return ad.status==='active';
  }
  async expire(session) {
    const meta=session?.metadata || {};
    if(meta.type==='treehost_ad' && !meta.kind) {
      const legacy=this.byId(meta.adId);
      if(legacy && !legacy.imageOnly && legacy.status==='awaiting_payment' && legacy.stripeSessionId===session.id) {
        legacy.status='approved_unpaid'; legacy.stripeSessionId=null; await this.save();
      }
      return true;
    }
    if(meta.kind!=='treehost_ad') return false;
    const ad=this.byId(meta.adId);
    if(ad && ad.imageOnly && ad.status==='payment_pending') {
      const credit=this.credits[ad.userId];
      if(credit) {
        const restored=ad.creditReservedCents || 0;
        credit.balanceCents=Math.min(credit.grantedCents,credit.balanceCents+restored);
        if(restored>0) this.creditLedger.push({id:crypto.randomUUID(),userId:ad.userId,type:'checkout_restored',amountCents:restored,balanceCents:credit.balanceCents,reason:'Checkout cancelled or expired; reserved credit restored',at:Date.now()});
      }
      ad.creditReservedCents=0; ad.creditAppliedCents=0; ad.chargeCents=ad.totalCents;
      ad.checkoutSession=null; ad.status='approved_unpaid'; await this.save();
    }
    return true;
  }
  async cancelCheckout(user, adId) {
    const ad=this.byId(adId);
    if(!ad || !ad.imageOnly || ad.userId!==user.id) throw httpError(404,'Ad not found.');
    if(ad.status!=='payment_pending' || !ad.checkoutSession) return {cancelled:false,ads:this.mine(user.id),credit:this.creditFor(user.id)};
    let session;
    try {
      session=await stripeApi('POST','/checkout/sessions/'+encodeURIComponent(ad.checkoutSession)+'/expire',{});
    } catch(error) {
      session=await stripeApi('GET','/checkout/sessions/'+encodeURIComponent(ad.checkoutSession),{});
      if(session.payment_status==='paid') {
        await this.markPaid(session);
        return {cancelled:false,paid:true,ads:this.mine(user.id),credit:this.creditFor(user.id)};
      }
      if(session.status==='expired') {
        await this.expire(session);
        return {cancelled:true,ads:this.mine(user.id),credit:this.creditFor(user.id)};
      }
      throw error;
    }
    await this.expire(session);
    return {cancelled:true,ads:this.mine(user.id),credit:this.creditFor(user.id)};
  }
  async confirm(user, sessionId) {
    const id=clean(sessionId,200);
    if(!id) throw httpError(400,'Missing checkout session.');
    const session=await stripeApi('GET','/checkout/sessions/'+encodeURIComponent(id),{});
    if(session.metadata?.userId!==user.id || session.metadata?.kind!=='treehost_ad') throw httpError(404,'That ad payment could not be found.');
    if(session.payment_status==='paid') await this.markPaid(session);
    return {paid:session.payment_status==='paid',ads:this.mine(user.id),credit:this.creditFor(user.id)};
  }
  async reviewImage(id, action, reason, staff) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly) throw httpError(404,'Ad not found.');
    const note=clean(reason,500);
    if(action==='approve') {
      if(ad.status!=='pending_review') throw httpError(409,'Only ads waiting for review can be approved.');
      if(ad.resumeAfterReview && ad.paidAt && ad.endsAt) {
        const pausedFor=Math.max(0,Date.now()-(Number(ad.reviewPausedAt)||Date.now()));
        ad.endsAt+=pausedFor;
        ad.status=ad.endsAt>Date.now()?'active':'completed';
        ad.resumeAfterReview=false; ad.reviewPausedAt=null; ad.previousApprovedCreative=null;
      } else ad.status='approved_unpaid';
      ad.statusReason=''; ad.approvedAt=Date.now(); ad.reviewedBy=staff.id;
    } else if(action==='reject') {
      if(!['pending_review','approved_unpaid'].includes(ad.status)) throw httpError(409,'Only unstarted ads can be rejected.');
      if(!note) throw httpError(400,'Add a reason for rejection.');
      if(ad.resumeAfterReview && ad.previousApprovedCreative) {
        Object.assign(ad,ad.previousApprovedCreative);
        const pausedFor=Math.max(0,Date.now()-(Number(ad.reviewPausedAt)||Date.now()));
        if(ad.endsAt) ad.endsAt+=pausedFor;
        ad.status=ad.endsAt>Date.now()?'active':'completed';
        ad.editReviewReason=note;
        ad.previousApprovedCreative=null; ad.resumeAfterReview=false; ad.reviewPausedAt=null;
      } else {
        ad.resumeAfterReview=false; ad.reviewPausedAt=null;
        ad.status='rejected'; ad.statusReason=note; ad.reviewedBy=staff.id; ad.removedAt=Date.now();
      }
    } else if(action==='remove') {
      if(ad.status!=='active') throw httpError(409,'Only a live ad can be removed.');
      if(!note) throw httpError(400,'Add a reason for removal.');
      ad.status='removed'; ad.statusReason=note; ad.reviewedBy=staff.id; ad.removedAt=Date.now();
    } else throw httpError(400,'Choose approve, reject or remove.');
    await this.save();
    return this.publicItem(ad);
  }
  async editImage(user, id, body) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly || ad.userId!==user.id) throw httpError(404,'Ad not found.');
    if(!['pending_review','rejected','approved_unpaid','active'].includes(ad.status)) throw httpError(409,'This campaign cannot be edited in its current status.');
    const destinationUrl=safeHttps(body.destinationUrl,'Destination URL');
    const tagline=clean(body.tagline,120);
    const imageUrl=body.imageUrl===undefined?ad.imageUrl:clean(body.imageUrl,200);
    if(!/^\/api\/ads\/image\/[a-f0-9-]+\.(?:png|jpg|webp)$/.test(imageUrl)) throw httpError(400,'Upload a valid PNG, JPG or WebP banner image.');
    const wasActive=ad.status==='active';
    if(wasActive) ad.previousApprovedCreative={imageUrl:ad.imageUrl,destinationUrl:ad.destinationUrl,tagline:ad.tagline};
    ad.destinationUrl=destinationUrl;
    ad.tagline=tagline;
    ad.imageUrl=imageUrl;
    if(wasActive){ad.resumeAfterReview=true;ad.reviewPausedAt=Date.now();}
    ad.status='pending_review';
    ad.statusReason='';
    ad.approvedAt=null;
    ad.editedAt=Date.now();
    await this.save();
    return this.publicItem(ad);
  }
  async track(id, kind, visitorKey) {
    const ad=this.byId(id);
    if(!ad || !ad.imageOnly || ad.status!=='active' || !ad.startsAt || ad.startsAt>Date.now() || ad.endsAt<=Date.now()) return false;
    const field=kind==='click'?'clickVisitors':'impressionVisitors';
    const seen=Array.isArray(ad[field])?ad[field]:[];
    if(visitorKey && seen.includes(visitorKey)) return false;
    if(kind==='click') ad.clicks=(Number(ad.clicks)||0)+1;
    else ad.impressions=(Number(ad.impressions)||0)+1;
    if(visitorKey){seen.push(visitorKey);if(seen.length>5000)seen.splice(0,seen.length-5000);ad[field]=seen;}
    await this.save();
    return true;
  }
  active() {
    const now=Date.now();
    return this.items.filter(a=>a.imageOnly && a.status==='active' && a.startsAt<=now && a.endsAt>now)
      .sort((a,b)=>(a.startsAt||0)-(b.startsAt||0))
      .map(a=>({id:a.id,imageUrl:a.imageUrl,destinationUrl:a.destinationUrl,tagline:a.tagline||'',advertiserName:this.profileFor(a.userId)?.businessName||a.username||'Sponsored project'}));
  }
  placements() {
    const now=Date.now();
    const legacy=this.items.filter(a=>!a.imageOnly && a.status==='active' && a.startsAt<=now && a.endsAt>now)
      .map(a=>({id:a.id,title:a.title,destination:a.destination,creativeUrl:a.creativeUrl,creativeText:a.creativeText,imageOnly:false}));
    const images=this.active().map(a=>({id:a.id,title:this.profileFor(a.userId)?.businessName||a.username||'Sponsored project',destination:a.destinationUrl,creativeUrl:a.imageUrl,creativeText:a.tagline||'',tagline:a.tagline||'',imageOnly:true}));
    return [...images,...legacy].slice(0,100);
  }
  // Legacy text-ad API remains available for existing records and compatibility during rollout.
  async submit(user, body) {
    const title = clean(body.title, 70), destination = clean(body.destination, 500), creativeUrl = clean(body.creativeUrl, 1000), creativeText = clean(body.creativeText, 220);
    const days = Math.round(Number(body.days));
    if (title.length < 3) throw Object.assign(new Error('Give your ad a title (at least 3 characters).'), { status: 400 });
    let url; try { url = new URL(destination); } catch { throw Object.assign(new Error('Enter a valid destination URL.'), { status: 400 }); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw Object.assign(new Error('Use a normal http or https destination link.'), { status: 400 });
    if (creativeUrl) { try { const u = new URL(creativeUrl); if (!['https:', 'http:'].includes(u.protocol)) throw new Error(); } catch { throw Object.assign(new Error('The image URL must be a valid http or https link.'), { status: 400 }); } }
    if (days < 1 || days > 90) throw Object.assign(new Error('Choose between 1 and 90 days.'), { status: 400 });
    if (creativeText.length < 8) throw Object.assign(new Error('Add a short description for your ad (at least 8 characters).'), { status: 400 });
    const a = { id: crypto.randomBytes(12).toString('hex'), userId: user.id, username: user.username, title, destination, creativeUrl, creativeText, days, totalCents: days * PRICE_CENTS_PER_DAY, status: 'pending_review', createdAt: Date.now(), approvedAt: null, startsAt: null, endsAt: null, paidAt: null, stripeSessionId: null, reviewNote: '' };
    this.items.push(a); await this.save(); return this.public(a);
  }
  async review(id, decision, note) {
    const a = this.get(id); if (!a) throw Object.assign(new Error('Ad not found.'), { status: 404 });
    if (a.imageOnly) throw httpError(403, 'Use the billing-managed image ad review controls for this campaign.');
    if (a.status !== 'pending_review') throw Object.assign(new Error('Only ads waiting for review can be reviewed.'), { status: 409 });
    if (!['approve','reject'].includes(decision)) throw Object.assign(new Error('Choose approve or reject.'), { status: 400 });
    a.status = decision === 'approve' ? 'approved_unpaid' : 'rejected';
    a.reviewNote = clean(note, 500); a.approvedAt = decision === 'approve' ? Date.now() : null;
    await this.save(); return this.public(a);
  }
  async setCheckout(id, userId, sessionId) {
    const a = this.get(id); if (!a || a.userId !== userId) throw Object.assign(new Error('Ad not found.'), { status: 404 });
    if (a.status !== 'approved_unpaid') throw Object.assign(new Error('Your ad must be approved before checkout.'), { status: 409 });
    a.stripeSessionId = sessionId; a.status = 'awaiting_payment'; await this.save(); return a;
  }
  async paid(id, sessionId, userId) {
    const a = this.get(id); if (!a || a.userId !== userId || a.stripeSessionId !== sessionId) throw Object.assign(new Error('Ad checkout not found.'), { status: 404 });
    if (a.status === 'scheduled' || a.status === 'active' || a.status === 'completed') return this.public(a);
    if (a.status !== 'awaiting_payment') throw Object.assign(new Error('This ad is not awaiting payment.'), { status: 409 });
    a.paidAt = Date.now(); a.startsAt = Date.now(); a.endsAt = a.startsAt + a.days * DAY; a.status = 'active';
    await this.save(); return this.public(a);
  }
}
module.exports = { Ads, PRICE_CENTS_PER_DAY, FIRST_ADVERTISERS, CREDIT_CENTS };
