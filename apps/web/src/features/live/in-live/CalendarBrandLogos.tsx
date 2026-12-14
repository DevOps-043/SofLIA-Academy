/**
 * Logotipos de proveedores de calendario. Los colores de marca vienen de los tokens
 * `--color-legacy-*` (los mismos que usan los botones de SSO), nunca de hex en el componente.
 */
export function GoogleCalendarLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" focusable="false">
      <path d="M36 6H12a6 6 0 0 0-6 6v24a6 6 0 0 0 6 6h18l12-12V12a6 6 0 0 0-6-6Z" fill="var(--color-bg-light)" />
      <path d="M12 6h24a6 6 0 0 1 6 6v3H6v-3a6 6 0 0 1 6-6Z" fill="var(--color-legacy-4285f4)" />
      <path d="M6 33v3a6 6 0 0 0 6 6h3v-9Z" fill="var(--color-legacy-34a853)" />
      <path d="M42 30H30v12Z" fill="var(--color-legacy-ea4335)" />
      <path d="M33 42h-3V30h12v3l-9 9Z" fill="var(--color-legacy-fbbc05)" opacity="0.92" />
      <path
        d="M36 6H12a6 6 0 0 0-6 6v24a6 6 0 0 0 6 6h18l12-12V12a6 6 0 0 0-6-6Z"
        fill="none" stroke="var(--color-legacy-4285f4)" strokeOpacity="0.28" strokeWidth="1.5"
      />
      <text
        x="22.5" y="34" textAnchor="middle" fontFamily="var(--font-system-label, sans-serif)"
        fontSize="15" fontWeight="700" fill="var(--color-legacy-4285f4)"
      >
        31
      </text>
    </svg>
  );
}

export function OutlookLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" focusable="false">
      <rect x="18" y="8" width="24" height="32" rx="4" fill="var(--color-legacy-0078d4)" opacity="0.55" />
      <path d="M18 20h24v16a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4Z" fill="var(--color-legacy-0078d4)" opacity="0.8" />
      <path d="M18 20l12 8 12-8" fill="none" stroke="var(--color-bg-light)" strokeOpacity="0.55" strokeWidth="1.6" />
      <rect x="5" y="13" width="22" height="22" rx="4" fill="var(--color-legacy-0078d4)" />
      <ellipse cx="16" cy="24" rx="5.4" ry="6.4" fill="none" stroke="var(--color-bg-light)" strokeWidth="2.8" />
    </svg>
  );
}
