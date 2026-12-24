import { iceServers } from "./api";
import { gather } from "./calls";
import type { Contact, Signal } from "./types";
import { errorText } from "./types";
type Status =
  | "Preparing"
  | "Waiting"
  | "Incoming"
  | "Connecting"
  | "Sending"
  | "Receiving"
  | "Saved"
  | "Sent"
  | "Failed";
export type Transfer = {
  id: string;
  peer: Contact;
  name: string;
  size: number;
  sent: number;
  status: Status;
  rate: number;
  paused?: boolean;
  url?: string;
  error?: string;
};
const safeName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "_")
    .slice(0, 175);
const chunk = 16 * 1024;
// Reliable and ordered WebRTC data channel. Only SDP and offer metadata
// travel in the existing authenticated, encrypted signaling channel.
export class Direct {
  state: Transfer | null = null;
  private pc?: RTCPeerConnection;
  private writer?: FileSystemWritableFileStream;
  private directory?: FileSystemDirectoryHandle;
  private offered?: Signal;
  private timer?: ReturnType<typeof setTimeout>;
  private sentFile?: File;
  private since = 0;
  private acknowledged = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  read = () => this.state;
  constructor(private send: (p: Contact, s: Signal) => Promise<void>) {}
  private publish(p: Partial<Transfer>) {
    if (this.state) this.state = { ...this.state, ...p };
    this.listeners.forEach((fn) => fn());
  }
  private update(bytes: number, total = false) {
    if (!this.state) return;
    if (total || bytes - this.state.sent >= 262144 || bytes === this.state.size)
      this.publish({
        sent: bytes,
        rate: Math.round((bytes * 1000) / Math.max(1, Date.now() - this.since)),
      });
  }
  private arm(ms = 75000) {
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.fail("Connection timed out. Keep both apps open and retry."),
      ms,
    );
  }
  private clear() {
    clearTimeout(this.timer);
    const pc = this.pc;
    this.pc = undefined;
    pc?.close();
    const file = this.state?.id,
      dir = this.directory;
    this.directory = undefined;
    if (this.state?.url) URL.revokeObjectURL(this.state.url);
    const writer = this.writer;
    this.writer = undefined;
    void Promise.resolve(writer?.abort())
      .catch(() => {})
      .then(() => {
        if (dir && file) void dir.removeEntry(file).catch(() => {});
      });
  }
  private fail(msg: string) {
    if (
      !this.state ||
      this.state.status === "Saved" ||
      this.state.status === "Sent"
    )
      return;
    this.clear();
    this.publish({ status: "Failed", error: msg });
  }
  cancel = (notify = true) => {
    const s = this.state;
    if (notify && s && !["Saved", "Sent", "Failed"].includes(s.status))
      void this.send(s.peer, {
        type: "direct-end",
        video: false,
        call: s.id,
      }).catch(() => {});
    this.clear();
    this.state = null;
    this.sentFile = undefined;
    this.offered = undefined;
    this.publish({});
  };
  pause = () => {
    this.publish({ paused: !this.state?.paused });
  };
  retry = () => {
    const peer = this.state?.peer,
      f = this.sentFile;
    if (peer && f) {
      this.cancel();
      void this.start(peer, f);
    }
  };
  get canRetry() {
    return !!this.sentFile;
  }
  private async connection(id: string) {
    const servers = await iceServers();
    if (this.state?.id !== id) throw Error("Transfer closed.");
    const pc = (this.pc = new RTCPeerConnection({
      iceServers: servers.filter((s) =>
        [s.urls].flat().every((url) => url.startsWith("stun:")),
      ),
    }));
    pc.onconnectionstatechange = () => {
      if (this.pc === pc && pc.connectionState === "failed")
        this.fail("Direct connection failed. Try another network.");
    };
    return pc;
  }
  async start(peer: Contact, file: File) {
    if (this.state) throw Error("Finish the current transfer first.");
    if (!file.size) throw Error("Select a non-empty file.");
    const id = crypto.randomUUID(),
      name = safeName(file.name);
    this.sentFile = file;
    this.acknowledged = 0;
    this.state = {
      peer,
      id,
      name,
      size: file.size,
      sent: 0,
      status: "Preparing",
      rate: 0,
    };
    this.publish({});
    this.arm();
    try {
      const pc = await this.connection(id);
      const dc = pc.createDataChannel("cecilia-file", { ordered: true });
      dc.onopen = () => {
        if (this.pc !== pc) return;
        clearTimeout(this.timer);
        this.since = Date.now();
        this.publish({ status: "Sending" });
        void this.pump(pc, dc, file).catch((e) => {
          if (this.pc === pc) this.fail(errorText(e));
        });
      };
      dc.onmessage = (e) => {
        if (this.pc !== pc) return;
        if (typeof e.data === "string" && /^ack:\d+$/.test(e.data)) {
          this.acknowledged = Math.max(
            this.acknowledged,
            Number(e.data.slice(4)),
          );
          this.arm(190000);
          return;
        }
        if (e.data !== "saved" || this.state?.sent !== file.size) return;
        this.update(file.size, true);
        this.publish({ status: "Sent" });
        clearTimeout(this.timer);
        pc.close();
      };
      dc.onclose = () => {
        if (this.pc === pc)
          this.fail("Transfer interrupted. Retry from the beginning.");
      };
      await pc.setLocalDescription(await pc.createOffer());
      await gather(pc);
      if (this.pc !== pc) return;
      this.publish({ status: "Waiting" });
      await this.send(peer, {
        type: "direct-offer",
        call: id,
        video: false,
        name,
        size: file.size,
        sdp: pc.localDescription!.sdp,
      });
    } catch (e) {
      if (this.state?.id === id) this.fail(errorText(e));
    }
  }
  private async pump(pc: RTCPeerConnection, dc: RTCDataChannel, file: File) {
    let offset = 0;
    while (offset < file.size && this.pc === pc) {
      if (dc.readyState !== "open") throw Error("Connection closed.");
      if (
        this.state?.paused ||
        offset - this.acknowledged >= 1024 * 1024 ||
        dc.bufferedAmount > 512 * 1024
      ) {
        await new Promise((r) => setTimeout(r, 25));
        continue;
      }
      const part = await file.slice(offset, offset + chunk).arrayBuffer();
      if (this.pc !== pc) return;
      dc.send(part);
      offset += part.byteLength;
      this.update(offset);
    }
    if (this.pc === pc) {
      dc.send("done");
      this.arm(120000);
    }
  }
  async signal(peer: Contact, s: Signal) {
    if (!/^[\da-f-]{36}$/i.test(s.call)) return;
    if (s.type === "direct-offer") {
      if (
        this.state ||
        !s.sdp ||
        !s.name ||
        typeof s.name !== "string" ||
        !Number.isSafeInteger(s.size) ||
        !s.size ||
        s.size < 1
      )
        return;
      this.offered = s;
      this.state = {
        id: s.call,
        peer,
        name: safeName(s.name),
        size: s.size,
        sent: 0,
        rate: 0,
        status: "Incoming",
      };
      this.publish({});
      this.arm(65000);
      return;
    }
    if (this.state?.id !== s.call || this.state.peer.id !== peer.id) return;
    if (s.type === "direct-end") this.fail("Transfer cancelled by contact.");
    if (
      s.type === "direct-answer" &&
      s.sdp &&
      this.state.status === "Waiting"
    ) {
      this.publish({ status: "Connecting" });
      try {
        await this.pc?.setRemoteDescription({ type: "answer", sdp: s.sdp });
      } catch {
        this.fail("Connection failed.");
      }
    }
  }
  accept = async () => {
    const s = this.state,
      offer = this.offered;
    if (!s || !offer || s.status !== "Incoming") return;
    this.publish({ status: "Connecting" });
    this.arm(40000);
    try {
      const store = navigator.storage;
      const { quota, usage } = (await store?.estimate?.()) || {};
      if (quota && s.size > quota - (usage || 0))
        throw Error("Insufficient free browser storage.");
      let entry: FileSystemFileHandle | undefined;
      if (store?.getDirectory) {
        const dir = await (
          await store.getDirectory()
        ).getDirectoryHandle("cecilia-incoming", { create: true });
        if (this.state?.id !== s.id) return;
        this.directory = dir;
        entry = await dir.getFileHandle(s.id, { create: true });
        if (typeof entry.createWritable === "function") {
          const w = await entry.createWritable();
          if (this.state?.id !== s.id) {
            await w.abort();
            return;
          }
          this.writer = w;
        } else entry = undefined;
      }
      if (!entry && s.size > 32 * 1024 * 1024)
        throw Error(
          "This browser cannot stream to disk. Use a smaller file or desktop Chrome.",
        );
      if (this.state?.id !== s.id) return;
      const pc = await this.connection(s.id);
      let count = 0;
      const parts: ArrayBuffer[] = [];
      let started = false;
      pc.ondatachannel = ({ channel: dc }) => {
        if (started || this.pc !== pc || dc.label !== "cecilia-file") {
          dc.close();
          return;
        }
        started = true;
        dc.binaryType = "arraybuffer";
        this.since = Date.now();
        this.publish({ status: "Receiving" });
        let pending = Promise.resolve();
        let backlog = 0;
        dc.onmessage = ({ data }) => {
          if (this.pc !== pc) return;
          if (++backlog > 128) {
            this.fail("Transfer overflow.");
            return;
          }
          this.arm(180000);
          pending = pending
            .then(async () => {
              backlog--;
              if (this.pc !== pc || this.state?.status !== "Receiving") return;
              if (data === "done") {
                if (count !== s.size) throw Error("Incomplete file.");
                await this.writer?.close();
                if (this.pc !== pc) return;
                this.writer = undefined;
                const saved = entry ? await entry.getFile() : new Blob(parts);
                if (saved.size !== s.size || this.pc !== pc)
                  throw Error("Save failed.");
                clearTimeout(this.timer);
                this.publish({
                  status: "Saved",
                  url: URL.createObjectURL(
                    saved.slice(0, saved.size, "application/octet-stream"),
                  ),
                  sent: count,
                });
                dc.send("saved");
                return;
              }
              if (
                !(data instanceof ArrayBuffer) ||
                data.byteLength > chunk ||
                !data.byteLength ||
                count + data.byteLength > s.size
              )
                throw Error("Invalid transfer.");
              if (this.writer) await this.writer.write(data);
              else parts.push(data);
              count += data.byteLength;
              if (count % 262144 === 0) dc.send("ack:" + count);
              this.update(count);
            })
            .catch((e) => {
              if (this.pc === pc) this.fail(errorText(e));
            });
        };
        dc.onclose = () => {
          if (this.pc === pc) this.fail("Connection closed before completion.");
        };
      };
      await pc.setRemoteDescription({ type: "offer", sdp: offer.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gather(pc);
      if (this.pc === pc)
        await this.send(s.peer, {
          type: "direct-answer",
          video: false,
          call: s.id,
          sdp: pc.localDescription!.sdp,
        });
    } catch (e) {
      if (this.state?.id === s.id) this.fail(errorText(e));
    }
  };
}
