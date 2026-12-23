import { relayProtocol } from "./api";
// This transport is exclusive to the temporary multi-device test process.
// Each side streams encrypted WebM fragments through the same origin.
// Both peers must be present before either encoder starts so headers arrive first.
export function testRelay(
  key: CryptoKey,
  id: string,
  own: string,
  peer: string,
  stream: MediaStream,
  video: boolean,
  fail: (ended?: boolean) => void,
) {
  const mimeType = video
    ? 'video/webm;codecs="vp8,opus"'
    : 'audio/webm;codecs="opus"';
  if (
    !MediaRecorder.isTypeSupported(mimeType) ||
    !MediaSource.isTypeSupported(mimeType)
  ) {
    throw Error("This browser does not support the test relay.");
  }
  const encoder = new MediaRecorder(stream, {
    mimeType,
    audioBitsPerSecond: 48000,
    ...(video ? { videoBitsPerSecond: 550000 } : {}),
  });
  const media = new MediaSource();
  const url = URL.createObjectURL(media);
  const ws = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") +
      location.host +
      "/media/" +
      id +
      "/" +
      peer,
    relayProtocol(),
  );
  ws.binaryType = "arraybuffer";
  let closed = false,
    sent = 0,
    received = 0;
  let sending = Promise.resolve(),
    reading = Promise.resolve();
  let buffer: SourceBuffer | undefined;
  const queue: ArrayBuffer[] = [];
  const error = () => {
    if (!closed) fail();
  };
  function append() {
    if (closed || !buffer || buffer.updating || queue.length === 0) return;
    try {
      // Bound the live playback buffer. Older fragments are discarded.
      const ranges = buffer.buffered;
      if (
        ranges.length &&
        ranges.end(ranges.length - 1) - ranges.start(0) > 35
      ) {
        buffer.remove(0, ranges.end(ranges.length - 1) - 20);
      } else buffer.appendBuffer(queue.shift()!);
    } catch {
      error();
    }
  }
  media.addEventListener("sourceopen", () => {
    if (closed || buffer) return;
    try {
      buffer = media.addSourceBuffer(mimeType);
      buffer.addEventListener("error", error);
      buffer.addEventListener("updateend", append);
      append();
    } catch {
      error();
    }
  });
  const header = (sender: string, seq: number) =>
    new TextEncoder().encode(
      JSON.stringify(["Mayfly test stream v1", id, sender, seq, video]),
    );
  encoder.onerror = error;
  encoder.ondataavailable = ({ data }) => {
    if (closed || !data.size) return;
    sending = sending
      .then(async () => {
        if (closed) return;
        if (ws.bufferedAmount > 1500000) throw Error("Relay congested");
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const part = await crypto.subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: header(own, sent++) },
          key,
          await data.arrayBuffer(),
        );
        if (!closed) ws.send(new Blob([iv, part]));
      })
      .catch(error);
  };
  ws.onclose = (event) => {
    if (!closed) fail(event.code === 1000);
  };
  ws.onerror = error;
  ws.onmessage = ({ data }) => {
    if (closed) return;
    if (data === "paired") {
      encoder.start(160);
      return;
    }
    reading = reading
      .then(async () => {
        if (closed) return;
        if (
          !(data instanceof ArrayBuffer) ||
          data.byteLength < 29 ||
          queue.length > 80
        )
          throw Error("Invalid stream");
        const bytes = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: new Uint8Array(data, 0, 12),
            additionalData: header(peer, received++),
          },
          key,
          data.slice(12),
        );
        if (!closed) {
          queue.push(bytes);
          append();
        }
      })
      .catch(error);
  };
  return {
    url,
    close() {
      closed = true;
      ws.close(1000);
      if (encoder.state !== "inactive") encoder.stop();
      queue.length = 0;
      URL.revokeObjectURL(url);
    },
  };
}
