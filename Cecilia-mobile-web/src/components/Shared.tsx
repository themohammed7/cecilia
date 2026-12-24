import { rpc } from "@/lib/chat/api";
import type { Person } from "@/lib/chat/types";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export function Avatar({
  person,
  preview,
}: {
  person: Person;
  preview?: string | null;
}) {
  const { id, name, photo } = person;
  const [picture, load] = useState<{ version: string; src: string }>();
  useEffect(() => {
    if (!photo || preview !== undefined) return;
    let active = true;
    rpc<string | null>("avatar", { peer: id })
      .then((data) => {
        if (active && data)
          load({
            version: photo,
            src: "data:image/jpeg;base64," + data.replace(/\s/g, ""),
          });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, photo, preview]);
  const src =
    preview !== undefined
      ? preview
      : photo && picture?.version === photo
        ? picture.src
        : null;
  if (src)
    return (
      <span className="avatar portrait">
        {/* eslint-disable-next-line @next/next/no-img-element -- Contact-only JPEG data. */}
        <img src={src} alt={name + " profile photo"} />
      </span>
    );
  const chars = Array.from(name.trim())[0] || "?";
  return (
    <span className={"avatar a" + (chars.codePointAt(0)! % 5)}>
      {chars.toUpperCase()}
    </span>
  );
}
export function Dialog({
  title,
  close,
  back,
  children,
}: {
  title: string;
  close: () => void;
  back?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        (back ?? close)();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="stack sheet">
        <header>
          <h2>{title}</h2>
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  );
}
const clockFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
export function formatTime(iso: string | number) {
  return clockFormat.format(new Date(iso)).replace(/[\u00a0\u202f]/g, " ");
}
export function formatStamp(iso: string | number) {
  return new Date(iso).toLocaleDateString() + " · " + formatTime(iso);
}
export function usePhoneViewport() {
  useEffect(() => {
    const v = window.visualViewport,
      root = document.documentElement;
    if (!v) return;
    const resize = () => {
      if (v.scale > 1.01) return;
      root.style.setProperty("--visible-height", Math.floor(v.height) + "px");
      root.style.setProperty(
        "--visible-top",
        Math.max(0, Math.floor(v.offsetTop)) + "px",
      );
    };
    resize();
    v.addEventListener("resize", resize);
    v.addEventListener("scroll", resize);
    return () => {
      v.removeEventListener("resize", resize);
      v.removeEventListener("scroll", resize);
      root.style.removeProperty("--visible-height");
      root.style.removeProperty("--visible-top");
    };
  }, []);
}
