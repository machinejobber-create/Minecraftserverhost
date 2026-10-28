// Pre-launch buyer-protection badge (public/prelaunch.js): a small green "100% refund if we don't
// launch" pill that sites itself next to the money buttons. The donate button, the Founding
// Lifetime CTA and pricing CTAs. Loaded by the public pages; shows only while
// TREEHOST_PRELAUNCH=1 and TREEHOST_LAUNCHED is unset (the same gate as the Terms promise).
(() => {
  fetch('/api/site')
    .then((r) => r.json())
    .then((site) => {
      if (!site || !site.prelaunch || site.launched) return;
      const style = document.createElement('style');
      style.textContent = `
        .pl-badge { display: inline-flex; align-items: center; gap: 6px; background: rgba(70,195,123,.14);
          border: 1px solid rgba(70,195,123,.45); color: #8fe6b6; border-radius: 999px; padding: 4px 12px;
          font: 700 12.5px/1.3 inherit; margin: 6px 0; }
        .pl-badge svg { width: 13px; height: 13px; fill: none; stroke: #8fe6b6; stroke-width: 2.4; }
        .pl-badge a { color: inherit; text-decoration: underline; }
        .pl-badge-inline { display: inline-flex; vertical-align: 2px; margin-left: 8px; }`;
      document.head.appendChild(style);
      const shield = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.4-3 8.4-7 10-4-1.6-7-5.6-7-10V6l7-3z"/><path d="M9 12l2 2 4-4.5"/></svg>`;
      const pill = (inline) => `<span class="pl-badge${inline ? ' pl-badge-inline' : ''}" title="Pre-launch buyer protection: if Tree Host doesn't go live, your payment is refunded in full.">${shield}${inline ? '100% refund if we don\'t launch' : 'Pre-launch protection: 100% refund if we don\'t launch'}</span>`;

      const nextTo = (el, inline) => {
        if (!el || el.parentElement.querySelector('.pl-badge')) return;
        el.insertAdjacentHTML('beforebegin', pill(inline));
      };
      // Donate button (donate page), Founding CTA (donate page), pricing plan buy buttons.
      nextTo(document.getElementById('d-go'));
      nextTo(document.getElementById('founding-cta'));
      // Pricing plan CTAs are rendered by site.js after us. Watch for them appearing.
      const badgePlans = () => document.querySelectorAll('.plan .btn-cta.block, .plan .btn-ghost.block:not(.disabled)').forEach((el) => nextTo(el, true));
      badgePlans();
      new MutationObserver(badgePlans).observe(document.body, { childList: true, subtree: true });
    })
    .catch(() => {});
})();
