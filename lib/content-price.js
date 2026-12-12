export function contentPrice(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

export function filePremiumMark(file) {
  const marks = [file?.isPremium, file?.is_premium].filter(value => value != null);
  const parse = value => [1, true, '1', 'true'].includes(value) ? true
    : [0, false, '0', 'false'].includes(value) ? false : null;
  const mark = parse(marks[0]);
  return marks.every(value => parse(value) === mark) ? mark : null;
}

export function filePurchasePrice(file) {
  const premium = filePremiumMark(file);
  if (premium === false) return 0;
  const price = contentPrice(file?.price);
  return premium === true && price > 0 ? price : null;
}

// Paid/free classification for a mock test or quiz.
//
// ExamEngineX publishes an explicit boolean `free`; legacy D1 rows carry
// `is_free` / `isFree` as 1/0 or '1'/'0'. A missing or contradictory mark is
// `null` (needs administrator review) — never silently free or paid.
export function examFreeMark(item) {
  const marks = [item?.free, item?.isFree, item?.is_free].filter(value => value !== undefined && value !== null && value !== '');
  if (!marks.length) return null;
  const parse = value => [true, 1, '1', 'true'].includes(value) ? true
    : [false, 0, '0', 'false'].includes(value) ? false : null;
  const mark = parse(marks[0]);
  return mark !== null && marks.every(value => parse(value) === mark) ? mark : null;
}

// The price a student would pay for one exam. Free is 0; an unknown price is
// null so callers can show "Administrator review" instead of inventing a fee.
export function examSalePrice(item) {
  if (examFreeMark(item) === true) return 0;
  return contentPrice(item?.price);
}

export function examPriceLabel(item) {
  const free = examFreeMark(item);
  if (free === true) return 'Free';
  const price = examSalePrice(item);
  return free === false && price > 0 ? '₹' + price : 'Administrator review';
}
