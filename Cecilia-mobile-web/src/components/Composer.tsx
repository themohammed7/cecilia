import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Mic,
  Camera,
  FileText,
  Images,
  Music,
  Sticker,
  FileImage,
  Paperclip,
  SendHorizontal,
  ScanFace,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { errorText, type Contact } from "@/lib/chat/types";
import {
  documentExtensions,
  mediaTypes,
  normalizeAttachment,
  sizeLabel,
} from "@/lib/chat/attachments";
import { Markup } from "./Markup";
import { Capture } from "./Capture";
import { preparePhoto } from "@/lib/chat/photos";
import type { Room, Message } from "@/lib/chat/room";

const tools = [
  { name: "Direct transfer", icon: Paperclip, accept: "*/*" },
  { name: "Gallery", icon: Images, accept: "image/*,video/*" },
  { name: "Camera", icon: Camera, accept: "image/*" },
  {
    name: "Document",
    icon: FileText,
    accept: ["application/pdf", ...documentExtensions.map((e) => "." + e)].join(
      ",",
    ),
  },
  { name: "Audio", icon: Music, accept: "audio/*" },
  { name: "GIF", icon: FileImage, accept: "image/gif,.gif" },
  {
    name: "Sticker",
    icon: Sticker,
    accept: "image/png,image/webp,image/gif,image/jpeg,image/avif",
  },
];

