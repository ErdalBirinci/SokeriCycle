import { useCallback, useEffect, useState, type ReactNode } from 'react';

function normalize(path: string): string {
  if (!path.startsWith('/')) return `/${path}`;
  return path;
}

export function navigate(path: string): void {
  window.location.hash = normalize(path);
  window.scrollTo(0, 0);
}

export function useRoute(): string {
  const read = () => normalize(window.location.hash.replace(/^#/, '')) || '/';
  const [route, setRoute] = useState<string>(read);

  useEffect(() => {
    const onChange = () => setRoute(read());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return route;
}

interface LinkProps {
  to: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
  ariaCurrent?: 'page' | 'true';
}

export function Link({ to, children, className, onClick, ariaLabel, ariaCurrent }: LinkProps) {
  const handle = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      onClick?.();
      navigate(to);
    },
    [to, onClick],
  );

  return (
    <a
      href={`#${normalize(to)}`}
      className={className}
      onClick={handle}
      aria-label={ariaLabel}
      aria-current={ariaCurrent}
    >
      {children}
    </a>
  );
}
