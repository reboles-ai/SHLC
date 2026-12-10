const btn = document.getElementById('copy');
if (btn) btn.addEventListener('click', async () => {
  const el = document.getElementById(btn.dataset.target);
  try { await navigator.clipboard.writeText(el.innerText); btn.textContent = 'Copied'; }
  catch { btn.textContent = 'Copy failed - select the text instead'; }
});
