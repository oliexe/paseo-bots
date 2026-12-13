import type { PluginClientContext } from "@getpaseo/plugin/client";

// The client context only exists inside contribute(); chat cards render later
// and need it for playAudio, which PaseoApi doesn't carry.
let client: PluginClientContext | null = null;

export function setPluginClient(next: PluginClientContext): void {
  client = next;
}

export function getPluginClient(): PluginClientContext | null {
  return client;
}

/** Plays a data: URL through the captured client, as genui's own index.client.tsx does; resolves silently when no client was captured. */
export function playAudioDataUrl(dataUrl: string): Promise<void> {
  const captured = client;
  const comma = dataUrl.indexOf(",");
  if (captured === null || comma === -1) return Promise.resolve();
  const mimeMatch = /^data:([^;]+);base64$/i.exec(dataUrl.slice(0, comma));
  return captured.playAudio({ base64: dataUrl.slice(comma + 1), mimeType: mimeMatch?.[1] ?? "audio/wav" });
}
