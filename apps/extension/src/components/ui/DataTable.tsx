import type { HTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';

export interface DataTableColumn<Row> {
  id: string;
  /** Header cell content. */
  header: ReactNode;
  cell: (row: Row, index: number) => ReactNode;
  /** Right-aligned tabular figures. */
  numeric?: boolean;
  align?: 'start' | 'center' | 'end';
  /** This column names the row: rendered as `<th scope="row">`. */
  rowHeader?: boolean;
  /** CSS width of the column ("40%", 72). */
  width?: string | number;
}

export interface DataTableProps<Row> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Names the table. Read by screen readers; shown only with `captionVisible`. */
  caption: string;
  captionVisible?: boolean;
  columns: ReadonlyArray<DataTableColumn<Row>>;
  rows: readonly Row[];
  getRowKey: (row: Row, index: number) => string | number;
  /** Marks a row (the audited business among competitors); it also gets `aria-current`. */
  isHighlighted?: (row: Row, index: number) => boolean;
  /** `compact` (default) for the side panel, `comfortable` for wide pages. */
  density?: 'compact' | 'comfortable';
  /** Scrolls the body under a sticky header past this height ("240px", 320). */
  maxHeight?: string | number;
  /** Shown instead of the body when there are no rows. */
  empty?: ReactNode;
}

/**
 * A dense table: sticky opaque header, subtle zebra, tabular numbers. When it scrolls
 * (`maxHeight`) the wrapper is focusable so the keyboard can scroll it.
 */
export function DataTable<Row>({
  caption,
  captionVisible = false,
  columns,
  rows,
  getRowKey,
  isHighlighted,
  density = 'compact',
  maxHeight,
  empty,
  className,
  style,
  ...rest
}: DataTableProps<Row>) {
  const scrolls = maxHeight !== undefined;
  return (
    <div
      className={cx('ui-table-wrap', className)}
      style={scrolls ? { maxHeight, ...style } : style}
      {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-label': caption } : {})}
      {...rest}
    >
      <table className="ui-table" data-density={density}>
        <caption className={captionVisible ? 'ui-eyebrow px-2.5 py-2 text-left' : 'sr-only'}>
          {caption}
        </caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.id}
                scope="col"
                data-numeric={flag(column.numeric)}
                data-align={column.align}
                style={column.width === undefined ? undefined : { width: column.width }}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="ui-table__empty" colSpan={columns.length}>
                {empty ?? '—'}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const highlighted = isHighlighted?.(row, index) === true;
              return (
                <tr
                  key={getRowKey(row, index)}
                  data-highlight={flag(highlighted)}
                  aria-current={highlighted ? 'true' : undefined}
                >
                  {columns.map((column) => {
                    const props = {
                      'data-numeric': flag(column.numeric),
                      'data-align': column.align,
                    };
                    return column.rowHeader ? (
                      <th key={column.id} scope="row" {...props}>
                        {column.cell(row, index)}
                      </th>
                    ) : (
                      <td key={column.id} {...props}>
                        {column.cell(row, index)}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
