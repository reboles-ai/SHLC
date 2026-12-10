// HIPAA automatic logoff: signs the user out after inactivity, except while a recording is running.
(() => {
  const mins = Number(document.body.dataset.idle || 15), url = document.body.dataset.logout;
  if (!mins || !url) return;
  let last = Date.now();
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((e) => addEventListener(e, () => { last = Date.now(); }, { passive: true }));
  setInterval(() => {
    if (window.scribeRecording) { last = Date.now(); return; }
    if (Date.now() - last > mins * 60000) location.href = url;
  }, 15000);
})();
