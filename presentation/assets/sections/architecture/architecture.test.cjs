const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const root = resolve(__dirname, '../../../..');
const read = file => readFileSync(resolve(root, file), 'utf8');

let section;
let excerpt;
let graph;
let focus;
runInNewContext(read('presentation/sections/20-architecture.js'), {
  Deck: { registerSection(slides) { section = slides; } },
  Code: {
    block(source, { file }) {
      excerpt = { source, file };
      return '';
    },
    focus(_container, ranges) {
      focus = ranges.map(([start, end]) => excerpt.source.split('\n').slice(start - 1, end).join('\n'))
        .join('\n');
    }
  },
  Anim: { diagram(_container, diagram) { graph = diagram; } }
});

const login = section.slides[2];
const loginContainer = { dataset: {} };
const loginPanel = { querySelector: () => loginContainer };
login.render(loginPanel);
section.slides[3].render({ querySelector: () => ({}) });

test('화면의 파일 경로와 코드 발췌 경로가 저장소에 존재한다', () => {
  for (const slide of section.slides) {
    for (const [, file, label] of slide.html.matchAll(/<code[^>]*data-file="([^"]+)">([^<]+)<\/code>/g)) {
      assert(statSync(resolve(root, file)).isFile(), file);
      assert(file === label || file.endsWith('/' + label), label);
    }
  }
  assert.equal(loginContainer.dataset.file, excerpt.file);
  assert(statSync(resolve(root, excerpt.file)).isFile(), excerpt.file);
});

test('로그인 발췌는 생략 주석 사이의 원본 줄을 순서대로 유지한다', () => {
  assert.equal(excerpt.file, 'src/config/passport.ts');
  assert.match(excerpt.source, /bcrypt\.compare/);
  assert.match(excerpt.source, /prisma\.user\.findUnique/);
  assert.match(excerpt.source, /passport\.serializeUser/);
  const blocks = excerpt.source.split(/^\/\/ \.\.\.$\n?/m).filter(Boolean);
  assert.equal(blocks.length, 2);
  const source = read(excerpt.file);
  let offset = 0;
  for (const block of blocks) {
    const original = block.endsWith('\n') ? block : block + '\n';
    const next = source.indexOf(original, offset);
    assert(next >= offset, `원본에서 연속된 행을 찾지 못했습니다.\n${block}`);
    assert(next === 0 || source[next - 1] === '\n');
    offset = next + original.length;
  }
});

test('관계도의 모델, 관계, 선택성, 삭제 동작과 강조 제약이 Prisma 스키마와 같다', () => {
  const schema = read('prisma/schema.prisma');
  const schemaModels = [...schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)];
  assert.deepEqual(Array.from(graph.nodes, node => node.label).sort(), schemaModels.map(match => match[1]).sort());
  const fieldsByModel = new Map(schemaModels.map(([, model, fields]) => [model, fields]));
  const schemaRelations = schemaModels.flatMap(([, child, fields]) =>
    [...fields.matchAll(/^\s*\w+\s+(\w+)(\?)?\s+@relation\([^\n]*onDelete: (\w+)\)/gm)]
      .map(([, parent, optional, onDelete]) => {
        assert.match(fieldsByModel.get(parent), new RegExp(`^\\s*\\w+\\s+${child}\\[\\](?:\\s|$)`, 'm'));
        return `${parent}>${child}|${optional ? '0..1' : '1'} → 0..N · ${onDelete}`;
      })
  );
  assert.deepEqual(Array.from(graph.edges, edge => `${edge.from}>${edge.to}|${edge.label}`).sort(),
    schemaRelations.sort());
  const { html } = section.slides[3];
  for (const model of ['PlaylistItem', 'Review']) {
    const unique = fieldsByModel.get(model).match(/@@unique\(\[[^\]]+\]\)/)[0];
    assert(html.includes(`<strong>${model}</strong><br><code>${unique}</code>`), model);
  }
  assert.match(fieldsByModel.get('PlaylistItem'), /^\s*position\s+Int\s*$/m);
  assert.match(html, /<code>position<\/code>/);
});

test('요청 흐름과 로그인 강조는 이동 순서에 관계없이 현재 단계와 같다', () => {
  for (const slide of section.slides.slice(0, 2)) {
    const rows = Array.from({ length: slide.steps + 1 }, () => new Map());
    assert.equal([...slide.html.matchAll(/<li>/g)].length, rows.length);
    const panel = {
      querySelectorAll: () => rows.map(attributes => ({
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: name => attributes.delete(name)
      }))
    };
    const forward = rows.map((_, step) => step);
    for (const step of [...forward, ...forward.reverse(), slide.steps]) {
      slide.onStep(panel, step);
      assert.deepEqual(rows.map(row => row.get('aria-current')),
        rows.map((_, index) => index === step ? 'step' : undefined));
    }
  }

  const highlighted = [/prisma\.user\.findUnique/, /bcrypt\.compare/, /passport\.serializeUser/];
  assert.equal(login.steps, highlighted.length - 1);
  for (const step of [0, 1, 2, 1, 0, 2]) {
    login.onStep(loginPanel, step);
    assert.deepEqual(highlighted.map(pattern => pattern.test(focus)),
      highlighted.map((_, index) => index === step));
  }
});
