/** BB's two eyes, as on the island at the top of the screen: BB4's mark and its avatar. */
export function Eyes({ size = 22 }: { size?: number }) {
  return (
    <svg className="eyes" viewBox="0 0 34 22" width={size} height={(size * 22) / 34} aria-hidden="true">
      <rect x="5" y="3" width="9" height="16" rx="4.5" fill="currentColor" />
      <rect x="20" y="3" width="9" height="16" rx="4.5" fill="currentColor" />
    </svg>
  );
}
