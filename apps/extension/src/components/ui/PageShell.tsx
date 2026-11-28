import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Logo } from './Logo';

export interface PageShellProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** The page's `h1` ("Settings"). */
  title: string;
  /** One line under the title (the product name, a status). */
  subtitle?: ReactNode;
  /** Replaces the default `<Logo />`. */
  logo?: ReactNode;
  /** Right side of the header. */
  actions?: ReactNode;
  footer?: ReactNode;
  /** Width of the content column in px. 860 by default. */
  width?: number;
  children: ReactNode;
}

/**
 * The frame of a wide page (options): a floating glass header and one centred column,
 * with the comfortable density. Stack `Section`s inside.
 */
export function PageShell({
  title,
  subtitle,
  logo,
  actions,
  footer,
  width,
  className,
  style,
  children,
  ...rest
}: PageShellProps) {
  const vars = width ? ({ '--page-width': `${width}px` } as CSSProperties) : undefined;
  return (
    <div
      className={cx('ui-page', className)}
      data-density="comfortable"
      style={{ ...vars, ...style }}
      {...rest}
    >
      <header className="ui-page__bar ui-glass">
        {logo ?? <Logo size={32} />}
        <div className="ui-page__titles">
          <h1 className="ui-page__title">{title}</h1>
          {subtitle ? <p className="ui-page__subtitle">{subtitle}</p> : null}
        </div>
        {actions ? <div className="ui-page__actions">{actions}</div> : null}
      </header>
      <main className="ui-page__main">{children}</main>
      {footer ? <footer className="ui-page__footer">{footer}</footer> : null}
    </div>
  );
}
