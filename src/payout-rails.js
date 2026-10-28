'use strict';
// Payout rails: the services that let Tree Host send a creator's payout by itself, with no one pressing a button.
//   paypal  PayPal Payouts API, to the creator's PayPal email
//   venmo   the same PayPal Payouts API, to the creator's Venmo username (US, USD)
//   iban    Wise, a bank transfer to the creator's IBAN (USD from Tree Host's Wise balance, paid out in EUR)
// (Stripe Connect is the fourth rail; it lives with billing's Stripe helper, see creators.js.)
// Cash App, Ko-fi and Buy Me a Coffee have no API to send money, so they go to the payout desk in creators.js.
//
// Every rail has the same shape:
//   ready()                       its keys are set
//   send({ amountCents, key, ... }) -> { id, state }   key: one per payout due; sending again with it never pays twice
//   status(id)                    -> { state, reason }  state: 'paid' | 'pending' | 'failed'
//
// Settings (env, TREEHOST_ prefix optional):
//   TREEHOST_PAYPAL_CLIENT_ID, TREEHOST_PAYPAL_CLIENT_SECRET, TREEHOST_PAYPAL_ENV=live|sandbox (default sandbox)
//   TREEHOST_WISE_TOKEN, TREEHOST_WISE_PROFILE_ID, TREEHOST_WISE_ENV=live|sandbox (default sandbox)
// No npm packages: plain fetch, like the rest of Tree Host.
const crypto = require('crypto');

const env = (name) => process.env[`TREEHOST_${name}`] ?? process.env[name] ?? '';
const railError = (message, code) => Object.assign(new Error(message), { status: 502, code: code || 'payout_rail' });