type Tray = "Attach";
function FilePreview({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (file.type.startsWith("video/"))
    return (
      <video
        ref={(el) => {
          ref.current = el;
        }}
        controls
        playsInline
        className="draftImage"
        aria-label="Video preview"
      />
    );
  if (!file.type.startsWith("image/")) return <Paperclip size={17} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Render the local attachment before sending.
    <img
      ref={(el) => {
        ref.current = el;
      }}
      alt="Attachment preview"
      className="draftImage"
    />
  );
}
export function Composer({
  peer,
  room,
  reply,
  clearReply,
}: {
  peer: Contact;
  room: Room;
  reply?: Message;
  clearReply: () => void;
}) {
  const draftKey = "draft:" + room.me.id + ":" + peer.id;
  const [text, setText] = useState(() => room.drafts.get(draftKey) ?? "");
  const [once, one] = useState(false);
  const [edit, adjust] = useState(false);
  const [camera, showCamera] = useState(false);
  const [extra, batch] = useState<File[]>([]);
  const [hd, quality] = useState(
    () => !localStorage.getItem("lite:" + room.me.id),
  );
  useEffect(() => {
    room.drafts.set(draftKey, text);
  }, [text, draftKey, room]);
  const [file, setFile] = useState<File>();
  const [sending, setSending] = useState(false);
  const [tray, open] = useState<Tray | null>(null);
  const [sticker, asSticker] = useState(false);
  const fileMode = useRef("");
  const show = (next: Tray) => open((v) => (v === next ? null : next));
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const live = useRef(false);
  useEffect(() => {
    live.current = true;
    if (field.current)
      field.current.textContent = room.drafts.get(draftKey) ?? "";
    return () => {
      live.current = false;
      finish(true);
    };
  }, [room, draftKey]);
  function select(f?: File, isSticker = false) {
    if (!f || sending || !live.current) return;
    if (f.size > 12 * 1024 * 1024) {
      open(null);
      if (
        !window.confirm(
          "Send this large file directly to @" +
            peer.handle +
            "? You both need to stay online. This can reveal network addresses to one another.",
        )
      )
        return;
      void room.direct.start(peer, f).catch((e) => room.notify(errorText(e)));
      return;
    }
    try {
      const incoming = normalizeAttachment(f, isSticker);
      one(false);
      batch([]);
      setFile(incoming);
      asSticker(isSticker);
      open(null);
    } catch (e) {
      room.notify(errorText(e));
    }
  }
  function choose(name: string) {
    if (name === "Camera" && room.calls.current)
      return room.notify("Use Gallery during a call.");
    if (name === "Camera") {
      open(null);
      showCamera(true);
      return;
    }
    const input = picker.current!,
      tool = tools.find((t) => t.name === name)!;
    input.accept = tool.accept;
    input.multiple = name === "Gallery";
    fileMode.current = name;
    input.click();
  }
  function syncText() {
    const el = field.current;
    if (!el) return;
    const next = el.innerText.replace(/\r/g, "");
    if (next.length > 4000) {
      room.notify("Use 4,000 characters or fewer.");
    }
    setText(next);
    if (next.trim()) room.typing(peer);
    if (!el.textContent && el.innerHTML === "<br>") el.textContent = "";
  }
  function insert(chars: string) {
    const el = field.current;
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    if (!selection) return;
    const range = selection.rangeCount
      ? selection.getRangeAt(0)
      : document.createRange();
    if (!el.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(el);
      range.collapse(false);
    }
    range.deleteContents();
    const node = document.createTextNode(chars);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    syncText();
  }
  function transfer(data: DataTransfer | null) {
    const f =
      data?.files?.[0] ??
      Array.from(data?.items ?? [])
        .find((i) => i.kind === "file")
        ?.getAsFile();
    if (!f) {
      const html = data?.getData("text/html");
      if (html) {
        const match = html.match(
          /<img\b[^>]*?\bsrc=["']((?:blob:|data:image\/)[^"']+)["']/i,
        );
        if (match) {
          void keyboardImage(match[1]);
          return true;
        }
      }
      return false;
    }
    select(f, f.type === "image/webp" || /sticker/i.test(f.name));
    return true;
  }
  async function keyboardImage(src: string) {
    if (!(
      src.startsWith("blob:" + location.origin + "/") ||
      /^data:image\/(png|gif|webp|jpeg|avif);base64,/i.test(src)
    ))
      return;
    try {
      if (src.startsWith("data:") && src.length > 17 * 1024 * 1024)
        throw Error();
      const blob = src.startsWith("data:")
        ? new Blob(
            [Uint8Array.from(atob(src.split(",")[1]), (c) => c.charCodeAt(0))],
            { type: src.slice(5, src.indexOf(";")) },
          )
        : await (await fetch(src)).blob();
      if (!blob.type.startsWith("image/")) throw Error();
      select(
        new File([blob], "Keyboard", { type: blob.type }),
        blob.type === "image/webp",
      );
    } catch {
      room.notify("Use the paperclip to attach that image.");
    }
  }
  // Some Android keyboards deliver a file as an input event instead of a paste.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    function before(event: InputEvent) {
      if (transfer(event.dataTransfer)) {
        event.preventDefault();
        return;
      }
      if (event.inputType === "insertFromPaste" && event.dataTransfer) {
        event.preventDefault();
        insert(event.dataTransfer.getData("text/plain"));
      }
    }
    el.addEventListener("beforeinput", before);
    return () => el.removeEventListener("beforeinput", before);
  });
  async function send(e: FormEvent) {
    e.preventDefault();
    if (sending || recording || (!text.trim() && !file)) return;
    if (text.length > 4000)
      return room.notify("Use 4,000 characters or fewer.");
    // Keep the same editable node and focus while the request is pending.
    const box = field.current;
    if (box) {
      box.textContent = "";
      box.focus({ preventScroll: true });
    }
    setText("");
    room.drafts.delete(draftKey);
    let firstSent = false;
    setSending(true);
    open(null);
    try {
      const items = [file, ...extra];
      if (file) room.typing(peer, "sending");
      for (const [i, raw] of items.entries()) {
        let sendFile = raw;
        if (
          raw &&
          !hd &&
          !sticker &&
          /^image\/(jpeg|png)$/.test(raw.type) &&
          raw.size > 300000
        ) {
          const src = await preparePhoto(raw, false);
          const blob = await (await fetch(src)).blob();
          if (blob.size < raw.size)
            sendFile = new File(
              [blob],
              raw.name.replace(/\.[^.]+$/, "") + ".jpg",
              { type: blob.type },
            );
        }
        await room.post(
          peer,
          {
            text: i ? "" : text.trim(),
            reply: i ? undefined : reply?.id,
            once: !!sendFile && once,
            file: sendFile
              ? {
                  name: sendFile.name,
                  type: sendFile.type,
                  size: sendFile.size,
                  sticker: sticker || undefined,
                }
              : undefined,
          },
          "chat",
          sendFile,
        );
        if (i === 0) {
          firstSent = true;
          clearReply();
        }
        setFile(items[i + 1]);
        batch(items.slice(i + 2).filter((f): f is File => !!f));
      }
      one(false);
    } catch (e) {
      if (!firstSent && text) {
        const restored = [
          text,
          field.current?.innerText || room.drafts.get(draftKey),
        ]
          .filter(Boolean)
          .join("\n");
        room.drafts.set(draftKey, restored);
        if (field.current) {
          field.current.textContent = restored;
          setText(restored);
        }
      }
      room.notify(errorText(e));
    } finally {
      setSending(false);
    }
  }
  function finish(discard = false) {
    const r = recorder.current;
    if (!r) return;
    if (discard) r.ondataavailable = null;
    if (r.state !== "inactive") r.stop();
    r.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    setRecording(false);
  }
  async function record() {
    let stream: MediaStream | undefined;
    try {
      if (room.calls.current)
        return room.notify("Finish your call before recording a voice note.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current || recorder.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = (recorder.current = new MediaRecorder(stream));
      r.ondataavailable = (e) => {
        const type = e.data.type.split(";")[0];
        if (live.current)
          select(
            new File(
              [e.data],
              "Voice note." +
                (type === "audio/mp4" ? "m4a" : type.split("/")[1]),
              { type },
            ),
          );
      };
      r.start();
      room.typing(peer, "recording");
      const indicator = setInterval(() => room.typing(peer, "recording"), 3500);
      r.addEventListener("stop", () => clearInterval(indicator));
      setRecording(true);
      open(null);
      const timeout = setTimeout(() => {
        if (recorder.current === r) finish();
      }, 120000);
      r.onstop = () => clearTimeout(timeout);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      room.notify("Allow microphone access to record a voice note.");
    }
  }
  if (recording)
    return (
      <div className="composer row">
        <button
          className="icon danger"
          title="Discard recording"
          onClick={() => finish(true)}
        >
          <Trash2 />
        </button>
        <p className="grow">Recording voice note…</p>
        <button
          className="send"
          title="Stop recording"
          data-close-on-back="recording"
          onClick={() => finish()}
        >
          <Square size={18} />
        </button>
      </div>
    );
  return (
    <>
      {edit && file && (
        <Markup
          file={file}
          done={(f) => {
            adjust(false);
            if (f) {
              if (f.size > 12 * 1024 * 1024) {
                room.notify("Edited photo is over 12 MB.");
                return;
              }
              setFile(f);
            }
          }}
        />
      )}
      {camera && (
        <Capture
          owner={room.me.id}
          done={(f) => {
            showCamera(false);
            select(f);
          }}
        />
      )}
      <form
        className="composer"
        onSubmit={send}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          transfer(e.dataTransfer);
        }}
      >
        {reply && (
          <div className="attachment row">
            <div className="truncate grow">
              <strong>
                Replying to{" "}
                {reply.sender === room.me.id ? "yourself" : peer.name}
              </strong>
              <small className="truncate">
                {reply.content.text || reply.content.file?.name}
              </small>
            </div>
            <button
              type="button"
              className="icon"
              title="Cancel reply"
              data-close-on-back="reply"
              onClick={clearReply}
            >
              <X />
            </button>
          </div>
        )}
        {file && (
          <div className="attachment row">
            {/^image\/(jpeg|png|avif)$/.test(file.type) ? (
              <button
                type="button"
                disabled={sending}
                title="Edit photo"
                className="draftEditor"
                onClick={() => adjust(true)}
              >
                <FilePreview file={file} />
                <span>Edit</span>
              </button>
            ) : (
              <FilePreview file={file} />
            )}
            <div className="truncate grow">
              <strong>{sticker ? "Sticker" : file.name}</strong>
              <small>
                {sizeLabel(file.size)}
                {extra.length ? " + " + extra.length + " more" : ""}
              </small>
            </div>
            {file.type.startsWith("image/") && !extra.length && !once && (
              <button
                type="button"
                className="textButton"
                aria-pressed={sticker}
                disabled={sending}
                onClick={() => asSticker(!sticker)}
              >
                {sticker ? "Send as image" : "Send as sticker"}
              </button>
            )}
            <button
              className="icon"
              title="Remove attachment"
              data-close-on-back="attachment"
              disabled={sending}
              type="button"
              onClick={() => {
                setFile(undefined);
                batch([]);
                one(false);
              }}
            >
              <X />
            </button>
          </div>
        )}
        {file && !sticker && /^(image|video)\//.test(file.type) && (
          <div className="row mediaChoices">
            <label className="check">
              <input
                type="checkbox"
                checked={once}
                onChange={(e) => one(e.target.checked)}
              />
              View once
            </label>
            {/image\/(jpeg|png)/.test(file.type) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={hd}
                  onChange={(e) => quality(e.target.checked)}
                />
                HD original
              </label>
            )}
          </div>
        )}
        {tray && (
          <section className="shareTray">
            <header>
              <strong>Share from device</strong>
              <button
                type="button"
                className="icon"
                title="Close picker"
                data-close-on-back="picker"
                onClick={() => open(null)}
              >
                <X />
              </button>
            </header>
            <div className="fileChoices">
              {tools.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => choose(t.name)}
                >
                  <t.icon size={22} />
                  {t.name}
                </button>
              ))}
            </div>
            <small>
              Chat files up to 12 MB · Use Direct transfer for larger files
            </small>
          </section>
        )}
        <div className="row">
          <input
            hidden
            ref={picker}
            type="file"
            aria-label="Attachment"
            accept={mediaTypes}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (
                files.length === 1 &&
                (fileMode.current === "Direct transfer" ||
                  files[0].size > 12 * 1024 * 1024)
              ) {
                if (
                  !window.confirm(
                    "Offer " +
                      files[0].name +
                      " directly to @" +
                      peer.handle +
                      "? You must both keep Cecilia open. Your network addresses may be visible to each other.",
                  )
                ) {
                  fileMode.current = "";
                  e.target.value = "";
                  return;
                }
                fileMode.current = "";
                e.target.value = "";
                open(null);
                void room.direct
                  .start(peer, files[0])
                  .catch((err) => room.notify(errorText(err)));
                return;
              }
              try {
                if (files.length > 10)
                  throw Error("Choose up to 10 files together.");
                const validated = files.map((f) =>
                  normalizeAttachment(f, fileMode.current === "Sticker"),
                );
                select(validated[0], fileMode.current === "Sticker");
                batch(validated.slice(1));
              } catch (err) {
                room.notify(errorText(err));
              }
              fileMode.current = "";
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="icon"
            title="Attach files"
            aria-expanded={tray === "Attach"}
            disabled={sending}
            onClick={() => show("Attach")}
          >
            <Paperclip />
          </button>
          <button
            type="button"
            className="icon"
            title="Camera and effects"
            onClick={() =>
              room.calls.current
                ? room.notify(
                    "Use the call camera or share from Gallery during a call.",
                  )
                : choose("Camera")
            }
            disabled={sending}
          >
            <ScanFace />
          </button>
          <div
            ref={field}
            className="messageInput"
            role="textbox"
            aria-label="Message"
            aria-multiline="true"
            data-placeholder={file ? "Add a caption" : "Message"}
            contentEditable={true}
            suppressContentEditableWarning
            onPaste={(e) => {
              e.preventDefault();
              if (!transfer(e.clipboardData))
                insert(e.clipboardData.getData("text/plain"));
            }}
            onInput={(e) => {
              const data = (e.nativeEvent as InputEvent).dataTransfer;
              const handled = data ? transfer(data) : false;
              for (const img of e.currentTarget.querySelectorAll("img")) {
                if (!handled) void keyboardImage(img.src);
                img.remove();
              }
              syncText();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") open(null);
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                e.currentTarget.closest("form")?.requestSubmit();
              }
            }}
          />
          {!text.trim() && !file && !sending ? (
            <button
              type="button"
              className="send"
              title="Record voice note"
              onClick={record}
            >
              <Mic />
            </button>
          ) : (
            <button
              className="send"
              title="Send message"
              onPointerDown={(e) => {
                if (document.activeElement === field.current)
                  e.preventDefault();
              }}
              disabled={sending}
            >
              <SendHorizontal />
            </button>
          )}
        </div>
        {sending && (
          <small className="sr-only" role="status">
            Encrypting and sending…
          </small>
        )}
      </form>
    </>
  );
}
