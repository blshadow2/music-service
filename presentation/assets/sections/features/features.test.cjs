const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const root = resolve(__dirname, '../../../..');
const read = file => readFileSync(resolve(root, file), 'utf8');

let section;
let excerpt;
let focusedRanges;
runInNewContext(read('presentation/sections/30-features.js'), {
  Deck: { registerSection(part) { section = part; } },
  Code: {
    block(source, { file }) {
      excerpt = { source, file };
      return '';
    },
    focus(_element, ranges) { focusedRanges = ranges; }
  }
});

const [reorder, , , , similarity, playlistScore] = section.slides;
const codePanel = {};
reorder.render({ querySelector: () => codePanel });

function readSeedExamples() {
  const file = 'prisma/seed.ts';
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ESNext);
  const declarations = source.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations]);
  // Run only the two data declarations. The seed entry point opens a DB connection.
  const data = ['reviews', 'playlists'].map(name => {
    const declaration = declarations.find(entry => entry.name.getText(source) === name);
    assert(declaration?.initializer, name);
    return `exports.${name} = ${declaration.initializer.getText(source)};`;
  }).join('\n');
  const exports = {};
  runInNewContext(ts.transpileModule(data, {}).outputText, { exports }, { filename: file });
  return exports;
}

function loadRecommendationCalculations() {
  const file = 'src/services/recommend.service.ts';
  const { outputText } = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const exports = {};
  const unusedImport = new Proxy({}, {
    get(_target, name) { assert.fail(`순수 계산 함수가 외부 의존성에 접근했습니다: ${String(name)}`); }
  });
  runInNewContext(outputText, { exports, require: () => unusedImport }, { filename: file });
  return exports;
}

const { reviews, playlists } = readSeedExamples();
const { computeSimilarity, scorePlaylist } = loadRecommendationCalculations();
const ratingsFor = owner => new Map(reviews.filter(review => review.owner === owner)
  .map(({ songId, rating }) => [songId, rating]));
const aRatings = ratingsFor('A');

test('순서 저장 발췌는 생략 표시 사이에 원본 함수의 모든 줄을 유지한다', () => {
  assert.equal(excerpt.file, 'src/services/playlist-order.service.ts');
  const lines = excerpt.source.split('\n');
  assert.equal(lines.shift(), '// ...');
  assert.equal(lines.pop(), '// ...');
  const original = read(excerpt.file).match(/^export async function reorderItems\(.*\n[\s\S]*?^}/m);
  assert(original, '원본 reorderItems 함수');
  assert.equal(lines.join('\n'), original[0]);
});

test('A–B와 A–D의 유사도와 중간 계산이 시드 별점으로 계산한 값과 같다', () => {
  for (const owner of ['B', 'D']) {
    const other = ratingsFor(owner);
    const differences = Array.from(aRatings)
      .filter(([songId]) => other.has(songId))
      .map(([songId, rating]) => Math.abs(rating - other.get(songId)));
    const average = differences.reduce((sum, value) => sum + value, 0) / differences.length;
    const displayedScore = similarity.html.match(new RegExp(`data-similarity="${owner}">([\\d.]+)</strong> · (통과|제외)`));
    const calculated = computeSimilarity(aRatings, other);
    assert(displayedScore, owner);
    assert.equal(displayedScore[1], calculated.toFixed(2), owner);
    assert.equal(displayedScore[2], calculated >= 0.5 ? '통과' : '제외', owner);
    assert(similarity.html.includes(`(${differences.join(' + ')}) ÷ ${differences.length} = ${average}</td>`), owner);
  }
});

test('플레이리스트 4의 새 곡 비율, 취향 적합도, 점수가 시드와 서비스 계산에 맞는다', () => {
  const playlist = playlists.find(({ id }) => id === 4);
  assert(playlist.isPublic && playlist.songs.length >= 3);
  const neighbor = computeSimilarity(aRatings, ratingsFor(playlist.owner));
  const result = scorePlaylist(playlist.songs, aRatings, neighbor);
  const ratings = playlist.songs.filter(songId => aRatings.has(songId)).map(songId => aRatings.get(songId));
  const average = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
  const newShare = result.newSongs / playlist.songs.length;
  const taste = (average - 1) / 4;

  for (const [field, expected] of [
    ['new-share', String(newShare)],
    ['taste', String(taste)],
    ['playlist-score', result.score.toFixed(3)]
  ]) {
    assert.equal(playlistScore.html.match(new RegExp(`data-${field}>([\\d.]+)</strong>`))?.[1], expected);
  }
  assert(playlistScore.html.includes(`${neighbor.toFixed(2)} × (0.6 × ${newShare} + 0.4 × ${taste})`));
});

test('단계 강조는 이전과 다음 이동 모두에서 현재 단계와 일치한다', () => {
  const reorderTargets = ['await lockPlaylist(', 'new Set(songIds)', 'await savePositions('];
  for (const slide of [reorder, similarity, playlistScore]) {
    const items = Array.from(slide.html.matchAll(/<[^>]+ data-feature-step>/g), () => new Map());
    assert.equal(items.length, slide.steps + 1);
    const elements = items.map(attributes => ({
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: name => attributes.delete(name)
    }));
    const panel = { querySelectorAll: () => elements, querySelector: () => codePanel };
    const forward = items.map((_, step) => step);

    for (const step of [...forward, ...forward.slice().reverse(), slide.steps]) {
      slide.onStep(panel, step);
      assert.deepEqual(items.map(item => item.get('aria-current')),
        items.map((_, index) => index === step ? 'step' : undefined));
      if (slide === reorder) {
        const focused = Array.from(focusedRanges, ([start, end]) =>
          excerpt.source.split('\n').slice(start - 1, end).join('\n')).join('\n');
        assert.deepEqual(reorderTargets.map(target => focused.includes(target)),
          reorderTargets.map((_, index) => index === step));
      }
    }
  }
});
