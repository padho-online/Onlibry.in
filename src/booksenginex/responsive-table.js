import { supportedBookUrl } from '../../booksenginex/content.mjs';

export const responsiveTableClass = 'books-responsive-table';

const tableElements = 'table, caption, colgroup, col, thead, tbody, tfoot, tr, th, td';
const tableAttributes = new Set([
  'id', 'title', 'colspan', 'rowspan', 'span', 'scope', 'headers', 'abbr', 'width', 'height',
  'align', 'valign', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'style',
]);
const tableStyle = /^(?:width|color|background-color|text-align|vertical-align|border(?:-(?:collapse|spacing|width|style|color|top|right|bottom|left)(?:-(?:width|style|color))?)?)$/;
const linkAttributes = new Set(['href', 'title']);
const imageAttributes = new Set(['src', 'alt', 'title', 'width', 'height']);

export const responsiveTableAttributes = [
  ...tableAttributes, 'href', 'src', 'alt', 'start', 'type', 'value',
];

export function keepSafeTableFormatting(fragment) {
  for (const element of fragment.querySelectorAll('*')) {
    const inCell = element.closest('th, td');
    const isLink = element.localName === 'a';
    const isImage = element.localName === 'img';
    if (isLink || isImage) {
      const url = element.getAttribute(isLink ? 'href' : 'src');
      const validUrl = supportedBookUrl(url) || supportedBookUrl(url, true) || (isLink && url?.startsWith('#'));
      if (!inCell || !validUrl) {
        if (isLink) element.replaceWith(...element.childNodes);
        else element.remove();
        continue;
      }
    }

    for (const { name } of [...element.attributes]) {
      if (name === 'data-type') continue;
      if (isLink && linkAttributes.has(name)) continue;
      if (isImage && imageAttributes.has(name)) continue;
      if (inCell && element.matches('ol') && ['start', 'type'].includes(name)) continue;
      if (inCell && element.matches('li') && name === 'value') continue;
      if (element.matches(tableElements) && tableAttributes.has(name)) continue;
      element.removeAttribute(name);
    }
    if (element.hasAttribute('style')) {
      // Only table presentation properties survive. Reject layout, images and custom properties.
      for (const property of Array.from(element.style)) {
        if (!tableStyle.test(property)) element.style.removeProperty(property);
      }
      if (!element.style.length) element.removeAttribute('style');
    }
    if (isImage) {
      element.loading = 'lazy';
      element.referrerPolicy = 'no-referrer';
    }
  }
}

export function responsiveTableCellSize(text) {
  const length = text.trim().replace(/\s+/g, ' ').length;
  if (length > 90) return 'prose';
  if (length > 24) return 'medium';
  return 'compact';
}

export function wrapResponsiveTables(fragment) {
  for (const table of fragment.querySelectorAll('table')) {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        cell.dataset.booksTableSize = responsiveTableCellSize(cell.textContent);
      }
    }
    if (table.parentElement?.closest(`table, .${responsiveTableClass}`)) continue;

    const wrapper = table.ownerDocument.createElement('div');
    wrapper.className = responsiveTableClass;
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', table.caption?.textContent.trim() || 'Book table');
    table.before(wrapper);
    wrapper.append(table);
  }
}
