// DEMO extras: 3D tilt with a moving light sheen on the project and skill cards.
// Off for touch, reduced motion and the no-JS page.
const root = document.documentElement;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
if (root.classList.contains('motion') && fine) {
  const MAX = 7; // degrees
  for (const el of document.querySelectorAll('.project, .skill')) {
    let raf = 0, tx = 0, ty = 0;
    const apply = () => {
      raf = 0;
      el.style.transform = `perspective(1100px) rotateX(${(-ty * MAX).toFixed(2)}deg) rotateY(${(tx * MAX).toFixed(2)}deg) translateZ(0)`;
      el.style.setProperty('--sx', `${(tx * 0.5 + 0.5) * 100}%`);
      el.style.setProperty('--sy', `${(ty * 0.5 + 0.5) * 100}%`);
    };
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      ty = ((e.clientY - r.top) / r.height) * 2 - 1;
      el.classList.add('tilting');
      if (!raf) raf = requestAnimationFrame(apply);
    });
    el.addEventListener('pointerleave', () => {
      el.classList.remove('tilting');
      el.style.transform = '';
    });
  }
}
