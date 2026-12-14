import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasMathDelimiters,
  looksLikeLatexFormula,
  normalizeLatexInput,
  renderKatexString,
  renderMathInHtml,
  tokenizeMathText,
} from '../src/booksenginex/mathSvg.js';

test('normalizeLatexInput strips delimiters, decodes entities, and normalizes align', () => {
  assert.equal(normalizeLatexInput('$$E = mc^2$$'), 'E = mc^2');
  assert.equal(normalizeLatexInput('\\[x^2 + y^2 = r^2\\]'), 'x^2 + y^2 = r^2');
  assert.equal(normalizeLatexInput('\\(a + b\\)'), 'a + b');
  assert.equal(normalizeLatexInput('$\\frac{1}{2}$'), '\\frac{1}{2}');
  assert.equal(normalizeLatexInput('a &lt; b &amp;&amp; c &gt; 0'), 'a < b && c > 0');
  assert.equal(
    normalizeLatexInput('\\begin{align*}x &= 1\\\\y &= 2\\end{align*}'),
    '\\begin{aligned}x &= 1\\\\y &= 2\\end{aligned}',
  );
});

test('renderKatexString renders KaTeX HTML for delimited and align formulas', () => {
  const html = renderKatexString('$$\\frac{a}{b}$$', true);
  assert.ok(html && html.includes('class="katex'));
  const aligned = renderKatexString('\\begin{align}x &= 1\\end{align}', true);
  assert.ok(aligned && aligned.includes('class="katex'));
});

test('tokenizeMathText renders inline/display math and skips currency like $50', () => {
  const tokens = tokenizeMathText('Price is $50, and energy is $E = mc^2$ or $$F = ma$$.');
  const mathTokens = tokens.filter(t => t.kind === 'math');
  assert.equal(mathTokens.length, 2);
  assert.equal(mathTokens[0].value, '$E = mc^2$');
  assert.equal(mathTokens[0].display, false);
  assert.equal(mathTokens[1].value, '$$F = ma$$');
  assert.equal(mathTokens[1].display, true);
  assert.ok(tokens.some(t => t.kind === 'text' && t.value.includes('$50')));
});

test('renderMathInHtml renders math in HTML while preserving <code> and <pre>', () => {
  const input = '<p>Area: $A = \\pi r^2$ and <code>$not_math$</code></p>';
  const out = renderMathInHtml(input);
  assert.ok(out.includes('class="katex'));
  assert.ok(out.includes('<code>$not_math$</code>'));
});

test('looksLikeLatexFormula detects LaTeX commands vs plain code', () => {
  assert.equal(looksLikeLatexFormula('\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'), true);
  assert.equal(looksLikeLatexFormula('E = mc^2'), true);
  assert.equal(looksLikeLatexFormula('const total = price * qty'), false);
  assert.equal(hasMathDelimiters('Value: \\(x^2\\)'), true);
});
