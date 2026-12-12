import { readSheet } from 'read-excel-file/browser';

self.onmessage = async ({ data }) => {
  try {
    const rows = await readSheet(data, 1);
    if (rows.length > 501 || rows.some(row => row.length > 50)) throw new Error('Import at most 500 data rows and 50 columns.');
    self.postMessage({ rows });
  } catch (error) { self.postMessage({ error: error.message }); }
};
