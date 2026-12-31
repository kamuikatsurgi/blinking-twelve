// Talks to Deepgram through the Sprites connector. The key never reaches this machine.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
let gateway = null, checkedAt = 0;

/** The connector's address, or null when this isn't a Sprite that may use it. */
export async function findGateway() {
  if (Date.now() - checkedAt < 60_000) return gateway;
  checkedAt = Date.now();
  try {
    const { stdout } = await run('/.sprite/bin/sprite-env', ['connectors', 'find', 'deepgram'], { timeout: 5000 });
    const found = JSON.parse(stdout);
    gateway = found.match === 'connected' ? found.connector.gateway_base_url : null;
  } catch {
    gateway = null;
  }
  return gateway;
}

async function call(path, type, body) {
  const base = await findGateway();
  if (!base) throw new Error('Deepgram is not connected');
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': type }, body, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Deepgram answered ${res.status}`);
  return res;
}

export async function listen(audio, type) {
  const reply = await (await call('/v1/listen?model=nova-3&smart_format=true', type, audio)).json();
  return reply.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';
}

export async function speak(text) {
  const res = await call('/v1/speak?model=aura-2-thalia-en&encoding=mp3', 'application/json', JSON.stringify({ text }));
  return Buffer.from(await res.arrayBuffer());
}
