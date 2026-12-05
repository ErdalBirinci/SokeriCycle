interface LogoProps {
  size?: number;
  showWord?: boolean;
  tone?: 'ink' | 'light';
}

export function Logo({ size = 28, showWord = true, tone = 'ink' }: LogoProps) {
  return (
    <span className={`logo logo--${tone}`}>
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <circle cx="20" cy="20" r="18" fill="#7A2E4A" />
        <circle cx="20" cy="20" r="9.5" stroke="#F6E7EC" strokeWidth="1.6" opacity="0.45" />
        <path d="M20 10.5A9.5 9.5 0 0 1 29.5 20" stroke="#F6E7EC" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M20 29.5A9.5 9.5 0 0 1 10.5 20" stroke="#E8C77A" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="20" cy="20" r="3.2" fill="#FBFAF6" />
      </svg>
      {showWord && (
        <span className="logo__word">
          Sokeri<span>Cycle</span>
        </span>
      )}
    </span>
  );
}
