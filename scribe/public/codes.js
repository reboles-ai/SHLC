// Filters the diagnosis list; checked codes always stay visible.
document.querySelectorAll('.codes').forEach((box) => {
  const f = box.querySelector('.code-filter');
  const items = [...box.querySelectorAll('.code')];
  const run = () => {
    const q = (f?.value || '').trim().toLowerCase();
    items.forEach((el) => {
      const on = el.querySelector('input').checked;
      el.classList.toggle('on', on);
      el.hidden = !(on || (q && el.textContent.toLowerCase().includes(q)));
    });
  };
  if (f) { f.addEventListener('input', run); box.addEventListener('change', run); run(); }
});
