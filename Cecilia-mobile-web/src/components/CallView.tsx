import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  MessageSquare,
  Move,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";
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
export function CallView({
  call,
  calls,
  chat,
}: {
  call: Call;
  calls: Calls;
  chat: () => void;
}) {
  const incoming = call.phase === "Incoming call";
  useEffect(() => {
    const timer = setInterval(() => void calls.quality(), 4000);
    return () => clearInterval(timer);
  }, [calls]);
  const ref = useRef<HTMLDialogElement>(null);
  const [mini, minimize] = useState(false),
    [big, resize] = useState(false),
    [swap, switchFeeds] = useState(false);
  const [corner, dock] = useState({ left: false, bottom: false });
  useEffect(() => {
    const d = ref.current!;
    if (mini) d.show();
    else d.showModal();
    return () => d.close();
  }, [mini]);
  useEffect(() => {
    const resume = () => {
      if (!document.hidden && ref.current)
        for (const video of ref.current.querySelectorAll("video"))
          if (video.paused) void video.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", resume);
    const session = navigator.mediaSession;
    const set = (action: string, handler: MediaSessionActionHandler | null) => {
      try {
        session?.setActionHandler(action as MediaSessionAction, handler);
      } catch {}
    };
    set("hangup", () => calls.end());
    set("togglemicrophone", () => calls.toggle(false));
    if (call.video) set("togglecamera", () => calls.toggle(true));
    return () => {
      document.removeEventListener("visibilitychange", resume);
      set("hangup", null);
      set("togglemicrophone", null);
      if (call.video) set("togglecamera", null);
    };
  }, [calls, call.video]);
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
      className={
        "call " +
        (mini ? "callMini" : "activeCall") +
        (call.video ? " isVideo" : " isVoice") +
        (big ? " largeTile" : "") +
        (corner.left ? " dockLeft" : "") +
        (corner.bottom ? " dockBottom" : "") +
        (swap && call.local && !call.cameraOff && !mini ? " swapped" : "")
      }
      aria-label="Call"
      onCancel={(e) => {
        e.preventDefault();
        if (!incoming) minimize(true);
      }}
    >
      {mini ? (
        <div className="miniInfo row">
          {call.video && (
            <button
              className="icon dragHandle"
              title="Move call"
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  dock({
                    left: e.clientX < innerWidth / 2,
                    bottom:
                      e.clientY > (visualViewport?.height || innerHeight) / 2,
                  });
              }}
            >
              <Move />
            </button>
          )}
          <button
            className="grow truncate row"
            title="Return to call"
            onClick={() => minimize(false)}
          >
            <strong className="truncate">{call.peer.name}</strong>
            {call.connectedAt ? (
              <Elapsed start={call.connectedAt} />
            ) : (
              call.phase
            )}
          </button>
          {call.video && (
            <button
              className="icon"
              title="Resize call"
              onClick={() => resize(!big)}
            >
              {big ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}
        </div>
      ) : (
        <div className="callTop row">
          {!incoming && (
            <>
              <button
                title="Minimize call"
                className="icon"
                onClick={() => minimize(true)}
              >
                <ArrowLeft />
              </button>
              <span className="grow" />
              <button
                className="icon"
                title="Chat during call"
                onClick={() => {
                  minimize(true);
                  chat();
                }}
              >
                <MessageSquare />
              </button>
            </>
          )}
        </div>
      )}
      <div
        className={"feeds " + (call.video ? "" : "voice")}
        onDoubleClick={() => {
          if (mini) minimize(false);
          else if (call.remote || call.relayUrl) switchFeeds(!swap);
        }}
        onClick={() => {
          if (mini && call.video) minimize(false);
        }}
      >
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
      {!mini && (
        <>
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
            <small>
              {call.relay ? "Encrypted test relay" : "Direct WebRTC"}
            </small>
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
        </>
      )}
      <div className="row callButtons">
        {mini && call.video && (
          <button title="Expand call" onClick={() => minimize(false)}>
            <Maximize2 />
          </button>
        )}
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
