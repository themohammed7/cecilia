export function Logo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      aria-hidden="true"
      fill="none"
    >
      <path
        d="M36 18.6c0 8.9-7.4 16-16.5 16-2.3 0-4.6-.4-6.6-1.3l-9.2 3.1 2.6-8.1A15.5 15.5 0 0 1 3 18.6c0-8.8 7.4-16 16.5-16S36 9.8 36 18.6Z"
        fill="#ffc247"
      />
      <path
        d="M25.4 12.8a8.3 8.3 0 1 0 0 11.6"
        stroke="#1c2146"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="28.8" cy="18.6" r="2.1" fill="#1c2146" />
    </svg>
  );
}
