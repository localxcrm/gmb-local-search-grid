import type { ReactNode } from 'react';

/**
 * Building blocks of the print layouts, on the `ui-report` classes of
 * src/styles/print.css. Everything essential is text, a border or an SVG
 * shape: nothing depends on CSS backgrounds, which Chrome leaves out of a
 * print unless "Background graphics" is ticked, and nothing depends on color
 * alone, so a black-and-white print stays readable.
 */

/** A titled block that is kept on one page when it fits. */
export function Section({
  title,
  children,
  testId,
  flow = false,
}: {
  title?: string;
  children: ReactNode;
  testId?: string;
  /** Long content (tables, lists): may continue on the next page. */
  flow?: boolean;
}) {
  return (
    <section className={flow ? 'report-flow' : 'report-section'} data-testid={testId}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}

/** A row of framed figures (the metrics of a report). */
export function StatGrid({
  stats,
  columns = 4,
}: {
  stats: ReadonlyArray<{ label: string; value: ReactNode; id?: string }>;
  columns?: 3 | 4 | 5;
}) {
  return (
    <div className="ui-report__kpis" data-columns={columns}>
      {stats.map((s) => (
        <div key={s.id ?? s.label} className="ui-report__kpi" data-stat={s.id ?? s.label}>
          <div className="ui-report__kpi-label">{s.label}</div>
          <div className="ui-report__kpi-value">{s.value}</div>
        </div>
      ))}
    </div>
  );
}

/** Label / value pairs (parameters of a scan, fields of a profile). */
export function KeyValues({
  rows,
  testId,
}: {
  rows: ReadonlyArray<{ label: string; value: ReactNode; id?: string }>;
  testId?: string;
}) {
  return (
    <table className="report-table" data-testid={testId}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id ?? r.label} data-row={r.id ?? r.label}>
            <th scope="row" className="w-[32%]">
              {r.label}
            </th>
            <td className="break-words">{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A table that may run over several pages: Chrome repeats the `thead` on
 * each page and rows are never split.
 */
export function DataTable({
  head,
  children,
  testId,
}: {
  head: readonly string[];
  children: ReactNode;
  testId?: string;
}) {
  return (
    <table className="report-table" data-testid={testId}>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={`${h}-${i}`} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** A framed remark (how to read a number, what was left out). */
export function Note({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="ui-report__note" data-testid={testId}>
      {children}
    </p>
  );
}

export const dash = '—';

/** A link printed with its address next to it, so the paper copy keeps it. */
export function PrintLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <>
      <a href={href}>{children}</a>
      <span className="report-url ui-report__url">{href}</span>
    </>
  );
}
