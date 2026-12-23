import { useEffect, useRef, useState } from "react";
import { RotateCw, Crop, Undo2 } from "lucide-react";
import { Dialog } from "./Shared";
type Stroke = { points: number[][]; ink: string };
export function Markup({
  file,
  done,
}: {
  file: File;
  done: (f?: File) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bitmap, load] = useState<ImageBitmap>();
  const [text, caption] = useState("");
  const [ink, paint] = useState("#ffc247");
  const [crop, square] = useState(false);
  const [angle, rotate] = useState(0);
  const [strokes, draw] = useState<Stroke[]>([]);
  const [failure, fail] = useState(false);
  useEffect(() => {
    let live = true,
      image: ImageBitmap;
    createImageBitmap(file, { resizeQuality: "high" })
      .then((value) => {
        if (!live) value.close();
        else {
          image = value;
          load(value);
        }
      })
      .catch(() => fail(true));
    return () => {
      live = false;
      image?.close();
    };
  }, [file]);
  useEffect(() => {
    const el = canvas.current;
    if (!bitmap || !el) return;
    const { width, height } = bitmap,
      side = Math.min(width, height);
    const w = crop ? side : width,
      h = crop ? side : height,
      k = Math.min(1, 1800 / Math.max(w, h));
    el.width = Math.round((angle % 2 ? h : w) * k);
    el.height = Math.round((angle % 2 ? w : h) * k);
    const ctx = el.getContext("2d")!;
    ctx.save();
    ctx.translate(el.width / 2, el.height / 2);
    ctx.rotate((angle * Math.PI) / 2);
    ctx.scale(k, k);
    ctx.drawImage(bitmap, -width / 2, -height / 2);
    ctx.restore();
    ctx.lineWidth = Math.max(2, Math.min(el.width, el.height) / 95);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of strokes) {
      ctx.strokeStyle = stroke.ink;
      ctx.beginPath();
      for (const [x, y] of stroke.points)
        ctx.lineTo(x * el.width, y * el.height);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.font = "bold " + Math.round(el.width / 14) + "px sans-serif";
    ctx.fillStyle = ink;
    ctx.shadowBlur = 7;
    ctx.shadowColor = "#111";
    ctx.fillText(text, el.width * 0.5, el.height * 0.88, el.width * 0.88);
  }, [angle, bitmap, crop, text, ink, strokes]);
  function add(e: React.PointerEvent<HTMLCanvasElement>, start = false) {
    const el = e.currentTarget;
    if (start) el.setPointerCapture(e.pointerId);
    if (!el.hasPointerCapture(e.pointerId)) return;
    const r = el.getBoundingClientRect();
    const point = [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height];
    draw((list) => {
      const last = list.at(-1);
      return start || !last
        ? [...list, { ink, points: [point] }]
        : [...list.slice(0, -1), { ...last, points: [...last.points, point] }];
    });
  }
  return (
    <Dialog title="Edit photo" close={() => done()}>
      <canvas
        className="markup"
        ref={canvas}
        onPointerDown={(e) => add(e, true)}
        onPointerMove={(e) => add(e)}
      />
      <small>
        {failure
          ? "Could not edit this photo."
          : "Draw on the photo. Rotating or cropping clears drawings."}
      </small>
      <div className="row">
        <button
          className="icon"
          title="Rotate"
          onClick={() => {
            rotate((angle + 1) % 4);
            draw([]);
          }}
        >
          <RotateCw />
        </button>
        <button
          className="icon"
          title="Square crop"
          aria-pressed={crop}
          onClick={() => {
            square(!crop);
            draw([]);
          }}
        >
          <Crop />
        </button>
        <button
          className="icon"
          title="Undo stroke"
          onClick={() => draw(strokes.slice(0, -1))}
        >
          <Undo2 />
        </button>
        <input
          aria-label="Drawing color"
          type="color"
          value={ink}
          onChange={(e) => paint(e.target.value)}
        />
      </div>
      <span className="field">
        <input
          placeholder="Text or emoji"
          maxLength={80}
          value={text}
          onChange={(e) => caption(e.target.value)}
        />
      </span>
      <button
        className="primary"
        disabled={!bitmap}
        onClick={() =>
          canvas.current?.toBlob(
            (blob) =>
              blob
                ? done(new File([blob], "Edited.png", { type: "image/png" }))
                : fail(true),
            "image/png",
          )
        }
      >
        Use edited photo
      </button>
    </Dialog>
  );
}
