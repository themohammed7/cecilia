import { closeCallAlert, pushEnabled, showAlert } from "./notifications";
import { Lens } from "./lens";
import { iceServers, remoteTest } from "./api";
import { testRelay } from "./test-relay";
import type { Contact, Signal } from "./types";

type LogEntry = {
  peer: string;
  id: string;
  label: string;
  at: number;
  video: boolean;
};
export function callLog(id: string): LogEntry[] {
  try {
    return JSON.parse(localStorage.getItem("calls:" + id) ?? "[]");
  } catch {
    return [];
  }
}
export type Call = {
  network?: string;
  lens?: Lens;
  quiet?: boolean;
  ring?: string;
  peer: Contact;
  id: string;
  video: boolean;
  phase: "Incoming call" | "Calling…" | "Connecting…" | "Connected";
  local?: MediaStream;
  remote?: MediaStream;
  muted?: boolean;
  cameraOff?: boolean;
  offer?: string;
  connectedAt?: number;
  relay?: boolean;
  relayUrl?: string;
};

type Sender = (peer: Contact, data: Signal) => Promise<void>;
function stop(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

// Wait for a complete local description so candidates travel inside the encrypted offer/answer.
export async function gather(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, 5000);
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
}

export class Calls {
  current: Call | null = null;
  private pc?: RTCPeerConnection;
  private timer?: ReturnType<typeof setTimeout>;
  private disconnect?: ReturnType<typeof setTimeout>;
  private fallback?: ReturnType<typeof setTimeout>;
  private relay?: ReturnType<typeof testRelay>;
  constructor(
    private send: Sender,
    private update: (call: Call | null) => void,
    private notify: (msg: string) => void,
    private keyFor: (peer: Contact) => Promise<CryptoKey>,
    private ownId: () => string,
  ) {}
  private publish() {
    this.update(this.current ? { ...this.current } : null);
  }
  private timeout(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end("Call timed out."), ms);
  }
  end(reason = "", inform = true) {
    const call = this.current;
    if (!call) return;
    if (call.offer) void closeCallAlert();
    if (call.offer && !call.connectedAt && !call.quiet && reason)
      void showAlert(
        "Missed " + (call.video ? "video" : "voice") + " call",
        call.id,
      );
    this.current = null;
    call.lens?.close();
    try {
      const label = call.offer
        ? call.connectedAt
          ? "Incoming"
          : "Missed"
        : "Outgoing";
      const item = {
        peer: call.peer.id,
        id: call.id,
        label,
        at: Date.now(),
        video: call.video,
      };
      localStorage.setItem(
        "calls:" + this.ownId(),
        JSON.stringify([item, ...callLog(this.ownId())].slice(0, 80)),
      );
    } catch {
      /* A storage quota should never prevent hangup. */
    }
    clearTimeout(this.timer);
    clearTimeout(this.disconnect);
    clearTimeout(this.fallback);
    this.relay?.close();
    this.relay = undefined;
    this.pc?.close();
    this.pc = undefined;
    stop(call.local);
    stop(call.remote);
    this.publish();
    if (inform)
      void this.send(call.peer, {
        call: call.id,
        type: "end",
        video: call.video,
      }).catch(() => {});
    if (reason) this.notify(reason);
  }
  private awaitDirect(c: Call) {
    if (!remoteTest || c.relay || c.phase === "Connected" || this.current !== c)
      return;
    this.fallback = setTimeout(() => {
      if (c === this.current && c.phase !== "Connected") void this.useRelay();
    }, 6500);
  }
  async useRelay(inform = true) {
    const c = this.current;
    if (
      !remoteTest ||
      !c ||
      c.relay ||
      !c.local ||
      c.phase === "Incoming call" ||
      c.phase === "Calling…"
    )
      return;
    c.relay = true;
    c.phase = "Connecting…";
    clearTimeout(this.fallback);
    clearTimeout(this.disconnect);
    this.timeout(24000);
    this.pc?.close();
    this.pc = undefined;
    stop(c.remote);
    c.remote = undefined;
    this.publish();
    try {
      if (inform)
        await this.send(c.peer, { type: "relay", call: c.id, video: c.video });
      const key = await this.keyFor(c.peer);
      if (c !== this.current) return;
      this.relay = testRelay(
        key,
        c.id,
        this.ownId(),
        c.peer.id,
        c.local,
        c.video,
        (ended) => {
          if (this.current === c)
            this.end(
              ended
                ? "Call ended."
                : "Test relay disconnected. Call again with both screens open.",
              !ended,
            );
        },
      );
      c.relayUrl = this.relay.url;
      this.publish();
    } catch {
      if (this.current === c)
        this.end(
          "Test relay unavailable. Use the latest Chrome on both devices.",
        );
    }
  }
  playing(url: string) {
    const c = this.current;
    if (!c || c.relayUrl !== url || c.phase === "Connected") return;
    clearTimeout(this.timer);
    c.phase = "Connected";
    c.connectedAt ??= Date.now();
    this.publish();
  }
  async signal(peer: Contact, s: Signal, age: number) {
    const c = this.current;
    if (s.type === "offer" && s.sdp && age < 40000) {
      if (c) {
        if (c.id !== s.call)
          await this.send(peer, { call: s.call, type: "busy", video: s.video });
        return;
      }
      this.current = {
        peer,
        id: s.call,
        phase: "Incoming call",
        ring: localStorage.getItem("ring:" + this.ownId()) ?? "Glimmer",
        quiet: !!localStorage.getItem("quiet:" + this.ownId()),
        video: s.video,
        offer: s.sdp,
      };
      if (document.hidden && !this.current.quiet && !pushEnabled(this.ownId()))
        void showAlert(
          s.video ? "Incoming video call" : "Incoming voice call",
          s.call,
        );
      this.timeout(45000 - Math.max(0, age));
      this.publish();
    } else if (c?.id === s.call && c.peer.id === peer.id) {
      if (s.type === "end" || s.type === "busy")
        this.end(
          s.type === "busy"
            ? "Your contact is on another call."
            : "Call ended.",
          false,
        );
      else if (s.type === "relay" && remoteTest) await this.useRelay(false);
      else if (
        s.type === "answer" &&
        s.sdp &&
        this.pc?.signalingState === "have-local-offer"
      ) {
        try {
          c.phase = "Connecting…";
          this.publish();
          await this.pc.setRemoteDescription({ type: "answer", sdp: s.sdp });
          this.awaitDirect(c);
        } catch {
          this.end("Could not connect the call.");
        }
      }
    }
  }
  start(peer: Contact, video: boolean) {
    if (this.current) {
      this.notify("Finish the current call first.");
      return;
    }
    this.current = { peer, video, id: crypto.randomUUID(), phase: "Calling…" };
    void this.connect();
  }
  async connect() {
    const c = this.current;
    if (!c || this.pc || c.relay) return;
    if (c.offer) {
      void closeCallAlert();
      c.phase = "Connecting…";
    }
    this.publish();
    this.timeout(50000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: c.video
          ? {
              facingMode: "user",
              ...(remoteTest
                ? {
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                    frameRate: { ideal: 20 },
                  }
                : {}),
            }
          : false,
      });
      if (c !== this.current) {
        stop(stream);
        return;
      }
      c.local = stream;
      if (
        c.video &&
        typeof HTMLCanvasElement.prototype.captureStream === "function"
      ) {
        c.lens = new Lens(stream, this.ownId());
        c.local = await c.lens.start();
        if (c !== this.current) {
          c.lens.close();
          return;
        }
      }
      this.publish();
      const servers = await iceServers();
      if (c !== this.current) return;
      const pc = (this.pc = new RTCPeerConnection({ iceServers: servers }));
      pc.ontrack = (e) => {
        if (this.current !== c || c.relay) return;
        c.remote = e.streams[0] ?? new MediaStream([e.track]);
        this.publish();
      };
      pc.onconnectionstatechange = () => {
        if (this.current !== c || c.relay) return;
        clearTimeout(this.disconnect);
        if (pc.connectionState === "connected") {
          clearTimeout(this.timer);
          clearTimeout(this.fallback);
          c.network = "";
          c.phase = "Connected";
          c.connectedAt ??= Date.now();
          this.publish();
        } else if (pc.connectionState === "failed") {
          if (remoteTest) void this.useRelay();
          else
            this.end("Connection failed. Some networks require a TURN relay.");
        } else if (pc.connectionState === "disconnected") {
          c.network = "Connection interrupted · Reconnecting…";
          this.publish();
          this.disconnect = setTimeout(
            () =>
              remoteTest
                ? void this.useRelay()
                : this.end("Call disconnected."),
            8000,
          );
        }
      };
      const outgoing = c.local;
      outgoing.getTracks().forEach((track) => pc.addTrack(track, outgoing));
      if (c.offer)
        await pc.setRemoteDescription({ type: "offer", sdp: c.offer });
      await pc.setLocalDescription(
        c.offer ? await pc.createAnswer() : await pc.createOffer(),
      );
      await gather(pc);
      if (this.current !== c) return;
      await this.send(c.peer, {
        type: c.offer ? "answer" : "offer",
        call: c.id,
        sdp: pc.localDescription!.sdp,
        video: c.video,
      });
      if (c.offer) this.awaitDirect(c);
    } catch {
      if (this.current === c)
        this.end(
          c.local
            ? "Could not set up the call. Check your connection and relay settings."
            : "Allow microphone" +
                (c.video ? " and camera" : "") +
                " access and try again.",
        );
    }
  }
  async quality() {
    const pc = this.pc,
      c = this.current;
    if (
      !pc ||
      !c ||
      c.phase !== "Connected" ||
      pc.connectionState !== "connected"
    )
      return;
    try {
      const stats = await pc.getStats();
      let rtt = 0;
      stats.forEach((s) => {
        if (
          s.type === "candidate-pair" &&
          s.nominated &&
          s.state === "succeeded"
        )
          rtt = s.currentRoundTripTime ?? 0;
      });
      if (this.pc !== pc) return;
      const label =
        rtt > 0.5 ? "Weak connection" : rtt > 0.25 ? "Fair connection" : "";
      if (label !== c.network) {
        c.network = label;
        this.publish();
      }
    } catch {}
  }
  switchToVideo() {
    const call = this.current;
    if (!call || call.video || call.phase !== "Connected") return;
    this.end();
    this.start(call.peer, true);
  }
  toggle(video: boolean) {
    const c = this.current;
    if (!c?.local) return;
    const tracks = video ? c.local.getVideoTracks() : c.local.getAudioTracks();
    for (const t of tracks) t.enabled = !t.enabled;
    if (video) {
      c.cameraOff = !c.cameraOff;
      c.lens?.mute(c.cameraOff);
    } else c.muted = !c.muted;
    this.publish();
  }
}
