const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdir, writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');


const expectedParts = [
  ['intro', 0, '소개', 3, 20 / 60],
  ['closing', 10, '마무리', 1, 10 / 60],
  ['architecture', 20, '부록: 구조와 기본 기능', 5, 0],
  ['features', 30, '부록: 고유 기능', 6, 0]
];

function observeSections() {
  window.registeredSections = new Map();
  Object.defineProperty(window, 'Deck', {
    configurable: true,
    set(deck) {
      Object.defineProperty(window, 'Deck', { value: deck });
      const register = deck.registerSection.bind(deck);
      deck.registerSection = section => {
        window.registeredSections.set(section.id, section);
        register(section);
      };
    }
  });

  if (location.search === '?test=appendix') {
    document.addEventListener('DOMContentLoaded', () => {
      Deck.registerSection({
        id: 'test-appendix',
        order: 1000,
        title: '검사용 부록',
        minutes: 0,
        slides: [{
          title: '단계 복원 검사',
          html: '<div class="slide-layout"><header class="slide-header"><h2>단계 복원 검사</h2></header><div class="slide-body"><p></p></div></div>',
          notes: '질의응답용.',
          steps: 2,
          onStep(el, step) {
            el.querySelector('p').textContent = '상태 ' + step;
          }
        }, {
          title: '다음 장',
          html: '<div class="slide-layout"><header class="slide-header"><h2>다음 장</h2></header><div class="slide-body"><p>본문</p></div></div>',
          notes: '질의응답용.'
        }]
      });
    });
  }
}

function slideLayoutProblems() {
  const problems = [];
  const slide = document.querySelector('#slide');
  const bounds = slide.getBoundingClientRect();
  const overflows = (rect, limit) => rect.left < limit.left - 1 || rect.top < limit.top - 1 ||
    rect.right > limit.right + 1 || rect.bottom > limit.bottom + 1;

  for (const element of [slide, ...slide.querySelectorAll('*')]) {
    if (!(element instanceof HTMLElement) || !element.clientWidth || !element.clientHeight) continue;
    const style = getComputedStyle(element);
    const overflowsX = style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1;
    const overflowsY = style.overflowY !== 'visible' && element.scrollHeight > element.clientHeight + 1;
    if (overflowsX || overflowsY) {
      problems.push('요소 넘침: ' + (element.className || element.tagName));
    }
  }

  const textNodes = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = textNodes.nextNode(); node; node = textNodes.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent.trim() || getComputedStyle(parent).visibility !== 'visible') continue;
    range.selectNodeContents(node);

    for (const rect of range.getClientRects()) {
      if (overflows(rect, bounds)) {
        problems.push('슬라이드 밖 글자: ' + node.textContent.trim());
        break;
      }
      for (let ancestor = parent; ancestor !== slide; ancestor = ancestor.parentElement) {
        if (!(ancestor instanceof HTMLElement) || !ancestor.clientWidth || !ancestor.clientHeight) continue;
        const style = getComputedStyle(ancestor);
        const box = ancestor.getBoundingClientRect();
        const containsText = ancestor.matches('.slide-body, .feature-card, .small-card');
        const clipsX = (containsText || style.overflowX !== 'visible') &&
          (rect.left < box.left - 1 || rect.right > box.right + 1);
        const clipsY = (containsText || style.overflowY !== 'visible') &&
          (rect.top < box.top - 1 || rect.bottom > box.bottom + 1);
        if (clipsX || clipsY) {
          problems.push('요소에 잘린 글자: ' + node.textContent.trim());
          break;
        }
      }
    }
  }

  for (const label of slide.querySelectorAll('.anim-node-label, .anim-edge-label')) {
    const fontSize = parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM().a;
    const rect = label.getBoundingClientRect();
    const nodeBox = label.closest('.anim-node')?.querySelector('rect').getBoundingClientRect();
    if (fontSize < 14 || overflows(rect, nodeBox ?? bounds)) problems.push('그림 라벨: ' + label.textContent);
  }
  return problems;
}

