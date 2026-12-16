/* Meniul de limbă, pe toate paginile: se închide la Escape, la clic în afară și când focusul iese. */
(() => {
  const d = document.querySelector('.lang'); if (!d) return;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d.open) { if (d.contains(document.activeElement)) d.firstElementChild.focus(); d.open = false; } });
  document.addEventListener('pointerdown', (e) => { if (!d.contains(e.target)) d.open = false; });
  d.addEventListener('focusout', (e) => { if (e.relatedTarget && !d.contains(e.relatedTarget)) d.open = false; });
})();
