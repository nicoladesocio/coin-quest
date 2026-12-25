export default function LadybugIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" color="#e53935" aria-hidden="true">
    <path d="M9 4 7 2M15 4l2-2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M12 4a7 7 0 0 0-7 7v4a7 7 0 0 0 14 0v-4a7 7 0 0 0-7-7Z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" />
    <path d="M12 5v14M5.5 11h13" stroke="var(--deep)" strokeWidth="1.4" />
    <circle cx="8.5" cy="9" r="1.2" fill="var(--deep)" />
    <circle cx="15.5" cy="9" r="1.2" fill="var(--deep)" />
    <circle cx="8" cy="15" r="1.2" fill="var(--deep)" />
    <circle cx="16" cy="15" r="1.2" fill="var(--deep)" />
  </svg>;
}
