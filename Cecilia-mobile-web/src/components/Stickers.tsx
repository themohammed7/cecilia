import { ImagePlus } from "lucide-react";

const stickers = [
  ["Love", "#ff8499", "heart", "smile"],
  ["Happy", "#ffca55", "happy", "laugh"],
  ["Cool", "#69dfcb", "shades", "smile"],
  ["Wow", "#baa5ff", "round", "wow"],
  ["Tears", "#84c7fc", "sad", "sad"],
  ["Wink", "#ffab76", "wink", "smile"],
  ["Sleepy", "#90b7ff", "closed", "wow"],
  ["Oops", "#f69ac6", "round", "sad"],
] as const;
type Mood = (typeof stickers)[number];
function art([name, fill, eyes, mouth]: Mood) {
  const ink = "#24203d";
  const eye = (x: number, side: number) => {
    const style = eyes === "wink" ? (side === 1 ? "open" : "happy") : eyes;
    if (style === "heart")
      return (
        '<path transform="translate(' +
        x +
        ' 54)" d="M0 10C-1 8-15 0-9-7Q-4-12 0-6Q6-12 10-6C14 0 4 8 0 10" fill="#c31f4e" stroke="none"/>'
      );
    if (style === "happy" || style === "closed" || style === "sad")
      return (
        '<path transform="translate(' +
        x +
        ' 56)" d="' +
        (style === "happy" ? "M-7 2Q0-10 7 2" : "M-7-2Q0 7 7-2") +
        '"/>'
      );
    return (
      '<ellipse cx="' +
      x +
      '" cy="55" rx="5" ry="7" fill="' +
      ink +
      '" stroke="none"/><circle cx="' +
      (x - 1) +
      '" cy="52" r="1.6" fill="#fff" stroke="none"/>'
    );
  };
  const face =
    eyes === "shades"
      ? '<path d="M32 50H96M34 50Q34 71 52 61L58 50M70 50L76 61Q94 71 94 50" fill="#24203d"/><path d="M41 54H48M76 54H83" stroke="#fff" stroke-width="2"/>'
      : eye(46, -1) + eye(82, 1);
  const lips =
    mouth === "wow"
      ? '<ellipse cx="64" cy="76" rx="7" ry="9" fill="#24203d"/>'
      : mouth === "laugh"
        ? '<path d="M49 70H79Q64 100 49 70" fill="#24203d"/><path d="M58 79Q64 87 70 79Q64 74 58 79" fill="#fe6d85" stroke="none"/>'
        : '<path d="' +
          (mouth === "smile" ? "M54 73Q64 85 74 73" : "M56 78Q64 68 72 78") +
          '"/>';
  const detail =
    name === "Tears"
      ? '<path d="M39 62C22 89 51 84 39 62M89 62C77 84 106 89 89 62" fill="#147dd6" stroke="white" stroke-width="2"/>'
      : name === "Sleepy"
        ? '<path d="M92 25H104L92 38H104M108 10H116L108 19H116"/>'
        : '<path d="M100 17L104 6M109 24L119 20"/>';
  const outline =
    "M20 63Q16 24 48 28L64 13L80 28Q112 24 108 63Q119 102 90 105Q79 105 65 102Q46 107 34 104Q11 101 20 63Z";
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="288" height="288" viewBox="0 0 128 128"><g fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="${outline}" stroke="white" stroke-width="12"/><path d="${outline}" fill="${fill}"/><path d="M26 87Q32 103 55 95M73 95Q90 102 101 90" stroke-opacity=".12" stroke-width="6"/><path d="M34 42Q37 37 44 37" stroke="white" stroke-opacity=".7" stroke-width="5"/><path d="M32 68H42M86 68H96" stroke="#f04878" stroke-opacity=".46" stroke-width="6"/>${face}${lips}${detail}</g></svg>`,
    )
  );
}
async function render(mood: Mood) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 288;
  const img = new Image();
  img.src = art(mood);
  await img.decode();
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  ctx.drawImage(img, 0, 0);
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!png) throw Error();
  return new File([png], mood[0] + ".png", { type: "image/png" });
}
export function Stickers({
  onChoose,
  onUpload,
  fail,
}: {
  onChoose: (f: File) => void;
  onUpload: () => void;
  fail: () => void;
}) {
  return (
    <div className="stickerTray">
      {stickers.map((m) => (
        <button
          key={m[0]}
          type="button"
          title={m[0] + " sticker"}
          onClick={() => void render(m).then(onChoose).catch(fail)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Local sticker tiles. */}
          <img alt={m[0]} src={art(m)} />
        </button>
      ))}
      <button type="button" className="importSticker" onClick={onUpload}>
        <ImagePlus size={19} />
        Choose a sticker from device
      </button>
    </div>
  );
}
