import React from 'react';

export function NimbusLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="NIMBUS"
    >
      <rect width="64" height="64" rx="16" fill="#151A23" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      <path
        d="M21 42h23a9 9 0 0 0 1.4-17.9A12.5 12.5 0 0 0 21.5 22 9.5 9.5 0 0 0 21 42Z"
        stroke="var(--accent-primary)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx="25" cy="33" r="2.5" fill="var(--accent-secondary)" />
      <circle cx="34" cy="29" r="2.5" fill="var(--accent-primary)" />
      <circle cx="42" cy="34" r="2.5" fill="var(--accent-secondary)" />
      <path
        d="M25 33l9-4 8 5"
        stroke="var(--accent-secondary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WhatsAppLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 2.5a9.5 9.5 0 0 0-8.26 14.19L2.5 21.5l4.94-1.22A9.5 9.5 0 1 0 12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M9.1 8.6c.2-.45.42-.46.62-.47h.53c.17 0 .44.06.67.57.24.53.8 1.94.87 2.08.07.14.12.31.02.5-.1.18-.15.3-.3.46-.14.16-.3.36-.43.48-.14.14-.3.3-.13.58.17.28.76 1.25 1.63 2.02 1.12 1 2.07 1.31 2.36 1.45.29.14.46.12.63-.07.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.14.27.1 1.72.81 2.01.96.3.14.49.22.56.34.07.12.07.7-.17 1.38-.24.68-1.42 1.33-1.95 1.38-.53.05-1.18.08-1.91-.14-.44-.14-1-.32-1.72-.63-3.03-1.31-5-4.38-5.15-4.58-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function TelegramLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M21 4.5 3.4 11.4c-1.1.44-1.08 1.07-.2 1.34l4.5 1.4 10.4-6.56c.5-.3.95-.14.58.2L10.3 15.3l-.33 4.65c.48 0 .7-.22.97-.48l2.33-2.26 4.85 3.58c.9.5 1.54.24 1.76-.83L22.9 5.94c.32-1.3-.5-1.9-1.9-1.44Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InstagramLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" />
    </svg>
  );
}

export function FacebookLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.33-.04-1.56-.14-2.86-.14-2.72 0-4.64 1.66-4.64 4.7V9.5H7v4h3v8.5h4v-8.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}
