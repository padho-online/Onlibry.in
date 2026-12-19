export async function homeSlider(action, { user, params = {}, body, signal, keepalive } = {}) {
  const headers = {};
  if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/homesliderx?' + new URLSearchParams({ action, ...params }), {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal, keepalive
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'HomeSliderX API unavailable');
  return data;
}

export const VARIABLES = {
  'books.total': ['Published books', '120'],
  'books.free': ['Published books with free reading', '80'],
  'files.total': ['Visible PDF and document files', '700'],
  'mockTests.total': ['Active mock tests in the public catalog', '27'],
  'quizzes.total': ['Active quizzes in the public catalog', '64'],
  'countdown.remaining': ['Remaining time until the banner expires', '2d 04:00:00']
};

export function variableKeys(banners) {
  const keys = new Set();
  for (const banner of banners) {
    for (const layout of Object.values(banner.layouts)) {
      for (const element of layout.elements) {
        for (const text of [element.text, ...(element.runs || []).map(run => run.text)]) {
          for (const [, key] of text.matchAll(/\{\{([a-zA-Z]+\.[a-zA-Z]+)\}\}/g)) if (Object.hasOwn(VARIABLES, key)) keys.add(key);
        }
      }
    }
  }
  return [...keys].filter(key => key !== 'countdown.remaining').sort().join(',');
}
