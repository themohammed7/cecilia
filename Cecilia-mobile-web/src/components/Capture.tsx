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
export function Effects({ lens }: { lens: Lens }) {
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
            lens.flip().catch(() => note("No other camera available."))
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
          facingMode: "user",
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
        const output = await source.start();
        if (active && preview.current) {
          preview.current.srcObject = output;
          show(source);
        }
      })
      .catch(() =>
        note("Allow camera access in Chrome or attach a saved photo."),
      );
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
      <video
        ref={preview}
        autoPlay
        muted
        playsInline
        className="cameraPreview"
      />
      {lens && <Effects lens={lens} />}
      <div className="row captureActions">
        {!recording && (
          <button
            type="button"
            className="primary"
            disabled={!lens}
            onClick={() =>
              lens?.canvas.toBlob(
                (blob) =>
                  blob &&
                  done(new File([blob], "Cecilia.jpg", { type: "image/jpeg" })),
                "image/jpeg",
                0.94,
              )
            }
          >
            <Camera />
            Take photo
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={!lens}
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
