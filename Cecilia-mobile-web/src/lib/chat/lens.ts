import type {
  FaceLandmarker,
  ImageSegmenter,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";
export const filters = [
  "Natural",
  "Low light",
  "Glow",
  "Warm",
  "Cool",
  "Cinema",
  "Vintage",
  "Mono",
];
export const masks = [
  "None",
  "Smooth",
  "Blush",
  "Glasses",
  "Cat",
  "Puppy",
  "Flowers",
  "Hearts",
  "Butterflies",
  "Lightning",
  "Big eyes",
];
export const backgrounds = ["Off", "Blur", "Midnight", "Sunrise", "Photo"];
export const natural = {
  filter: "Natural",
  light: 100,
  contrast: 100,
  color: 100,
  mix: 60,
  mask: "None",
  back: "Off",
};
type Options = typeof natural;
let runtime: ReturnType<typeof bootstrap> | undefined;
async function bootstrap() {
  const vision = await import("@mediapipe/tasks-vision");
  const files = await vision.FilesetResolver.forVisionTasks("/vision");
  return { vision, files };
}
const makeCanvas = (width: number, height: number) =>
  Object.assign(document.createElement("canvas"), { width, height });
export class Lens {
  readonly canvas = makeCanvas(640, 480);
  private video = document.createElement("video");
  private source: MediaStream;
  private output?: MediaStream;
  private draw = this.canvas.getContext("2d", { alpha: false })!;
  private matte = makeCanvas(1, 1);
  private cut = makeCanvas(640, 480);
  private lightMeter = makeCanvas(1, 1).getContext("2d", {
    willReadFrequently: true,
  })!;
  private face?: FaceLandmarker;
  private segment?: ImageSegmenter;
  private photo?: ImageBitmap;
  private points?: NormalizedLandmark[];
  private lastScan = 0;
  private lastFrame = 0;
  private frame = 0;
  private ended = false;
  private facing = "user";
  private switching = false;
  get front() {
    return this.facing === "user";
  }
  get track() {
    return this.source.getVideoTracks()[0];
  }
  async hardware(field: "torch" | "zoom", value: number | boolean) {
    const track = this.track;
    const cap = track?.getCapabilities?.() as
      { zoom?: { min: number; max: number }; torch?: boolean } | undefined;
    if (!cap?.[field])
      throw Error(
        field === "torch"
          ? "Flash unavailable on this lens."
          : "Zoom unavailable on this lens.",
      );
    if (field === "zoom" && cap.zoom)
      value = Math.min(cap.zoom.max, Math.max(cap.zoom.min, Number(value)));
    await track.applyConstraints({
      advanced: [{ [field]: value } as MediaTrackConstraintSet],
    });
  }
  private creating = false;
  private error = "";
  private lite: boolean;
  private gain = 1;
  private observer?: () => void;
  private options: Options = { ...natural };
  private cached = { ...natural, loading: false, error: "" };
  constructor(
    stream: MediaStream,
    private owner: string,
  ) {
    this.source = stream;
    this.lite = !!localStorage.getItem("lite:" + owner);
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    const track = stream.getVideoTracks()[0];
    this.facing = track.getSettings().facingMode || "user";
    const { width = 640, height = 480 } = track.getSettings();
    const ratio = Math.min(
      1,
      (this.lite ? 400 : 720) / Math.max(width, height),
    );
    this.cut.width = this.canvas.width = Math.round((width * ratio) / 2) * 2;
    this.cut.height = this.canvas.height = Math.round((height * ratio) / 2) * 2;
    try {
      const settings = JSON.parse(
        localStorage.getItem("lens:" + owner) || "null",
      );
      if (
        settings &&
        filters.includes(settings.filter) &&
        masks.includes(settings.mask) &&
        backgrounds.includes(settings.back)
      )
        this.options = { ...natural, ...settings };
    } catch {}
    this.publish();
  }
  private publish() {
    this.cached = {
      ...this.options,
      loading: this.creating,
      error: this.error,
    };
    this.observer?.();
  }
  read = () => this.cached;
  listen = (fn: () => void) => {
    this.observer = fn;
    return () => {
      this.observer = undefined;
    };
  };
  set(next: Partial<Options>) {
    this.options = { ...this.options, ...next };
    this.error = "";
    this.publish();
    void this.load();
  }
  remember() {
    localStorage.setItem(
      "lens:" + this.owner,
      JSON.stringify({
        ...this.options,
        back: this.options.back === "Photo" ? "Off" : this.options.back,
      }),
    );
  }
  async background(file: File) {
    if (
      !/^image\/(jpeg|png|webp|avif)$/.test(file.type) ||
      file.size > 12582912
    )
      throw Error("Choose a photo up to 12 MB.");
    const bitmap = await createImageBitmap(file);
    if (this.ended) {
      bitmap.close();
      return;
    }
    this.photo?.close();
    this.photo = bitmap;
    this.set({ back: "Photo" });
  }
  private async load() {
    if (
      this.creating ||
      this.ended ||
      ((this.options.mask === "None" || this.face) &&
        (this.options.back === "Off" || this.segment))
    )
      return;
    this.creating = true;
    this.publish();
    try {
      const { vision, files } = await (runtime ??= bootstrap());
      if (this.ended) return;
      if (this.options.mask !== "None" && !this.face) {
        const face = await vision.FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: "/vision/face.task" },
          runningMode: "VIDEO",
          numFaces: 1,
        });
        if (this.ended) {
          face.close();
          return;
        }
        this.face = face;
      }
      if (this.options.back !== "Off" && !this.segment) {
        const segment = await vision.ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: "/vision/selfie.tflite" },
          runningMode: "VIDEO",
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
        if (this.ended) {
          segment.close();
          return;
        }
        this.segment = segment;
      }
    } catch {
      this.error = "Tracking unavailable. Reset effects to show the camera.";
      this.options.mask = "None";
      if (this.options.back !== "Off") this.options.back = "Midnight";
    } finally {
      this.creating = false;
      this.publish();
    }
  }
  async start() {
    await this.video.play();
    if (this.ended) throw Error("Camera closed.");
    void this.load();
    this.render(performance.now());
    this.output = this.canvas.captureStream(this.lite ? 14 : 24);
    for (const t of this.source.getAudioTracks()) this.output.addTrack(t);
    return this.output;
  }
  mute(off: boolean) {
    this.source.getVideoTracks().forEach((t) => (t.enabled = !off));
  }
  async flip(remember = false) {
    if (this.ended || this.switching) return;
    this.switching = true;
    const current = this.track,
      previous = current?.getSettings();
    const before = this.facing,
      next = this.front ? "environment" : "user",
      enabled = current?.enabled ?? true;
    const acquire = async (
      constraint: MediaTrackConstraints,
      facing: string,
    ) => {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 720 }, ...constraint },
      });
      const replacement = stream.getVideoTracks()[0];
      if (this.ended) {
        replacement.stop();
        return;
      }
      const nextSettings = replacement.getSettings();
      if (
        facing !== before &&
        previous?.deviceId &&
        nextSettings.deviceId === previous.deviceId &&
        nextSettings.facingMode !== next
      ) {
        replacement.stop();
        throw Error("Same camera");
      }
      replacement.enabled = enabled;
      this.source.addTrack(replacement);
      this.facing = nextSettings.facingMode || facing;
      this.video.srcObject = this.source;
      this.points = undefined;
      this.matte.width = 1;
      try {
        await this.video.play();
      } catch (e) {
        replacement.stop();
        this.source.removeTrack(replacement);
        throw e;
      }
    };
    try {
      // Some mobile camera stacks allow one hardware camera at a time.
      // Keep audio and the output canvas track intact during a switch.
      if (current) {
        current.stop();
        this.source.removeTrack(current);
      }
      try {
        await acquire({ facingMode: { exact: next } }, next);
      } catch {
        if (this.ended) return;
        const cameras = (
          await navigator.mediaDevices.enumerateDevices().catch(() => [])
        ).filter(
          (x) =>
            x.kind === "videoinput" &&
            x.deviceId &&
            x.deviceId !== previous?.deviceId,
        );
        const wanted =
          cameras.find((d) =>
            (next === "environment"
              ? /back|rear|environment/i
              : /front|user|face/i
            ).test(d.label),
          ) || cameras[0];
        if (!wanted) throw Error("No other camera found");
        await acquire({ deviceId: { exact: wanted.deviceId } }, next);
      }
      if (remember && !this.ended)
        localStorage.setItem("cameraFacing:" + this.owner, this.facing);
    } catch {
      if (!this.ended && !this.track)
        await acquire({ facingMode: before }, before);
      throw Error(
        "Could not switch cameras. The original camera was restored.",
      );
    } finally {
      this.switching = false;
      this.publish();
    }
  }
  close() {
    this.ended = true;
    cancelAnimationFrame(this.frame);
    this.video.pause();
    this.video.srcObject = null;
    this.output?.getTracks().forEach((t) => t.stop());
    this.source.getTracks().forEach((t) => t.stop());
    this.face?.close();
    this.segment?.close();
    this.photo?.close();
  }
  private scan(time: number) {
    if (this.options.mask !== "None" && this.face)
      this.points = this.face.detectForVideo(this.video, time).faceLandmarks[0];
    if (this.options.back !== "Off" && this.segment) {
      this.segment.segmentForVideo(this.video, time, (result) => {
        const mask = result.confidenceMasks?.[0];
        if (!mask) return;
        const { width, height } = mask;
        if (this.matte.width !== width || this.matte.height !== height) {
          this.matte.width = width;
          this.matte.height = height;
        }
        const ctx = this.matte.getContext("2d")!;
        const mat = ctx.createImageData(width, height),
          values = mask.getAsFloat32Array();
        for (let i = 0; i < values.length; i++)
          mat.data[i * 4 + 3] = (values[i] - 0.2) * 420;
        ctx.putImageData(mat, 0, 0);
      });
    }
    if (this.options.filter === "Low light") {
      this.lightMeter.drawImage(this.video, 0, 0, 1, 1);
      const [r, g, b] = this.lightMeter.getImageData(0, 0, 1, 1).data;
      this.gain =
        0.7 * this.gain +
        0.3 * Math.max(1, Math.min(2.2, 370 / (r + g + b + 1)));
    }
  }
  private render = (time: number) => {
    if (this.ended) return;
    this.frame = requestAnimationFrame(this.render);
    if (
      this.video.readyState < 2 ||
      time - this.lastFrame < (this.lite ? 67 : 38)
    )
      return;
    this.lastFrame = time;
    const ctx = this.draw,
      { width: w, height: h } = this.canvas,
      o = this.options;
    if (
      o.filter === "Natural" &&
      o.mask === "None" &&
      o.back === "Off" &&
      o.light === 100 &&
      o.contrast === 100 &&
      o.color === 100
    ) {
      ctx.drawImage(this.video, 0, 0, w, h);
      return;
    }
    if (time - this.lastScan > (this.lite ? 220 : 100)) {
      this.lastScan = time;
      try {
        this.scan(time);
      } catch {
        if (this.options.back !== "Off") {
          this.options.back = "Midnight";
          this.matte.width = 1;
          this.segment?.close();
          this.segment = undefined;
        }
        this.options.mask = "None";
        this.error = "Tracking paused. Reset effects to show the camera.";
        this.publish();
      }
    }
    const f = o.mix / 100;
    const effects: Record<string, string> = {
      "Low light": "brightness(" + (1 + (this.gain - 1) * f) + ")",
      Warm: "sepia(" + f * 0.5 + ") saturate(" + (1 + 0.2 * f) + ")",
      Cool: "sepia(" + f * 0.34 + ") hue-rotate(155deg)",
      Cinema:
        "contrast(" + (1 + 0.45 * f) + ") saturate(" + (1 - 0.45 * f) + ")",
      Vintage: "sepia(" + f * 0.7 + ")",
      Mono: "grayscale(" + f + ")",
      Glow:
        "brightness(" + (1 + f * 0.4) + ") contrast(" + (1 - 0.15 * f) + ")",
    };
    const filter =
      "brightness(" +
      o.light +
      "%) contrast(" +
      o.contrast +
      "%) saturate(" +
      o.color +
      "%) " +
      (effects[o.filter] ?? "");
    if (o.back !== "Off") {
      if (o.back === "Blur") {
        ctx.filter = "blur(" + (5 + 18 * f) + "px)";
        ctx.drawImage(this.video, -35, -35, w + 70, h + 70);
        ctx.filter = "none";
      } else if (o.back === "Photo" && this.photo)
        ctx.drawImage(this.photo, 0, 0, w, h);
      else {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, o.back === "Sunrise" ? "#ffb768" : "#193671");
        g.addColorStop(1, o.back === "Sunrise" ? "#ae406a" : "#100a30");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      if (this.matte.width < 2) return;
      const brush = this.cut.getContext("2d")!;
      brush.globalCompositeOperation = "source-over";
      brush.filter = filter;
      brush.drawImage(this.video, 0, 0, w, h);
      brush.filter = "none";
      brush.globalCompositeOperation = "destination-in";
      brush.drawImage(this.matte, 0, 0, w, h);
      ctx.drawImage(this.cut, 0, 0);
    } else {
      ctx.filter = filter;
      ctx.drawImage(this.video, 0, 0, w, h);
      ctx.filter = "none";
    }
    const points = this.points;
    if (!points || o.mask === "None") return;
    const left = points[33],
      right = points[263],
      nose = points[1],
      top = points[10];
    const dx = (right.x - left.x) * w,
      dy = (right.y - left.y) * h;
    const size = Math.hypot(dx, dy);
    if (size < 6) return;
    ctx.save();
    if (o.mask === "Smooth") {
      ctx.beginPath();
      ctx.ellipse(
        nose.x * w,
        nose.y * h - size * 0.17,
        size * 0.76,
        size,
        Math.atan2(dy, dx),
        0,
        Math.PI * 2,
      );
      ctx.clip();
      ctx.globalAlpha = 0.68 * f;
      ctx.filter = "blur(" + size * 0.022 + "px) brightness(1.08)";
      ctx.drawImage(this.canvas, 0, 0);
    } else if (o.mask === "Big eyes") {
      for (const i of [159, 386]) {
        const p = points[i],
          x = w * p.x,
          y = h * p.y,
          r = size * 0.18;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.translate(x, y);
        ctx.scale(1 + f * 0.55, 1 + f * 0.55);
        ctx.drawImage(this.canvas, -x, -y);
        ctx.restore();
      }
    } else if (o.mask === "Blush") {
      for (const i of [50, 280]) {
        const p = points[i],
          x = w * p.x,
          y = h * p.y;
        const shade = ctx.createRadialGradient(x, y, 0, x, y, size * 0.28);
        shade.addColorStop(0, "rgba(255,80,110," + f * 0.7 + ")");
        shade.addColorStop(1, "transparent");
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      ctx.translate(((left.x + right.x) * w) / 2, ((left.y + right.y) * h) / 2);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.scale(size, size);
      const icon = (s: string, x: number, y: number, k: number) => {
        ctx.font = "100px 'Segoe UI Emoji','Noto Color Emoji',sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(k / 100, k / 100);
        ctx.fillText(s, 0, 0);
        ctx.restore();
      };
      const crown = ((top.y - left.y) * h) / size;
      if (o.mask === "Glasses") icon("🕶️", 0, 0, 1.45);
      if (o.mask === "Cat" || o.mask === "Puppy") {
        for (const dir of [-1, 1]) {
          ctx.save();
          ctx.scale(dir, 1);
          ctx.fillStyle = o.mask === "Cat" ? "#f49eb7" : "#a56942";
          ctx.beginPath();
          if (o.mask === "Cat") {
            ctx.moveTo(0.13, crown + 0.18);
            ctx.lineTo(0.69, crown - 0.31);
            ctx.lineTo(0.66, crown + 0.3);
          } else
            ctx.ellipse(0.73, crown + 0.35, 0.21, 0.54, -0.21, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = o.mask === "Cat" ? "#fa93ae" : "#372220";
        ctx.beginPath();
        ctx.ellipse(0, 0.35, 0.13, 0.085, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const symbol: Record<string, string> = {
        Flowers: "🌸",
        Hearts: "💕",
        Butterflies: "🦋",
        Lightning: "⚡",
      };
      if (symbol[o.mask])
        for (let i = -2; i <= 2; i++)
          icon(
            symbol[o.mask],
            i * 0.32,
            crown +
              0.05 * i * i +
              (o.mask === "Flowers"
                ? 0
                : Math.sin(time / 300 + i) * 0.13 - 0.15),
            0.36,
          );
    }
    ctx.restore();
  };
}
