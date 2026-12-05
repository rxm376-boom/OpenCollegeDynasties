'use client';
import { Fragment, type ReactNode, useState } from 'react';
import { useSort } from './dense-table';

export type NationalStatsColumn<Row> = {
  key: string;
  label: string;
  title?: string;
  value: (row: Row) => string | number | null;
  render?: (row: Row) => ReactNode;
  numeric?: boolean;
  wide?: boolean;
  asc?: boolean;
};

const pageSize = 50;
function columnClass(column: { numeric?: boolean; wide?: boolean }) {
  return [column.numeric && 'num', column.wide && 'col-wide'].filter(Boolean).join(' ');
}

/** Nationwide tables rank the entire field before drawing the current page. */
export function NationalStatsTable<Row>({
  rows,
  columns,
  rowKey,
  initial,
  empty = 'No statistics recorded yet.',
}: {
  rows: readonly Row[];
  columns: NationalStatsColumn<Row>[];
  rowKey: (row: Row) => string;
  initial: { key: string; dir: 'asc' | 'desc' };
  empty?: string;
}) {
  const [page, setPage] = useState(0);
  const sorted = useSort(rows, Object.fromEntries(columns.map((c) => [c.key, c.value])), {
    initial,
    asc: columns.filter((c) => c.asc).map((c) => c.key),
    onChange: () => setPage(0),
  });
  const pages = Math.ceil(rows.length / pageSize);
  const current = Math.min(page, pages - 1);
  if (!rows.length) return <p className="empty-state">{empty}</p>;
  return (
    <>
      <div className="table-wrap dense-table national-stats">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <Fragment key={c.key}>
                  {sorted.head(c.label, c.key, columnClass(c), c.title)}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.rows.slice(current * pageSize, (current + 1) * pageSize).map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => {
                  const value = c.value(r);
                  return (
                    <td key={c.key} className={columnClass(c)}>
                      {c.render
                        ? c.render(r)
                        : typeof value === 'number'
                          ? value.toLocaleString('en-US')
                          : (value ?? '—')}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pagination">
          <button disabled={current === 0} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          <span aria-live="polite">{`${current + 1} / ${pages}`}</span>
          <button disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
