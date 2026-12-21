// Featured row: previous/next buttons and the "1 / 8" counter. Without this
// script the row still swipes.
for (const root of document.querySelectorAll<HTMLElement>('[data-carousel]')) {
  const track = root.querySelector('[data-track]') as HTMLElement;
  const at = root.querySelector('[data-at]') as HTMLElement;
  const cards = [...track.children] as HTMLElement[];
  const prev = root.querySelector('[data-prev]') as HTMLButtonElement;
  const next = root.querySelector('[data-next]') as HTMLButtonElement;
  const step = () => cards[1].offsetLeft - cards[0].offsetLeft;
  const end = () => track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;

  const update = () => {
    // At the end of the row the last card counts as the current one.
    const i = end() ? cards.length - 1 : Math.round(track.scrollLeft / step());
    at.textContent = String(i + 1);
    prev.disabled = track.scrollLeft < 2;
    next.disabled = end();
  };
  const go = (by: number) => track.scrollBy({ left: by * step(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  addEventListener('resize', update);
  (root.querySelector('[data-carousel-nav]') as HTMLElement).hidden = cards.length < 2;
  update();
}

export {};
