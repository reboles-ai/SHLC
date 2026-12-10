// Records in the browser, then uploads once. Audio stays in memory only; nothing is saved on the phone.
(() => {
  const box = document.getElementById('rec'), id = box.dataset.id;
  const $ = (x) => document.getElementById(x);
  const start = $('start'), pause = $('pause'), stop = $('stop'), retry = $('retry'), state = $('state'), timer = $('timer');
  let rec, chunks = [], blob, seconds = 0, tick, lock, busy = false;

  const show = (...els) => [start, pause, stop, retry].forEach((b) => { b.hidden = !els.includes(b); });
  const fmt = (n) => `${Math.floor(n / 3600)}:${String(Math.floor(n % 3600 / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const run = (on) => { clearInterval(tick); if (on) tick = setInterval(() => { seconds += 1; timer.textContent = fmt(seconds); }, 1000); };
  const keepAwake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } };
  window.addEventListener('beforeunload', (e) => { if (rec?.state === 'recording' || rec?.state === 'paused' || (blob && !busy)) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rec?.state === 'recording') keepAwake(); });

  start.addEventListener('click', async () => {
    if (!window.MediaRecorder) { state.textContent = 'This browser cannot record. Use "Type notes instead".'; return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { state.textContent = 'Microphone access was blocked. Allow it in your browser settings, or type notes instead.'; return; }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {});
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { window.scribeRecording = false; stream.getTracks().forEach((t) => t.stop()); blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); upload(); };
    rec.start(5000); window.scribeRecording = true;
    keepAwake(); run(true); show(pause, stop);
    state.textContent = 'Recording. Keep this screen open.';
  });

  pause.addEventListener('click', () => {
    if (rec.state === 'recording') { rec.pause(); run(false); pause.textContent = 'Resume'; state.textContent = 'Paused.'; }
    else { rec.resume(); run(true); pause.textContent = 'Pause'; state.textContent = 'Recording. Keep this screen open.'; }
  });

  stop.addEventListener('click', () => { run(false); show(); state.textContent = 'Stopping...'; rec.stop(); lock?.release?.(); });
  retry.addEventListener('click', upload);

  async function upload() {
    busy = true; show(); state.textContent = 'Transcribing and drafting your note. This can take a minute - keep this screen open.';
    try {
      const res = await fetch(`/notes/${id}/audio?seconds=${seconds}`, { method: 'POST', headers: { 'Content-Type': blob.type.split(';')[0] }, body: blob });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Upload failed (${res.status}).`);
      blob = null; location.href = data.redirect;
    } catch (e) {
      busy = false; state.textContent = `${e.message}`; show(retry);
    }
  }
})();
