import { Link, type LinkProps } from 'react-router-dom';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { isExternalAppUrl } from '../lib/internal-navigation';

type AppLinkProps = Omit<LinkProps, 'to'> &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
    to: string;
    children: ReactNode;
  };

export function AppLink({ to, target, rel, children, ...props }: AppLinkProps) {
  if (isExternalAppUrl(to)) {
    return (
      <a href={to} target={target ?? '_blank'} rel={rel ?? 'noopener noreferrer'} {...props}>
        {children}
      </a>
    );
  }

  return (
    <Link to={to} target={target} rel={rel} {...props}>
      {children}
    </Link>
  );
}
