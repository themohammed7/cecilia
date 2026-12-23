import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { Effects } from "./Capture";
import { Avatar } from "./Shared";
import type { Call, Calls } from "@/lib/chat/calls";
import { remoteTest } from "@/lib/chat/api";

function Feed({
  stream,
  self = false,
  calls,
}: {
  stream: MediaStream | string;
  self?: boolean;
  calls?: Calls;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    if (typeof stream === "string") el.src = stream;
    else el.srcObject = stream;
    const play = () => {
      void el.play().catch((e) => {
        if (e.name === "NotAllowedError") setBlocked(true);
      });
    };
    el.addEventListener("canplay", play);
    return () => {
      el.removeEventListener("canplay", play);
      el.removeAttribute("src");
      el.srcObject = null;
    };
  }, [stream]);
  return (
    <>
      <video
        className={self ? "self" : "remote"}
        ref={ref}
        autoPlay
        playsInline
        muted={self}
        onPlaying={() => {
          setBlocked(false);
          if (typeof stream === "string") calls?.playing(stream);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (typeof stream !== "string" || el.paused || !el.buffered.length)
            return;
          const edge = el.buffered.end(el.buffered.length - 1);
          if (edge - el.currentTime > 2)
            el.currentTime = Math.max(0, edge - 0.45);
        }}
      />
      {!self && blocked && (
        <button
          className="primary playCall"
          onClick={() => void ref.current?.play()}
        >
          Tap to hear the call
        </button>
      )}
    </>
  );
}
export function CallView({ call, calls }: { call: Call; calls: Calls }) {
  const incoming = call.phase === "Incoming call";
  useEffect(() => {
    const timer = setInterval(() => void calls.quality(), 4000);
    return () => clearInterval(timer);
  }, [calls]);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (!incoming || call.quiet) return;
    const old = document.title;
    document.title = "Incoming call from " + call.peer.name;
    const ctx = new AudioContext();
    function ring() {
      const wave = ctx.createOscillator(),
        gain = ctx.createGain(),
        t = ctx.currentTime;
      wave.connect(gain);
      gain.connect(ctx.destination);
      wave.frequency.value =
        call.ring === "Chimes" ? 784 : call.ring === "Pulse" ? 440 : 587;
      wave.frequency.setValueAtTime(
        call.ring === "Chimes" ? 988 : call.ring === "Pulse" ? 520 : 784,
        t + 0.15,
      );
      gain.gain.value = 0.03;
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      wave.start();
      wave.stop(t + 0.7);
    }
    ring();
    const timer = setInterval(ring, 2400);
    return () => {
      clearInterval(timer);
      document.title = old;
      void ctx.close();
    };
  }, [incoming, call.peer.name, call.quiet, call.ring]);
  return (
    <dialog
      ref={ref}
      className="call"
      aria-label="Call"
      onCancel={(e) => {
        e.preventDefault();
        calls.end();
      }}
    >
      <div className={"feeds " + (call.video ? "" : "voice")}>
        {call.remote && <Feed stream={call.remote} />}
        {call.relayUrl && (
          <Feed key={call.relayUrl} stream={call.relayUrl} calls={calls} />
        )}
        {(!call.video || (!call.remote && !call.relayUrl)) && (
          <Avatar person={call.peer} />
        )}
        {call.video && call.local && !call.cameraOff && (
          <Feed stream={call.local} self />
        )}
      </div>
      <h2>{call.peer.name}</h2>
      {call.network && <small>{call.network}</small>}
      {!call.video && call.phase === "Connected" && (
        <button
          className="textButton"
          onClick={() => {
            if (
              window.confirm(
                "End voice and place a video call? They will need to answer again.",
              )
            )
              calls.switchToVideo();
          }}
        >
          Switch to video
        </button>
      )}
      {call.connectedAt && <Elapsed start={call.connectedAt} />}
      {call.video && call.remote && document.pictureInPictureEnabled && (
        <button
          className="textButton"
          onClick={() =>
            void ref.current
              ?.querySelector<HTMLVideoElement>(".remote")
              ?.requestPictureInPicture()
              .catch(() => {})
          }
        >
          Picture in picture
        </button>
      )}
      {call.lens && !call.cameraOff && <Effects lens={call.lens} />}
      <p role="status">
        {call.video ? "Video" : "Voice"} · {call.phase}
      </p>
      {remoteTest && !incoming && (
        <small>{call.relay ? "Encrypted test relay" : "Direct WebRTC"}</small>
      )}
      {remoteTest && !call.relay && call.phase === "Connected" && (
        <button
          type="button"
          className="textButton"
          onClick={() => void calls.useRelay()}
        >
          Switch to test relay
        </button>
      )}
      <div className="row callButtons">
        {incoming ? (
          <button
            className="acceptCall"
            title="Answer"
            onClick={() => void calls.connect()}
          >
            <Phone />
          </button>
        ) : (
          <>
            <button
              title={call.muted ? "Unmute" : "Mute"}
              onClick={() => calls.toggle(false)}
            >
              {call.muted ? <MicOff /> : <Mic />}
            </button>
            {call.video && (
              <button
                title={call.cameraOff ? "Start camera" : "Stop camera"}
                onClick={() => calls.toggle(true)}
              >
                {call.cameraOff ? <VideoOff /> : <Video />}
              </button>
            )}
          </>
        )}
        <button
          className="hang"
          title={incoming ? "Decline" : "Hang up"}
          onClick={() => calls.end()}
        >
          <PhoneOff />
        </button>
      </div>
    </dialog>
  );
}

function Elapsed({ start }: { start: number }) {
  const [elapsed, update] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => update(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [start]);
  return (
    <small>
      {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
    </small>
  );
}
