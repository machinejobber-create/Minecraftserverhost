'use strict';
(() => {
  const el=document.getElementById('dashboard-protection-announcement');
  if(!el) return;
  try { if(sessionStorage.getItem('th-protection-announcement-dismissed')==='1') { el.remove(); return; } } catch {}
  el.querySelector('button')?.addEventListener('click',()=>{
    try { sessionStorage.setItem('th-protection-announcement-dismissed','1'); } catch {}
    el.remove();
  });
})();
