const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');

const window = {};
runInNewContext(readFileSync(resolve(__dirname, '../../code.js'), 'utf8'), { window });
const { Code } = window;

const source = [
  'interface Song { rating: number }',
  'const 점수: Song = { rating: 4.5 };',
  'const $type = `평균: ${점수.rating}`;',
  '// <script>'
].join('\r\n');
const html = Code.block(source, { lang: 'ts', file: 'src/a<b>.ts', highlight: [[2, 3]] });
const tokens = style => [...html.matchAll(new RegExp('<span class="code-' + style + '">([^<]*)</span>', 'g'))]
  .map(([, value]) => value);

assert.deepEqual(tokens('keyword'), ['interface', 'number', 'const', 'const']);
assert.deepEqual(tokens('literal'), ['4.5']);
assert.deepEqual(tokens('string'), ['`평균: ${점수.rating}`']);
assert.deepEqual(tokens('comment'), ['// &lt;script&gt;']);
assert.deepEqual([...html.matchAll(/code-focus" data-line="(\d+)"/g)].map(([, number]) => number), ['2', '3']);
assert.match(html, /src\/a&lt;b&gt;\.ts/);
assert.doesNotMatch(html, /<script>|\r/);
assert.match(Code.block('type Song = string;'), /class="code-keyword">type</);
console.log('TypeScript 코드 강조, HTML 이스케이프, 줄 범위 검사 통과');
