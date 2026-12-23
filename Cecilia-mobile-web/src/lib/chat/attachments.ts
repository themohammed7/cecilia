import { allowedMedia, maxFile, type Content } from "./types";
export const documentExtensions = [
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "txt",
  "csv",
  "rtf",
  "odt",
  "ods",
  "odp",
  "zip",
  "vcf",
  "ics",
  "md",
  "epub",
  "json",
];
export const documentType = "application/octet-stream";
const mimeByExtension: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  png: "image/png",
  avif: "image/avif",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  wav: "audio/wav",
};
export const mediaTypes = Array.from(
  new Set(Object.values(mimeByExtension)),
).join(",");
export function extension(name: string) {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}
export function sizeLabel(size: number) {
  return size >= 1048576
    ? (size / 1048576).toFixed(1) + " MB"
    : Math.max(1, Math.ceil(size / 1024)) + " KB";
}
const clean = (name: string) =>
  name.replace(/[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "_").trim();
export function normalizeAttachment(raw: File, sticker = false) {
  if (!raw.size || raw.size > maxFile)
    throw Error("Choose a non-empty file up to 12 MB.");
  let name = clean(raw.name || "attachment");
  let ext = extension(name);
  const declared = raw.type.toLowerCase().split(";")[0];
  const media = allowedMedia.test(declared)
    ? declared
    : Object.hasOwn(mimeByExtension, ext)
      ? mimeByExtension[ext]
      : undefined;
  let type = media ?? documentType;
  if (media) {
    if (
      !Object.hasOwn(mimeByExtension, ext) ||
      mimeByExtension[ext] !== media
    ) {
      const suffix =
        Object.keys(mimeByExtension).find(
          (k) => mimeByExtension[k] === media,
        ) ?? media.split("/")[1];
      name += "." + suffix;
    }
  } else {
    if (!ext && declared === "application/pdf") {
      name += ".pdf";
      ext = "pdf";
    }
    if (!documentExtensions.includes(ext))
      throw Error("Choose a supported photo, GIF, audio, video or document.");
    type = documentType;
  }
  if (sticker && !type.startsWith("image/"))
    throw Error("Use a photo, GIF or WebP sticker.");
  if (name.length > 220) name = name.slice(0, 195) + "." + extension(name);
  return new File([raw], name, { type });
}
export function validAttachment(file: NonNullable<Content["file"]>) {
  return (
    typeof file.name === "string" &&
    !!file.name &&
    clean(file.name) === file.name &&
    file.name.length <= 255 &&
    typeof file.type === "string" &&
    Number.isSafeInteger(file.size) &&
    file.size > 0 &&
    file.size <= maxFile &&
    (!file.sticker ||
      (file.sticker === true && file.type.startsWith("image/"))) &&
    (allowedMedia.test(file.type) ||
      (file.type === documentType &&
        documentExtensions.includes(extension(file.name))))
  );
}
