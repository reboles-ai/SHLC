'use strict';

/**
 * Speech-to-text. Production uses Azure AI Speech "fast transcription", which runs inside
 * SHLC's Azure tenant and is covered by Microsoft's HIPAA BAA. Audio is sent from memory and
 * never written to disk by this app.
 */
const SAMPLE = `Speaker 1: Thanks for meeting with me today. How has the week been since we last talked?
Speaker 2: Honestly kind of rough. I had a hard time sleeping and I almost skipped my meeting on Tuesday.
Speaker 1: But you went?
Speaker 2: I went. My sponsor called me and that helped. I've been sober 47 days now.
Speaker 1: That's real progress. What made the week hard?
Speaker 2: Court date coming up on the 18th and I don't have a ride. And I'm stressed about finding a job.
Speaker 1: Let's work on both. I can help you request transport for the 18th, and we can look at the job board together Thursday.
Speaker 2: Okay. That would help a lot.
Speaker 1: Anything else on your mind? Any thoughts of using?
Speaker 2: I had cravings Sunday but I called my sponsor instead. No using.
Speaker 1: Good. Let's plan to meet Thursday at 2 for the job search.`;

async function transcribe(audio, mimeType, env = process.env) {
  const provider = env.TRANSCRIBE_PROVIDER || 'azure';
  if (provider === 'mock') return SAMPLE;
  if (provider !== 'azure') throw new Error(`Unknown TRANSCRIBE_PROVIDER ${provider}`);
  if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) throw new Error('Transcription is not configured (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION).');

  const form = new FormData();
  form.append('audio', new Blob([audio], { type: mimeType || 'application/octet-stream' }), 'session');
  form.append('definition', JSON.stringify({
    locales: ['en-US'],
    diarization: { enabled: true, maxSpeakers: Number(env.MAX_SPEAKERS || 6) },
    profanityFilterMode: 'None',
  }));
  const url = `https://${env.AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15`;
  const res = await fetch(url, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY }, body: form });
  if (!res.ok) throw new Error(`Transcription failed (${res.status}).`);
  return formatAzure(await res.json());
}

/** Turns Azure phrases into "Speaker N: text" lines, merging consecutive phrases by the same speaker. */
function formatAzure(result) {
  const phrases = result.phrases || [];
  if (!phrases.length) return (result.combinedPhrases || []).map((p) => p.text).join('\n').trim();
  const lines = [];
  for (const p of phrases) {
    const who = `Speaker ${p.speaker ?? '?'}`;
    const last = lines[lines.length - 1];
    if (last && last.who === who) last.text += ` ${p.text}`;
    else lines.push({ who, text: p.text });
  }
  return lines.map((l) => `${l.who}: ${l.text}`).join('\n');
}

module.exports = { transcribe, formatAzure, SAMPLE };
