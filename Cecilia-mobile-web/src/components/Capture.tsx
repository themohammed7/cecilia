import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Camera,
  FlipHorizontal,
  Lightbulb,
  Smile,
  RotateCcw,
  Image as Photo,
  Video,
  Square,
} from "lucide-react";
import { Lens, filters, masks, backgrounds, natural } from "@/lib/chat/lens";
import { Dialog } from "./Shared";
import { errorText } from "@/lib/chat/types";
export function Effects({ lens, onFlip }: { lens: Lens; onFlip?: () => void }) {
  const options = useSyncExternalStore(lens.listen, lens.read, lens.read);
  const [tab, select] = useState("");
  const [msg, note] = useState("");
  const choices =
    tab === "Lighting" ? filters : tab === "Effects" ? masks : backgrounds;
  const field =
    tab === "Lighting" ? "filter" : tab === "Effects" ? "mask" : "back";
  const toggle = (s: string) => {
    select(tab === s ? "" : s);
    note("");
  };
  return (
    <div className="effects">
      <div className="row">
        <button
          type="button"
          title="Switch camera"
          className="icon"
          onClick={() =>
            onFlip ? onFlip() : lens.flip().catch((e) => note(errorText(e)))
          }
        >
          <FlipHorizontal />
        </button>
        {(
          [
            ["Lighting", Lightbulb],
            ["Effects", Smile],
            ["Background", Photo],
          ] as const
        ).map(([name, Icon]) => (
          <button
            type="button"
            title={name}
            key={name}
            className="icon"
            aria-pressed={tab === name}
            onClick={() => toggle(name)}
          >
            <Icon />
          </button>
        ))}
        <button
          type="button"
          className="icon"
          title="Reset effects"
          onClick={() => {
            lens.set(natural);
            note("");
          }}
        >
          <RotateCcw />
        </button>
      </div>
      {tab && (
        <>
          <div className="effectList">
            {choices.map((name) =>
              name === "Photo" ? (
                <label className="pickPhoto" key={name}>
                  Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        void lens
                          .background(file)
                          .catch((e) => note(errorText(e)));
                    }}
                  />
                </label>
              ) : (
                <button
                  type="button"
                  key={name}
                  aria-pressed={options[field] === name}
                  onClick={() => lens.set({ [field]: name })}
                >
                  {name}
                </button>
              ),
            )}
          </div>
          {(tab === "Lighting"
            ? (["light", "contrast", "color", "mix"] as const)
            : (["mix"] as const)
          ).map((name) => (
            <label className="slider" key={name}>
              {
                {
                  light: "Brightness",
                  contrast: "Contrast",
                  color: "Saturation",
                  mix: "Intensity",
                }[name]
              }
              <input
                type="range"
                min={name === "mix" ? 0 : 40}
                max={name === "mix" ? 100 : 180}
                value={options[name]}
                onChange={(e) => lens.set({ [name]: Number(e.target.value) })}
              />
              {options[name]}%
            </label>
          ))}
          <button
            type="button"
            className="textButton"
            onClick={() => {
              lens.remember();
              note("Saved on this browser. Photo backgrounds stay temporary.");
            }}
          >
            Remember effects
          </button>
        </>
      )}
      <small role="status">
        {options.loading ? "Loading on-device effects…" : options.error || msg}
      </small>
    </div>
  );
}
export function Capture({
  owner,
  done,
}: {
  owner: string;
  done: (file?: File) => void;
}) {
  const [lens, show] = useState<Lens>();
  const [msg, note] = useState("");
  const [recording, set] = useState(false);
  const [delay, setDelay] = useState(0),
    [remaining, count] = useState(0),
    [grid, toggleGrid] = useState(false),
    [flash, light] = useState(false),
    [mirror, reflect] = useState(true);
  const [facing, front] = useState(true),
    [switching, wait] = useState(false);
  const pinch = useRef(0),
    zoom = useRef(1);
  const flip = async () => {
    if (!lens || switching || remaining) return;
    wait(true);
    note("");
    light(false);
    try {
      await lens.flip(true);
      front(lens.front);
      zoom.current = 1;
    } catch (e) {
      note(errorText(e));
    } finally {
      wait(false);
    }
  };
  function snap() {
    if (!lens || !live.current) return;
    lens.canvas.toBlob(
      (blob) => {
        if (blob && live.current)
          done(new File([blob], "Cecilia.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.94,
    );
  }
  async function capture() {
    if (remaining) return;
    for (let i = delay; i > 0 && live.current; i--) {
      count(i);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!live.current) return;
    count(0);
    if (facing && flash) {
      count(-1);
      await new Promise((r) => setTimeout(r, 250));
      if (live.current) count(0);
    }
    snap();
  }
  const preview = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const live = useRef(true);
  useEffect(() => {
    let active = true,
      source: Lens | undefined;
    live.current = true;
    void navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode:
            localStorage.getItem("cameraFacing:" + owner) === "environment"
              ? "environment"
              : "user",
          width: { ideal: 960 },
          height: { ideal: 720 },
        },
      })
      .then(async (stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        source = new Lens(stream, owner);
        front(source.front);
        const output = await source.start();
        if (active && preview.current) {
          preview.current.srcObject = output;
          show(source);
        }
      })
      .catch(() => {
        source?.close();
        note("Check camera permissions or attach a saved photo.");
      });
    return () => {
      active = false;
      live.current = false;
      source?.close();
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, [owner]);
  async function video() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    if (!lens) return;
    let mic: MediaStream | undefined;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current) {
        mic.getTracks().forEach((t) => t.stop());
        return;
      }
      const stream = lens.canvas.captureStream(20);
      stream.addTrack(mic.getAudioTracks()[0]);
      const writer = new MediaRecorder(stream, { videoBitsPerSecond: 1100000 });
      recorder.current = writer;
      const parts: Blob[] = [];
      writer.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      const timer = setTimeout(() => {
        if (writer.state === "recording") writer.stop();
      }, 50000);
      writer.onstop = () => {
        clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        const type = writer.mimeType.split(";")[0] || "video/webm";
        if (live.current) {
          set(false);
          done(new File(parts, "Cecilia." + type.split("/")[1], { type }));
        }
      };
      writer.start();
      set(true);
    } catch {
      mic?.getTracks().forEach((t) => t.stop());
      note("Allow microphone access to record video.");
    }
  }
  return (
    <Dialog title="Camera" close={() => done()}>
      <div
        className={
          "captureViewport" +
          (grid ? " gridOn" : "") +
          (remaining === -1 ? " flashOn" : "")
        }
        onDoubleClick={flip}
        onTouchStart={(e) => {
          const [a, b] = Array.from(e.touches);
          if (a && b)
            pinch.current = Math.hypot(
              a.clientX - b.clientX,
              a.clientY - b.clientY,
            );
        }}
        onTouchMove={(e) => {
          const [a, b] = Array.from(e.touches);
          if (lens && a && b && pinch.current) {
            const n = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
            zoom.current = Math.max(
              1,
              Math.min(8, (zoom.current * n) / pinch.current),
            );
            pinch.current = n;
            void lens.hardware("zoom", zoom.current).catch(() => {});
          }
        }}
      >
        <video
          style={{ transform: mirror && facing ? "scaleX(-1)" : "none" }}
          ref={preview}
          autoPlay
          muted
          playsInline
          className="cameraPreview"
        />
        {remaining > 0 && <b>{remaining}</b>}
        {switching && <b>Switching…</b>}
      </div>
      {lens && (
        <>
          <div className="row cameraTools">
            <button aria-pressed={grid} onClick={() => toggleGrid(!grid)}>
              Grid
            </button>
            <button
              disabled={!!remaining || recording}
              onClick={() => setDelay(delay === 0 ? 3 : delay === 3 ? 10 : 0)}
            >
              Timer {delay ? delay + "s" : "off"}
            </button>
            <button
              aria-pressed={flash}
              onClick={async () => {
                try {
                  if (!facing) await lens.hardware("torch", !flash);
                  light(!flash);
                } catch (e) {
                  note(errorText(e));
                }
              }}
            >
              {facing ? "Selfie light" : "Flash"}
            </button>
            {facing && (
              <button aria-pressed={mirror} onClick={() => reflect(!mirror)}>
                Mirror
              </button>
            )}
          </div>
          <Effects lens={lens} onFlip={flip} />
        </>
      )}
      <div className="row captureActions">
        {!recording && (
          <button
            type="button"
            className="primary"
            disabled={!lens || !!remaining || switching}
            onClick={capture}
          >
            <Camera />
            Take photo
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={!lens || !!remaining || switching}
          onClick={video}
        >
          {recording ? (
            <>
              <Square />
              Stop recording
            </>
          ) : (
            <>
              <Video />
              Record video
            </>
          )}
        </button>
      </div>
      <small>
        {msg ||
          (recording
            ? "Recording · up to 50 seconds"
            : "Preview and adjust before sharing.")}
      </small>
    </Dialog>
  );
}
