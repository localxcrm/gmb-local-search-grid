import { useId, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import { GlassCard, type GlassCardProps } from './GlassCard';

export interface SectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** The heading; it also names the region. */
  title: ReactNode;
  /** One line under the heading. */
  description?: ReactNode;
  /** Right side of the heading row (a small button, a badge). */
  actions?: ReactNode;
  /** `title` (default): a normal heading. `eyebrow`: a small uppercase group label. */
  kind?: 'title' | 'eyebrow';
  /** `lg` for the sections of a wide page. */
  size?: 'md' | 'lg';
  /** Heading level. 2 by default. */
  level?: 2 | 3 | 4;
  /** Wraps the content in a `GlassCard`: `true`, or its padding or tone. */
  card?: boolean | Pick<GlassCardProps, 'tone' | 'padding'>;
  /** Id of the heading. Generated when omitted. */
  titleId?: string;
  children?: ReactNode;
}

/** A named block of a view: heading row plus content, optionally inside a card. */
export function Section({
  title,
  description,
  actions,
  kind = 'title',
  size = 'md',
  level = 2,
  card = false,
  titleId,
  className,
  children,
  ...rest
}: SectionProps) {
  const generated = useId();
  const headingId = titleId ?? `${generated}-title`;
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4';
  const body = card ? (
    <GlassCard className="ui-section__body" {...(card === true ? {} : card)}>
      {children}
    </GlassCard>
  ) : (
    <div className="ui-section__body">{children}</div>
  );

  return (
    <section
      className={cx('ui-section', className)}
      data-size={size}
      aria-labelledby={headingId}
      {...rest}
    >
      <div className="ui-section__head">
        <div className="ui-section__titles">
          <Heading
            id={headingId}
            className={kind === 'eyebrow' ? 'ui-eyebrow' : 'ui-section__title'}
          >
            {title}
          </Heading>
          {description ? <p className="ui-section__desc">{description}</p> : null}
        </div>
        {actions ? <div className="ui-section__actions">{actions}</div> : null}
      </div>
      {children === undefined || children === null ? null : body}
    </section>
  );
}
