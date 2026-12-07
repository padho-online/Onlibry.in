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