/** A UUID that is always the same for the same text: Wise's customerTransactionId must be a UUID. */
function stableUuid(text) {
  const h = crypto.createHash('sha256').update(String(text)).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ----- PayPal (and Venmo through PayPal) -----

const PAYPAL_PAID = ['SUCCESS'];
const PAYPAL_FAILED = ['FAILED', 'RETURNED', 'BLOCKED', 'REFUNDED', 'REVERSED', 'DENIED'];

function paypalRail({ fetchImpl = (...a) => fetch(...a), settings = null } = {}) {
  const cfg = () => settings || { id: env('PAYPAL_CLIENT_ID'), secret: env('PAYPAL_CLIENT_SECRET'), live: env('PAYPAL_ENV') === 'live' };
  const base = () => (cfg().live ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
  let token = null; // { value, until }

  async function auth() {
    if (token && token.until > Date.now() + 60000) return token.value;
    const { id, secret } = cfg();
    const res = await fetchImpl(`${base()}/v1/oauth2/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) throw railError(`PayPal sign-in failed: ${j.error_description || res.status}`);
    token = { value: j.access_token, until: Date.now() + (Number(j.expires_in) || 3000) * 1000 };
    return token.value;
  }

  async function api(method, path, body, headers = {}) {
    const res = await fetchImpl(`${base()}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await auth()}`, 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw railError(`PayPal: ${j.message || (j.details && j.details[0] && j.details[0].issue) || j.name || res.status}`, j.name);
    return j;
  }

  const itemState = (item) => {
    const s = String((item && item.transaction_status) || '').toUpperCase();
    if (PAYPAL_PAID.includes(s)) return { state: 'paid' };
    if (PAYPAL_FAILED.includes(s)) return { state: 'failed', reason: `PayPal says ${s.toLowerCase()}${item.errors && item.errors.message ? `: ${item.errors.message}` : ''}` };
    // PENDING, UNCLAIMED (no PayPal/Venmo account yet: PayPal holds it 30 days, then RETURNED), ONHOLD, NEW
    return { state: 'pending', reason: s === 'UNCLAIMED' ? 'Waiting for the creator to claim it (no account on that address yet)' : null };
  };

  return {
    ready: () => !!(cfg().id && cfg().secret),
    live: () => !!cfg().live,
    /** wallet: 'PAYPAL' (to an email) or 'VENMO' (to a Venmo username). */
    async send({ amountCents, key, wallet = 'PAYPAL', to, note, code }) {
      const venmo = wallet === 'VENMO';
      const batch = await api('POST', '/v1/payments/payouts', {
        sender_batch_header: {
          sender_batch_id: String(key).slice(0, 127),
          email_subject: 'You have a payout from Tree Host',
          email_message: note,
        },
        items: [{
          recipient_type: venmo ? 'USER_HANDLE' : 'EMAIL',
          ...(venmo ? { recipient_wallet: 'VENMO' } : {}),
          receiver: to,
          amount: { value: (amountCents / 100).toFixed(2), currency: 'USD' },
          note, // Venmo needs a note
          sender_item_id: `${code}-${String(key).slice(-40)}`,
        }],
      }, { 'PayPal-Request-Id': `treehost-${key}`.slice(0, 108) }); // same key: PayPal answers with the first batch, never a second
      const id = batch.batch_header && batch.batch_header.payout_batch_id;
      if (!id) throw railError('PayPal did not return a payout id');
      return { id, state: 'pending' };
    },
    async status(id) {
      const b = await api('GET', `/v1/payments/payouts/${encodeURIComponent(id)}`);
      const item = (b.items || [])[0];
      if (!item) {
        const bs = String((b.batch_header && b.batch_header.batch_status) || '').toUpperCase();
        return bs === 'DENIED' || bs === 'CANCELED' ? { state: 'failed', reason: `PayPal says the payout was ${bs.toLowerCase()}` } : { state: 'pending' };
      }
      return itemState(item);
    },
  };
}

// ----- Wise (bank transfer to an IBAN) -----

const WISE_PAID = ['outgoing_payment_sent'];
const WISE_FAILED = ['cancelled', 'funds_refunded', 'bounced_back', 'charged_back'];

function wiseRail({ fetchImpl = (...a) => fetch(...a), settings = null } = {}) {
  const cfg = () => settings || { token: env('WISE_TOKEN'), profile: env('WISE_PROFILE_ID'), live: env('WISE_ENV') === 'live' };
  const base = () => (cfg().live ? 'https://api.wise.com' : 'https://api.sandbox.transferwise.tech');

  async function api(method, path, body) {
    const res = await fetchImpl(`${base()}${path}`, {
      method,
      headers: { Authorization: `Bearer ${cfg().token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (j.errors && j.errors[0] && (j.errors[0].message || j.errors[0].code)) || j.message || j.error || res.status;
      // Wise asks for the account owner's approval (strong customer authentication) on some profiles.
      const approval = res.status === 403 && /approv|2fa|sca/i.test(String(res.headers && res.headers.get && res.headers.get('x-2fa-approval-result') || msg));
      throw railError(`Wise: ${msg}`, approval ? 'needs_approval' : undefined);
    }
    return j;
  }

  return {
    ready: () => !!(cfg().token && cfg().profile),
    live: () => !!cfg().live,
    async send({ amountCents, key, iban, holder, code }) {
      const profile = Number(cfg().profile);
      const quote = await api('POST', `/v3/profiles/${profile}/quotes`, {
        sourceCurrency: 'USD', targetCurrency: 'EUR', sourceAmount: amountCents / 100, payOut: 'BANK_TRANSFER',
      });
      const account = await api('POST', '/v1/accounts', {
        profile, currency: 'EUR', type: 'iban', accountHolderName: holder,
        details: { legalType: 'PRIVATE', IBAN: iban },
      });
      // customerTransactionId: Wise returns the transfer it already made for this payout instead of a second one.
      const transfer = await api('POST', '/v1/transfers', {
        targetAccount: account.id, quoteUuid: quote.id, customerTransactionId: stableUuid(key),
        details: { reference: `Tree Host ${code}`.slice(0, 18) },
      });
      try {
        await api('POST', `/v3/profiles/${profile}/transfers/${transfer.id}/payments`, { type: 'BALANCE' });
      } catch (e) {
        if (e.code === 'needs_approval') return { id: String(transfer.id), state: 'pending', reason: 'Waiting for approval in Wise: open Wise and approve the transfer' };
        if (!/already|funded|paid/i.test(e.message)) throw e; // a retry of a transfer that was already paid for is fine
      }
      return { id: String(transfer.id), state: 'pending' };
    },
    async status(id) {
      const t = await api('GET', `/v1/transfers/${encodeURIComponent(id)}`);
      const s = String(t.status || '').toLowerCase();
      if (WISE_PAID.includes(s)) return { state: 'paid' };
      if (WISE_FAILED.includes(s)) return { state: 'failed', reason: `Wise says the transfer was ${s.replace(/_/g, ' ')}` };
      return { state: 'pending', reason: s === 'incoming_payment_waiting' ? 'Waiting for Tree Host\'s Wise balance to pay for it' : null };
    },
  };
}

module.exports = { paypalRail, wiseRail, stableUuid };
