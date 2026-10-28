'use strict';

(() => {
  const STORAGE_KEY_PREFIX = 'th.onboarding-tour.v1.completed';
  let selectionPromise = null;
  let currentStorageKey = STORAGE_KEY_PREFIX;
  let starting = false;
  let steps = [];
  let index = 0;
  let overlay;
  let card;
  let audio = null;
  let voiceEnabled = false;
  let active = false;

  const $ = (selector, root = document) => root.querySelector(selector);

  async function getTourSelection() {
    if (!selectionPromise) {
      selectionPromise = (async () => {
        const hostname = location.hostname.toLowerCase();
        if (hostname === 'demo.treehost.online') {
          return { environment: 'preview', url: '/data/onboarding-tour-preview.json' };
        }

        const fallbackEnvironment = hostname === 'testers.treehost.online' ? 'testers' : 'live';
        try {
          const response = await fetch('/api/site', { cache: 'no-store', credentials: 'same-origin' });
          if (response.ok) {
            const site = await response.json();
            const environment = site.testSite || site.staging ? 'testers' : 'live';
            return {
              environment,
              url: environment === 'testers'
                ? '/data/onboarding-tour-testers.json'
                : '/data/onboarding-tour.json'
            };
          }
        } catch {}

        return {
          environment: fallbackEnvironment,
          url: fallbackEnvironment === 'testers'
            ? '/data/onboarding-tour-testers.json'
            : '/data/onboarding-tour.json'
        };
      })();
    }
    return selectionPromise;
  }

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function stopVoice() {
    if (audio) { audio.pause(); audio.currentTime = 0; audio = null; }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  function speak(step) {
    stopVoice();
    if (!voiceEnabled) return;
    if (step.audio) {
      audio = new Audio(step.audio);
      audio.play().catch(() => fallbackSpeech(step.narration));
      return;
    }
    fallbackSpeech(step.narration);
  }

  function fallbackSpeech(text) {
    if (!voiceEnabled || !('speechSynthesis' in window) || !text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  }

  function closeTour(completed = false) {
    stopVoice();
    active = false;
    overlay?.remove();
    overlay = null;
    if (completed) {
      try { localStorage.setItem(currentStorageKey, '1'); } catch {}
    }
  }

  function positionTarget(target) {
    document.querySelectorAll('.th-tour-target').forEach((el) => el.classList.remove('th-tour-target'));
    if (!target) return null;
    target.classList.add('th-tour-target');
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    return target;
  }

  function renderStep() {
    if (!active || !card) return;
    const step = steps[index];
    const target = positionTarget($(step.target));
    const rect = target?.getBoundingClientRect();
    const count = steps.length;
    card.innerHTML = `
      <div class="th-tour-top"><span class="th-tour-kicker">TREE HOST · QUICK TOUR</span><button type="button" class="th-tour-close" data-action="close" aria-label="Close tour">×</button></div>
      <div class="th-tour-progress"><span style="width:${((index + 1) / count) * 100}%"></span></div>
      <div class="th-tour-count">STEP ${index + 1} OF ${count}</div>
      <h2>${escapeHtml(step.title)}</h2>
      <p>${escapeHtml(step.body)}</p>
      ${step.link ? `<a class="th-tour-link" href="${escapeHtml(step.link.href)}" target="_blank" rel="noopener">${escapeHtml(step.link.label)} ↗</a>` : ''}
      <div class="th-tour-actions">
        <button type="button" class="th-tour-secondary" data-action="back" ${index === 0 ? 'disabled' : ''}>Back</button>
        <button type="button" class="th-tour-secondary" data-action="voice" aria-pressed="${voiceEnabled}">${voiceEnabled ? 'Pause voice' : 'Listen'}</button>
        <button type="button" class="th-tour-primary" data-action="next">${index === count - 1 ? 'Finish tour' : 'Next'} <span>→</span></button>
      </div>
      <button type="button" class="th-tour-skip" data-action="close">Skip tour</button>`;
    if (rect) {
      const margin = 14;
      const width = Math.min(390, window.innerWidth - 28);
      let left = Math.min(window.innerWidth - width - margin, Math.max(margin, rect.right + 16));
      let top = Math.min(window.innerHeight - 300, Math.max(margin, rect.top));
      if (left + width > window.innerWidth - margin) left = Math.max(margin, rect.left - width - 16);
      if (left < margin || (rect.left > window.innerWidth * 0.55 && left + width > window.innerWidth)) {
        left = Math.max(margin, (window.innerWidth - width) / 2);
        top = Math.min(window.innerHeight - 300, Math.max(margin, rect.bottom + 14));
      }
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    } else {
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%, -50%)';
    }
    card.querySelector('[data-action="next"]').addEventListener('click', () => {
      if (index === count - 1) closeTour(true);
      else { index++; renderStep(); speak(steps[index]); }
    });
    card.querySelector('[data-action="back"]').addEventListener('click', () => {
      if (index > 0) { index--; renderStep(); speak(steps[index]); }
    });
    card.querySelector('[data-action="voice"]').addEventListener('click', () => {
      voiceEnabled = !voiceEnabled;
      if (voiceEnabled) speak(step); else stopVoice();
      renderStep();
    });
    card.querySelectorAll('[data-action="close"]').forEach((b) => b.addEventListener('click', () => closeTour(false)));
  }

  async function startTour({ force = false } = {}) {
    if (active || starting) return;
    starting = true;
    try {
      const selection = await getTourSelection();
      currentStorageKey = `${STORAGE_KEY_PREFIX}:${selection.environment}`;
      try {
        if (!force && localStorage.getItem(currentStorageKey)) return;
      } catch {}

      const response = await fetch(selection.url, { cache: 'no-cache' });
      if (!response.ok) throw new Error('Tour content unavailable');
      const data = await response.json();
      steps = Array.isArray(data.steps) ? data.steps : [];
      if (!steps.length) return;

      index = 0;
      active = true;
      overlay = document.createElement('div');
      overlay.className = 'th-tour-overlay';
      overlay.innerHTML = '<div class="th-tour-backdrop"></div><section class="th-tour-card" role="dialog" aria-modal="true" aria-live="polite" aria-label="Tree Host guided tour"></section>';
      document.body.appendChild(overlay);
      card = $('.th-tour-card', overlay);
      overlay.querySelector('.th-tour-backdrop').addEventListener('click', () => closeTour(false));
      renderStep();
      // Voice is opt-in because browsers block unrequested audio and visitors may be in public.
    } catch {
      // A failed site-config or tour request should never break the dashboard.
    } finally {
      starting = false;
    }
  }

  function addReplayControl() {
    const nav = $('.sidebar');
    if (!nav || $('#th-start-tour')) return;
    const link = document.createElement('button');
    link.id = 'th-start-tour';
    link.className = 'help-link th-tour-replay';
    link.type = 'button';
    link.textContent = '✦ Take the dashboard tour';
    link.addEventListener('click', () => startTour({ force: true }));
    const help = $('a[href="help.html"]', nav);
    if (help) help.insertAdjacentElement('afterend', link);
    else nav.appendChild(link);
  }

  function boot() {
    addReplayControl();
    const params = new URLSearchParams(location.search);
    let firstLogin = params.has('welcome') || params.has('signup');
    if (!firstLogin) {
      // startTour checks the completion key after it has resolved the active environment.
      try { firstLogin = !!$('#user-box:not(.hidden)'); } catch {}
    }
    if (firstLogin) setTimeout(() => startTour(), 1800);
    const observer = new MutationObserver(() => addReplayControl());
    const sidebar = $('.sidebar');
    if (sidebar) observer.observe(sidebar, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
  window.TH_START_ONBOARDING_TOUR = () => startTour({ force: true });
})();
