'use strict';

/**
 * Keyword safety net. Runs on every transcript regardless of what the AI returns, so a
 * risk statement is surfaced to staff even if the AI draft misses it.
 */
const RULES = [
  ['Suicide / self-harm', /\b(suicid\w*|kill (my|him|her)self|end (it all|my life)|self[- ]harm\w*|cutting myself|don'?t want to (be here|live)|better off dead)\b/i],
  ['Overdose / use', /\b(overdos\w*|\bOD\b|relaps\w*|used again|narcan|naloxone|fentanyl)\b/i],
  ['Harm to others', /\b(kill (him|her|them|you)|hurt (him|her|them|someone)|weapon|gun|knife)\b/i],
  ['Abuse / neglect disclosure', /\b(abus\w*|neglect\w*|molest\w*|assault\w*|hit me|beat me|touched me)\b/i],
  ['Elopement / AWOL', /\b(run away|leave tonight|walk out|AWOL|elop\w*)\b/i],
];

function scan(transcript) {
  const flags = [];
  const sentences = String(transcript || '').split(/(?<=[.!?])\s+|\n+/);
  for (const [type, re] of RULES) {
    const hit = sentences.find((s) => re.test(s));
    if (hit) flags.push({ type, evidence: hit.trim().slice(0, 240), source: 'keyword' });
  }
  return flags;
}

module.exports = { scan };
