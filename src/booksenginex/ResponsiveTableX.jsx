import { memo } from 'react';
import { responsiveTableCellSize, responsiveTableClass } from './responsive-table';

const ResponsiveTableX = memo(function ResponsiveTableX({ id, label, rows, renderText, responsive }) {
  if (!rows.length) return null;
  const [header, ...body] = rows;

  return <div id={id} className={responsive ? `books-table ${responsiveTableClass}` : 'books-table'}
    tabIndex={0} role="region" aria-label={label || 'Book table'}>
    <table>
      {label && <caption>{renderText(label)}</caption>}
      <thead><tr>{header.map((cell, i) => <th scope="col" key={i} data-books-table-size={responsive ? responsiveTableCellSize(cell) : undefined}>
        {renderText(cell)}
      </th>)}</tr></thead>
      <tbody>{body.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} data-books-table-size={responsive ? responsiveTableCellSize(cell) : undefined}>
        {renderText(cell)}
      </td>)}</tr>)}</tbody>
    </table>
  </div>;
});

export default ResponsiveTableX;
