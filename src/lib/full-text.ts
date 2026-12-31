/**
 * Text cut by an ellipsis or a line clamp shows in full when the pointer rests on it, everywhere in the app.
 * One listener for the document: no component has to remember it, and text that fits gets no tooltip.
 */
export function showFullTextOnHover() {
  document.addEventListener('pointerover', e => {
    let el = e.target instanceof HTMLElement ? e.target : null;
    for (let i = 0; el && i < 5; i++, el = el.parentElement) {
      const own = el.hasAttribute('title') && el.dataset.fullText === undefined;
      if (own) return;
      const s = getComputedStyle(el);
      const cut = (s.textOverflow === 'ellipsis' && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1)
        || (s.webkitLineClamp !== 'none' && s.webkitLineClamp !== '' && el.scrollHeight > el.clientHeight + 1);
      if (cut) { el.title = el.innerText.trim(); el.dataset.fullText = ''; return; }
      if (el.dataset.fullText !== undefined) { el.removeAttribute('title'); delete el.dataset.fullText; }
    }
  }, { passive: true });
}
