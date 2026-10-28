'use strict';
// Shipped this week (shipped.html): the latest week from /updates, one item at a time. Hidden until there's something.
(() => {
  const every = Math.max(4, Math.min(60, Number(Overlay.params.get('every')) || 8)) * 1000;
  const NAMES = { added: 'Added', changed: 'Changed', fixed: 'Fixed', removed: 'Removed' };
  const $ = (id) => document.getElementById(id);
  let items = [];
  let i = 0;

  const show = () => {
    if (!items.length) return;
    const it = items[i % items.length];
    const box = $('item');
    box.classList.remove('in');
    void box.offsetWidth; // restart the fade
    $('kind').textContent = NAMES[it.section] || it.section;
    $('kind').className = `shipped-kind k-${it.section}`;
    $('text').textContent = it.text;
    $('by').textContent = it.by;
    $('count').textContent = `${(i % items.length) + 1} of ${items.length}`;
    box.classList.add('in');
    i++;
  };

  async function load() {
    try {
      const k = new URLSearchParams(location.search).get('key');
      const r = await fetch(`/api/overlay/updates${k ? `?key=${encodeURIComponent(k)}` : ''}`, { cache: 'no-store' });
      if (r.ok) {
        const { week } = await r.json();
        const fresh = week ? week.sections.flatMap((s) => s.items.map((it) => ({ ...it, section: s.id }))) : [];
        if (fresh.length) {
          const first = !items.length;
          items = fresh;
          $('range').textContent = week.range;
          $('shipped').classList.remove('hidden');
          if (first) show();
        }
      }
    } catch {}
    setTimeout(load, 10 * 60 * 1000);
  }
  setInterval(show, every);
  load();
})();