async function main() {
  const [, , binary, ...chromeFlags] = process.argv;
  assert(binary, 'Chrome 실행 파일 경로를 입력하세요.');

  const chrome = spawn(binary, [
    ...chromeFlags, '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-pipe'
  ], { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });
  const [input, output] = chrome.stdio.slice(3);
  const pending = new Map();
  const events = [];
  let messageId = 0;
  let buffer = '';
  let chromeError;
  const timeout = setTimeout(() => {
    chrome.kill();
    console.error('Chrome 테스트 시간 초과');
    process.exitCode = 1;
  }, 55000);

  function failPending(error) {
    chromeError = error;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  }

  chrome.on('error', failPending);
  chrome.on('exit', (code, signal) => failPending(new Error('Chrome 종료: ' + (code ?? signal))));
  input.on('error', failPending);
  output.setEncoding('utf8');
  output.on('data', data => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (!message.id) {
        events.push(message);
        continue;
      }
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
  });

  function call(method, params, sessionId) {
    if (chromeError) return Promise.reject(chromeError);
    return new Promise((resolve, reject) => {
      const id = ++messageId;
      pending.set(id, { resolve, reject });
      input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  try {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => call(method, params, sessionId);
    const run = async expression => {
      const { result, exceptionDetails } = await page('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true
      });
      assert(!exceptionDetails, exceptionDetails?.exception?.description ?? exceptionDetails?.text);
      return result.value;
    };
    const setViewport = (width, height) => page('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false
    });
    const key = async (value, code = value, windowsVirtualKeyCode) => {
      await page('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code, windowsVirtualKeyCode });
      await page('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code, windowsVirtualKeyCode });
    };
    const jump = async index => {
      for (const digit of String(index)) await key(digit, 'Digit' + digit, 48 + Number(digit));
      await key('Enter', 'Enter', 13);
    };
    const slideNumber = () => run("document.querySelector('#number').textContent");
    const slideText = () => run("document.querySelector('#slide').textContent.trim()");
    const expectNumber = async (index, total) => {
      assert.equal(await slideNumber(), index + ' / ' + total);
    };
    const loadEvents = () => events.filter(event => event.method === 'Page.loadEventFired').length;
    const load = async (method, params) => {
      const previous = loadEvents();
      const result = await page(method, params);
      assert(!result.errorText, result.errorText);
      for (let attempt = 0; loadEvents() === previous; attempt++) {
        if (chromeError) throw chromeError;
        assert(attempt < 100, '덱을 불러오는 데 시간이 초과됐습니다.');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      await run('document.fonts.ready.then(() => true)');
    };
    const settleAnimations = () => run(`(async () => {
      const slide = document.querySelector('#slide');
      while (true) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const animations = slide.getAnimations({ subtree: true })
          .filter(animation => animation.playState === 'running' &&
            Number.isFinite(animation.effect.getComputedTiming().endTime));
        if (!animations.length) return;
        await Promise.allSettled(animations.map(animation => animation.finished));
      }
    })()`);

    await page('Runtime.enable');
    await page('Page.enable');
    await page('Network.enable');
    await page('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
    });
    await page('Page.addScriptToEvaluateOnNewDocument', { source: '(' + observeSections + ')()' });
    const url = pathToFileURL(resolve(__dirname, '../index.html')).href;
    await setViewport(1280, 720);
    await load('Page.navigate', { url });

    const parts = await run(`[...registeredSections.values()].sort((a, b) => a.order - b.order)
      .map(({ id, order, title, minutes, slides }) => ({
        id, order, title, minutes, slides: slides.map(({ title, steps = 0, notes }) => ({ title, steps, notes }))
      }))`);
    assert.deepEqual(parts.map(({ id, order, title, minutes, slides }) => [id, order, title, slides.length, minutes]),
      expectedParts, '파트 순서, 장 수, 시간 배분');
    const allSlides = parts.flatMap(part => part.slides);
    const total = allSlides.length;
    for (const part of parts) {
      let noteSeconds = 0;
      for (const slide of part.slides) {
        if (part.minutes === 0) {
          assert.match(slide.notes, /^질의응답용\./, slide.title);
        } else {
          const duration = /^약 ([1-9]\d*)초\./.exec(slide.notes);
          assert(duration, slide.title + ' 노트는 "약 N초."로 시작해야 합니다.');
          noteSeconds += Number(duration[1]);
        }
      }
      assert.equal(noteSeconds, part.minutes * 60, part.title + ' 노트 시간 합계');
    }
    assert.deepEqual(allSlides.slice(0, 4).map(slide => /^약 (\d+)초\./.exec(slide.notes)?.[1]),
      ['6', '8', '6', '10'], '본 발표의 장별 시간');

    await expectNumber(1, total);
    await key('ArrowRight', 'ArrowRight', 39);
    await expectNumber(2, total);
    const featureText = await slideText();
    await key(' ', 'Space', 32);
    await expectNumber(3, total);
    assert.deepEqual(await run("[...document.querySelectorAll('.anim-node-label')].map(label => label.textContent)"),
      ['브라우저 · fetch', 'Express 라우터', '컨트롤러·서비스', 'Prisma', 'PostgreSQL']);
    assert.equal(await run("document.querySelectorAll('.anim-edge').length"), 4);
    assert.match(allSlides[2].notes, /시연을 시작/);
    await key('ArrowLeft', 'ArrowLeft', 37);
    await expectNumber(2, total);
    assert.equal(await slideText(), featureText);

    await key('o', 'KeyO', 79);
    assert.deepEqual(await run("[...document.querySelectorAll('#slide-list button')].map(button => button.textContent)"),
      allSlides.map(slide => slide.title));
    assert.equal(await run("document.querySelector('dialog').open"), true);
    await key('Escape', 'Escape', 27);
    await settleAnimations();
    assert.equal(await run("document.querySelector('dialog').open"), false);
    await key('o', 'KeyO', 79);
    await run("document.querySelectorAll('#slide-list button')[2].click()");
    await expectNumber(3, total);
    await key('n', 'KeyN', 78);
    assert.equal(await run("document.querySelector('#notes').hidden"), false);
    assert.equal(await run("document.querySelector('#notes').textContent"), allSlides[2].notes);
    await key('n', 'KeyN', 78);
    await key('t', 'KeyT', 84);
    assert.match(await run("document.querySelector('#timer').textContent"), /^전체 \d+:\d\d · 소개 \d+:\d\d \/ 00:20$/);
    await jump(4);
    assert.match(await run("document.querySelector('#timer').textContent"), /^전체 \d+:\d\d · 마무리 \d+:\d\d \/ 00:10$/);
    await key('End', 'End', 35);
    await expectNumber(total, total);
    await key('Home', 'Home', 36);
    await expectNumber(1, total);
    await run("document.querySelector('#slide h1').click()");
    await expectNumber(2, total);
    await jump(3);
    await load('Page.reload');
    await expectNumber(3, total);
    assert.equal(await run('location.hash'), '#slide-3');

    const stageSize = () => run(`(() => {
      const { width, height } = document.querySelector('#stage').getBoundingClientRect();
      return [width, height].map(Math.round);
    })()`);
    await setViewport(1000, 800);
    await settleAnimations();
    assert.deepEqual(await stageSize(), [1000, 563]);
    await setViewport(1280, 720);
    await settleAnimations();
    assert.deepEqual(await stageSize(), [1280, 720]);

    const captureDir = process.env.DECK_CAPTURE_DIR && resolve(process.env.DECK_CAPTURE_DIR, 'deck-final');
    if (captureDir) await mkdir(captureDir, { recursive: true });
    let checkedSteps = 0;
    for (const [position, { title, steps }] of allSlides.entries()) {
      const index = position + 1;
      await jump(index);
      for (let step = 0; step <= steps; step++) {
        if (step > 0) await key('ArrowRight', 'ArrowRight', 39);
        await expectNumber(index, total);
        await settleAnimations();
        assert.deepEqual(await run('(' + slideLayoutProblems + ')()'), [], title + ' ' + step + '단계');
        checkedSteps++;
      }
      if (captureDir) {
        const { data } = await page('Page.captureScreenshot', { format: 'png' });
        const filename = 'slide-' + String(index).padStart(2, '0') + '.png';
        await writeFile(resolve(captureDir, filename), Buffer.from(data, 'base64'));
      }
    }

    await load('Page.navigate', { url: url + '?test=appendix' });
    const testTotal = total + 2;
    await jump(testTotal - 1);
    await expectNumber(testTotal - 1, testTotal);
    assert.match(await slideText(), /상태 0$/);
    await key('t', 'KeyT', 84);
    assert.match(await run("document.querySelector('#timer').textContent"), /^전체 \d+:\d\d · 검사용 부록 \d+:\d\d$/);
    await key('ArrowRight', 'ArrowRight', 39);
    assert.match(await slideText(), /상태 1$/);
    await key('ArrowRight', 'ArrowRight', 39);
    assert.match(await slideText(), /상태 2$/);
    await key('ArrowRight', 'ArrowRight', 39);
    await expectNumber(testTotal, testTotal);
    await key('ArrowLeft', 'ArrowLeft', 37);
    await expectNumber(testTotal - 1, testTotal);
    assert.match(await slideText(), /상태 2$/);
    await key('ArrowLeft', 'ArrowLeft', 37);
    assert.match(await slideText(), /상태 1$/);
    await jump(testTotal - 1);
    assert.match(await slideText(), /상태 0$/);

    assert.deepEqual(events.filter(event => event.method === 'Runtime.exceptionThrown' ||
      (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error')), [], '콘솔 오류');
    const localRoot = new URL('./', url).href;
    const unexpected = events.filter(event => event.method === 'Network.requestWillBeSent' &&
      !event.params.request.url.startsWith(localRoot));
    assert.deepEqual(unexpected, [], '덱 디렉터리 외부 요청');
    if (captureDir) console.log('마지막 단계 캡처 ' + total + '장 · ' + captureDir);
    console.log('Chrome ' + total + '장 · ' + checkedSteps + '개 화면 상태 · 조작, 노트, 레이아웃, 오프라인 검사 통과');
  } finally {
    clearTimeout(timeout);
    chrome.kill();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
