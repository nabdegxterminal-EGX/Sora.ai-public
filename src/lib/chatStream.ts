// Streaming client for /api/chat: reads server-sent events and hands each piece of text to onDelta.
// Falls back to a plain JSON reply when the server answers that way.

export interface StreamMeta {
  model?: string;
  provider?: string;
  latencyMs?: number;
  sources?: Array<{ n: number; title: string; url: string }>;
}

export type StreamResult =
  | { ok: true; meta: StreamMeta; text: string }
  | { ok: false; error: string; provider?: string; text: string };

export async function streamChat(
  body: Record<string, unknown>,
  onDelta: (piece: string) => void
): Promise<StreamResult> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, stream: true })
  });
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/event-stream') || !res.body) {
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && typeof data.reply === 'string') {
      onDelta(data.reply);
      return { ok: true, text: data.reply, meta: { model: data.model, provider: data.provider, latencyMs: data.latencyMs } };
    }
    return { ok: false, text: '', error: data.error || 'The inference server returned an error. Please try again.', provider: data.provider };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  let meta: StreamMeta = {};
  let failure = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          const j = JSON.parse(line.slice(5).trim());
          if (typeof j.delta === 'string') {
            text += j.delta;
            onDelta(j.delta);
          } else if (Array.isArray(j.sources)) {
            meta = { ...meta, sources: j.sources };
          } else if (j.done) {
            meta = { ...meta, model: j.model, provider: j.provider, latencyMs: j.latencyMs };
          } else if (j.error) {
            failure = String(j.error);
          }
        } catch {
          // ignore a broken event
        }
      }
    }
  }
  if (!text && failure) return { ok: false, text, error: failure };
  return { ok: true, text, meta };
}
