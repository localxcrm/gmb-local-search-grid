// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { DataTable, type DataTableColumn } from './DataTable';

interface Row {
  name: string;
  rank: number;
  reviews: number;
}

const ROWS: Row[] = [
  { name: 'Harbor Lane Dental', rank: 2, reviews: 881 },
  { name: 'Northgate Family Dentistry', rank: 5, reviews: 312 },
];

const COLUMNS: ReadonlyArray<DataTableColumn<Row>> = [
  { id: 'name', header: 'Business', cell: (row) => row.name, rowHeader: true, width: '60%' },
  { id: 'rank', header: 'Avg. rank', cell: (row) => row.rank, numeric: true },
  {
    id: 'reviews',
    header: 'Reviews',
    cell: (row, index) => `${index}:${row.reviews}`,
    align: 'end',
  },
];

describe('DataTable', () => {
  it('is a table named by a caption that only screen readers get by default', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        columns={COLUMNS}
        rows={ROWS}
        getRowKey={(row) => row.name}
      />,
    );
    const caption = view.$('caption');
    expect(caption?.textContent).toBe('Competitors');
    expect(caption?.className).toBe('sr-only');
    expect(view.$('table')?.getAttribute('data-density')).toBe('compact');
    const wrap = view.$('.ui-table-wrap');
    expect(wrap?.hasAttribute('tabindex')).toBe(false);
    expect(wrap?.hasAttribute('role')).toBe(false);
  });

  it('marks column headers and the cell that names each row', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        columns={COLUMNS}
        rows={ROWS}
        getRowKey={(row) => row.name}
      />,
    );
    const heads = [...view.container.querySelectorAll('thead th')];
    expect(heads.map((th) => th.textContent)).toEqual(['Business', 'Avg. rank', 'Reviews']);
    expect(heads.every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    expect((heads[0] as HTMLElement).style.width).toBe('60%');

    const rows = [...view.container.querySelectorAll('tbody tr')];
    expect(rows.length).toBe(2);
    const first = [...(rows[0]?.children ?? [])];
    expect(first.map((cell) => cell.tagName)).toEqual(['TH', 'TD', 'TD']);
    expect(first[0]?.getAttribute('scope')).toBe('row');
    expect(first.map((cell) => cell.textContent)).toEqual(['Harbor Lane Dental', '2', '0:881']);
  });

  it('flags numeric and aligned columns on header and cells', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        columns={COLUMNS}
        rows={ROWS}
        getRowKey={(row) => row.name}
      />,
    );
    const head = [...view.container.querySelectorAll('thead th')];
    const cells = [...(view.$('tbody tr')?.children ?? [])];
    for (const line of [head, cells]) {
      expect(line[0]?.hasAttribute('data-numeric')).toBe(false);
      expect(line[1]?.getAttribute('data-numeric')).toBe('');
      expect(line[2]?.getAttribute('data-align')).toBe('end');
    }
  });

  it('highlights the rows the caller picks', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        columns={COLUMNS}
        rows={ROWS}
        getRowKey={(row) => row.name}
        isHighlighted={(row) => row.rank === 2}
      />,
    );
    const rows = [...view.container.querySelectorAll('tbody tr')];
    expect(rows.map((row) => row.hasAttribute('data-highlight'))).toEqual([true, false]);
    // Not only a colour: the marked row is also announced as the current one.
    expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual(['true', null]);
  });

  it('becomes a focusable named region when it scrolls', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        captionVisible
        density="comfortable"
        maxHeight={240}
        columns={COLUMNS}
        rows={ROWS}
        getRowKey={(row) => row.name}
        className="mt-2"
        style={{ color: 'red' }}
      />,
    );
    const wrap = view.$('.ui-table-wrap');
    expect(wrap?.getAttribute('tabindex')).toBe('0');
    expect(wrap?.getAttribute('role')).toBe('region');
    expect(wrap?.getAttribute('aria-label')).toBe('Competitors');
    expect(wrap?.style.maxHeight).toBe('240px');
    expect(wrap?.style.color).toBe('red');
    expect(wrap?.className).toBe('ui-table-wrap mt-2');
    expect(view.$('caption')?.classList.contains('sr-only')).toBe(false);
    expect(view.$('table')?.getAttribute('data-density')).toBe('comfortable');
  });

  it('shows one full-width cell when there are no rows', () => {
    const view = render(
      <DataTable
        caption="Competitors"
        columns={COLUMNS}
        rows={[]}
        getRowKey={(row) => row.name}
        empty="No competitors found"
      />,
    );
    const cell = view.$<HTMLTableCellElement>('tbody td');
    expect(cell?.textContent).toBe('No competitors found');
    expect(cell?.colSpan).toBe(3);
    expect(view.container.querySelectorAll('tbody tr').length).toBe(1);

    const dash = render(
      <DataTable caption="Competitors" columns={COLUMNS} rows={[]} getRowKey={(row) => row.name} />,
    );
    expect(dash.$('tbody td')?.textContent).toBe('—');
  });
});
