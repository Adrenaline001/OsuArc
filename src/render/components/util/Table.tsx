import classNames from 'classnames';
import React from 'react';
import { RowProps, TableData, TableHeader } from '../../types/table';

interface PropTypes {
  headers: TableHeader[]
  data: TableData[]
  RenderRow?: React.FC<RowProps>
  className?: string
  onRowAction?: (action: string, row: TableData) => void
}

const DefaultTableRow: React.FC<RowProps> = ({ entry, headers }) => (
  <>
    {headers.map((header, index) => (
      <td
        key={header.key}
        className={classNames(
          { 'pl-5 font-medium text-slate-200': index === 0 },
          index !== 0 && 'text-slate-400',
          'px-4 py-3 text-sm whitespace-pre-wrap',
        )}
      >
        {entry[header.key] as any}
      </td>
    ))}
  </>
);

const Table: React.FC<PropTypes> = ({ data, headers, RenderRow = DefaultTableRow, className, onRowAction }) => (
  <table className={classNames(className, 'w-full text-left')}>
    <thead>
      <tr className="bg-white/[0.04] border-b border-white/10">
        {headers.map((header, index) => (
          <th
            key={header.key}
            className={classNames(
              { 'pl-5': index === 0 },
              'px-4 py-3.5 font-semibold text-[11px] text-slate-400 uppercase tracking-wider',
            )}
          >
            {header.title}
          </th>
        ))}
      </tr>
    </thead>
    <tbody className="divide-y divide-white/[0.06]">
      {data.length === 0 ? (
        <tr>
          <td colSpan={headers.length} className="px-5 py-10 text-center text-slate-500 text-sm">
            No results found
          </td>
        </tr>
      ) : (
        data.map((entry, index) => (
          <tr key={index} className="transition-colors duration-150 hover:bg-cyan-400/[0.04]">
            {<RenderRow entry={entry} headers={headers} onRowAction={onRowAction} />}
          </tr>
        ))
      )}
    </tbody>
  </table>
);

export default Table;
