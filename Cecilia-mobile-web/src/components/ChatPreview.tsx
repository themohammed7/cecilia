import { Paperclip, Phone, SendHorizontal, Video } from "lucide-react";

type Message = {
  mine?: boolean;
  text?: string;
  photo?: boolean;
  time: string;
};

// This illustration never reads real conversations.
const MESSAGES: Message[] = [
  { text: "Reached home?", time: "8:41" },
  { mine: true, text: "Just now. Sending today's photo.", time: "8:42" },
  { mine: true, photo: true, time: "8:42" },
  { text: "That sky! Video call at 9?", time: "8:44" },
  { mine: true, text: "Done. Call me.", time: "8:46" },
];

export function ChatPreview() {
  return (
    <figure className="w-full max-w-sm" aria-label="Sample conversation">
      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid size-10 place-items-center rounded-full bg-lamp font-display text-lg font-bold text-[#171b3a]">
            R
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold leading-tight">Riya</p>
            <p className="text-sm text-muted">@riya</p>
          </div>
          <Phone aria-hidden className="size-5 text-muted" />
          <Video aria-hidden className="ml-2 size-6 text-muted" />
        </div>

        <ul className="flex flex-col gap-3 bg-bg px-4 py-5">
          {MESSAGES.map((message, i) => (
            <Bubble key={i} {...message} />
          ))}
        </ul>

        <div
          aria-hidden
          className="flex items-center gap-3 border-t border-line px-4 py-3"
        >
          <Paperclip className="size-5 text-muted" />
          <span className="flex-1 text-muted">Message</span>
          <span className="grid size-9 place-items-center rounded-full bg-lamp text-[#171b3a]">
            <SendHorizontal className="size-4" />
          </span>
        </div>
      </div>
      <figcaption className="sr-only">Example conversation</figcaption>
    </figure>
  );
}

function Bubble({ mine, text, photo, time }: Message) {
  const side = mine
    ? "self-end rounded-br-md bg-dusk text-white"
    : "self-start rounded-bl-md bg-surface";

  return (
    <li className={`max-w-[80%] overflow-hidden rounded-2xl ${side}`}>
      {photo && <SamplePhoto />}
      <div className="px-3.5 pt-2 pb-1.5">
        {text && <p className="leading-snug">{text}</p>}
        <p
          className={`mt-0.5 text-right text-xs ${mine ? "text-white/80" : "text-muted"}`}
        >
          {time}
        </p>
      </div>
    </li>
  );
}

function SamplePhoto() {
  return (
    <svg
      viewBox="0 0 220 120"
      role="img"
      aria-label="Sunset over a river"
      className="block w-56 max-w-full"
    >
      <rect width="220" height="120" fill="#6f7bd0" />
      <rect y="42" width="220" height="34" fill="#eda69c" />
      <circle cx="146" cy="74" r="20" fill="#ffc247" />
      <path d="M0 62c34-4 62 6 96 16H0Z" fill="#39428a" />
      <rect y="76" width="220" height="44" fill="#1f2657" />
      <path
        d="M118 88h58M130 99h36M140 110h16"
        stroke="#ffc247"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
