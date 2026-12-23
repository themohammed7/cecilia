export const photoTypes =
  "image/jpeg,image/png,image/webp,image/avif,image/gif";
// Render a small oriented copy. This keeps the original and its EXIF data off the server.
export async function preparePhoto(file: Blob, avatar = false) {
  if (
    !photoTypes.split(",").includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error("Choose a JPEG, PNG, WebP, AVIF or GIF up to 16 MB.");
  const image = await createImageBitmap(file).catch(() => {
    throw Error("Can't open this photo. Try another one.");
  });
  try {
    const { width: w, height: h } = image;
    const sw = avatar ? Math.min(w, h) : w;
    const sh = avatar ? sw : h;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw Error("Your browser could not resize this photo.");
    const scale = Math.min(1, (avatar ? 360 : 1680) / Math.max(sw, sh));
    for (const ratio of [1, 0.8, 0.6, 0.4]) {
      canvas.width = Math.max(1, Math.round(sw * scale * ratio));
      canvas.height = Math.max(1, Math.round(sh * scale * ratio));
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#e5e7ef";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(
        image,
        (w - sw) / 2,
        (h - sh) / 2,
        sw,
        sh,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const data = canvas.toDataURL("image/jpeg", ratio === 1 ? 0.87 : 0.77);
      if (
        data.startsWith("data:image/jpeg;base64,") &&
        data.length < (avatar ? 130000 : 1300000)
      )
        return data;
    }
    throw Error("Choose a smaller image.");
  } finally {
    image.close();
  }
}
