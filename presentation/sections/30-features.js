(() => {
  const styles = `
    <style>
      .features .slide-body { align-content: center; grid-auto-rows: auto; gap: var(--space-base); }
      .features .card-grid { display: grid; gap: var(--space-base); grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; }
      .features .feature-card {
        display: grid;
        align-content: start;
        gap: var(--space-sm);
        padding: var(--space-md);
        border-radius: var(--rounded-lg);
      }
      .features .feature-card p, .features .calculation p { word-break: keep-all; }
      .features .feature-card--compact { gap: var(--space-xxs); padding: var(--space-xs) var(--space-base); }
      .features :is(.feature-card, .calculation) code, .features .reference { font-size: 16px; }
      .features .reference, .features .description { color: var(--body); }
      .features .reference { display: block; }
      .features .status-ok { color: var(--semantic-success); }
      .features .status-error { color: var(--semantic-error); }
      .features .accent { color: var(--accent); }
      .features .reorder-source .code-line::before { display: none; }
      .features .slide-body:has(.reorder-source) { gap: var(--space-sm); }
      .features .reorder-source .code-block pre { padding-block: var(--space-xs); font-size: 15px; line-height: 1.32; }
      .features .sort-list { list-style: none; margin: 0; padding: 0; }
      .features .sort-list li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-xs);
        min-height: 45px;
        border-bottom: 1px solid var(--line);
      }
      .features .sort-list li:last-child { border-bottom: 0; }
      .features .sort-list small { flex: none; }
      .features .calculation {
        width: 100%;
        border-spacing: 0;
        border: 1px solid var(--line);
        border-radius: var(--rounded-lg);
        background: var(--surface-card);
        text-align: left;
        font-variant-numeric: tabular-nums;
      }
      .features .calculation :is(th, td) {
        padding: var(--space-sm) var(--space-base);
        border-bottom: 1px solid var(--line);
      }
      .features .calculation th { font-weight: 600; }
      .features .calculation th:first-child { border-inline-start: 4px solid transparent; }
      .features .calculation tbody tr:last-child > * { border-bottom-width: 0; }
      .features [aria-current="step"] { background: var(--surface-card-elevated); }
      .features .feature-card[aria-current="step"],
      .features tr[aria-current="step"] > th:first-child { border-inline-start-color: var(--accent); }
      .features .feature-card--compact { border-inline-start-width: 4px; }
    </style>`;

  const reorderFile = 'src/services/playlist-order.service.ts';
  const reorderSource = `// ...
export async function reorderItems(playlistId: number, songIds: number[]) {
  await prisma.$transaction(async (tx) => {
    await lockPlaylist(tx, playlistId);
    const items = await tx.playlistItem.findMany({ where: { playlistId }, select: { songId: true } });
    const currentIds = new Set(items.map(({ songId }) => songId));
    if (songIds.length !== currentIds.size || new Set(songIds).size !== songIds.length ||
        !songIds.every((songId) => currentIds.has(songId))) {
      throw new AppError(400, "VALIDATION_ERROR", "현재 수록곡을 빠짐없이 한 번씩 입력해 주세요.");
    }
    await savePositions(tx, playlistId, songIds);
  });
}
// ...`;
  const reorderFocus = [[[4, 4]], [[5, 10]], [[11, 11]]];

  const sortExample = new Map([
    [6, ['LETTER', '별점 없음']],
    [1, ['APARECIUM', '5점']],
    [2, ['On the street (feat. ASH ISLAND)', '4점']],
    [4, ['Think About You', '5점']]
  ]);

  function sortCard(title, songIds) {
    const songs = songIds.map(id => {
      const [song, rating] = sortExample.get(id);
      const color = rating === '5점' ? 'accent' : 'description';
      return `<li><span>${song}</span><small class="${color}">${rating}</small></li>`;
    }).join('');
    return `<article class="feature-card"><h3>${title}</h3><ol class="sort-list">${songs}</ol></article>`;
  }

  function layout(title, subtitle, body) {
    return `${styles}
      <div class="slide-layout features">
        <header class="slide-header">
          <h2>${title}</h2>
          <p class="slide-subtitle">${subtitle}</p>
        </header>
        <div class="slide-body">${body}</div>
      </div>`;
  }

  function highlightStep(el, step) {
    for (const [index, item] of el.querySelectorAll('[data-feature-step]').entries()) {
      if (index === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    }
  }

  const recommendationsApi = '<code>GET /api/recommendations/playlists</code>';
  const recommendationsStatus = '<strong class="status-ok">200</strong> 추천 응답 · <strong class="status-error">401</strong> 미로그인 (<code>requireAuth</code>)';

  Deck.registerSection({
    id: 'features',
    order: 30,
    title: '부록: 고유 기능',
    minutes: 0,
    slides: [
      {
        title: '① 순서 저장',
        html: layout('① 순서 저장', '<code>PATCH /api/playlists/:id/order</code> · 화면에 표시된 곡 ID를 새 순서대로 전송', `
          <div class="reorder-source"></div>
          <div class="card-grid">
            <article class="feature-card feature-card--compact" data-feature-step>
              <h3>목록 행 잠금</h3><p><code>lockPlaylist</code>로 동시 변경을 직렬화</p>
            </article>
            <article class="feature-card feature-card--compact" data-feature-step>
              <h3>수록곡 집합 확인</h3><p>누락·중복·미수록 곡이 있으면 <strong class="status-error">400</strong></p>
            </article>
            <article class="feature-card feature-card--compact" data-feature-step>
              <h3>새 순서 저장</h3><p><code>position</code>에 0부터 저장하고 <strong class="status-ok">200</strong></p>
            </article>
          </div>
          <small class="reference"><code>playlists.controller.ts</code> · <code>reorderPlaylist</code>가 수정한 목록 반환 · <span class="status-error">401</span> 미로그인 · <span class="status-error">403</span> 소유자 아님 · <span class="status-error">404</span> 목록 없음</small>`),
        render(el) {
          el.querySelector('.reorder-source').innerHTML = Code.block(reorderSource, { file: reorderFile });
        },
        steps: reorderFocus.length - 1,
        onStep(el, step) {
          highlightStep(el, step);
          Code.focus(el.querySelector('.reorder-source'), reorderFocus[step]);
        },
        notes: '질의응답용. lockPlaylist의 SELECT … FOR UPDATE로 목록 행을 잠급니다. 배열 길이, 중복 여부, 각 ID의 수록 여부를 확인한 다음 savePositions가 position을 0부터 저장합니다. playlists.controller.ts의 reorderPlaylist가 상세 형식의 { playlist }를 200으로 반환합니다.'
      },
      {
        title: '① 자동 정렬',
        html: layout('① 자동 정렬', '<code>POST /api/playlists/:id/sort</code> · 제목 · 가수 · 내 별점 · 평균 별점', `
          <p>시드 곡 4개를 골라 A가 남긴 별점으로 정렬</p>
          <div class="card-grid">
            ${sortCard('정렬 전', [6, 1, 2, 4])}
            ${sortCard('오름차순', [2, 1, 4, 6])}
            ${sortCard('내림차순', [1, 4, 2, 6])}
          </div>
          <p><strong class="accent">같은 5점끼리는 기존 순서</strong>를 유지하고, <strong>별점 없는 곡은 양쪽 모두 맨 뒤</strong>에 둡니다.</p>
          <div class="reference">
            <p><code>playlist-order.service.ts</code> · <code>sortItems</code>가 순서를 저장 → <strong class="status-ok">200</strong> 정렬된 목록</p>
            <p><code>playlist.validator.ts</code> · <code>playlistSortRules</code> → <strong class="status-error">400</strong> 잘못된 기준·방향 · <span class="status-error">401</span> 미로그인 · <span class="status-error">403</span> 소유자 아님 · <span class="status-error">404</span> 목록 없음</p>
          </div>`),
        notes: '질의응답용. playlists.controller.ts의 sortPlaylist가 방향을 생략하면 asc를 사용합니다. sortItems는 제목과 가수에 localeCompare의 한국어 로캘을 적용합니다. 별점 비교는 빈 값을 먼저 처리한 뒤에만 정렬 방향을 적용하고, 동점에서는 0을 반환해 기존 position 순서를 유지합니다. 정렬 결과도 position에 저장합니다.'
      },
      {
        title: '② 중복 곡 차단',
        html: layout('② 중복 곡 차단', '<code>POST /api/playlists/:id/items</code> · 같은 목록에 같은 곡을 한 번만 담을 수 있습니다.', `
          <div class="card-grid">
            <article class="feature-card">
              <h3>등록 전 중복 조회</h3>
              <span class="reference"><code>playlists.controller.ts</code> · <code>addItem</code></span>
              <p>목록 행을 잠근 뒤 <code>playlistId</code>와 <code>songId</code> 조합을 조회합니다.</p>
              <p><strong class="status-error">409</strong> 이미 수록된 곡<br><strong class="status-ok">201</strong> 처음 담은 곡은 목록 끝에 저장</p>
            </article>
            <article class="feature-card">
              <h3>저장할 때 DB 유일 조건</h3>
              <span class="reference"><code>prisma/schema.prisma</code> · <code>PlaylistItem</code></span>
              <p><code>@@unique([playlistId, songId])</code></p>
              <p>중복 키로 저장을 시도하면 DB가 거부합니다.<br><code>errorHandler.ts</code>의 <code>errorHandler</code>가 <code>P2002</code>를 <strong class="status-error">409</strong>로 변환합니다.</p>
            </article>
          </div>
          <small class="reference"><span class="status-error">400</span> ID 형식 오류 · <span class="status-error">401</span> 미로그인 · <span class="status-error">403</span> 소유자 아님 · <span class="status-error">404</span> 목록 또는 곡 없음</small>`),
        notes: '질의응답용. addItem은 트랜잭션에서 lockPlaylist, 곡 존재 확인, 중복 조회를 거칩니다. 처음 담으면 최대 position에 1을 더해 저장하고 { item }을 201로 반환합니다. 같은 플레이리스트의 담기 요청은 행 잠금으로 직렬화되고, 복합 유일 조건은 중복 저장에 대한 DB 차원의 보장입니다.'
      },
      {
        title: '③ 리뷰와 평균 별점',
        html: layout('③ 리뷰와 평균 별점', '<code>POST /api/songs/:id/reviews</code> · 사용자 한 명이 같은 곡에 리뷰 한 건', `
          <div class="card-grid">
            <article class="feature-card">
              <h3>입력 검증</h3>
              <span class="reference"><code>review.validator.ts</code><br><code>ratingRule</code></span>
              <p>별점은 숫자이며 1~5 사이의 정수여야 합니다.</p>
              <p><strong class="status-error">400</strong> 범위를 벗어나거나 정수가 아닌 별점</p>
            </article>
            <article class="feature-card">
              <h3>리뷰 등록</h3>
              <span class="reference"><code>reviews.controller.ts</code><br><code>createReview</code></span>
              <p><code>userId</code>와 <code>songId</code>로 기존 리뷰를 찾습니다.</p>
              <p><strong class="status-error">409</strong> 같은 사용자의 리뷰가 있음<br><strong class="status-ok">201</strong> 새 리뷰 등록</p>
            </article>
            <article class="feature-card">
              <h3>조회할 때 집계</h3>
              <span class="reference"><code>rating.service.ts</code><br><code>getRatingStats</code></span>
              <p>저장된 개별 별점으로 곡마다 평균과 리뷰 수를 계산합니다.</p>
              <p>시드 1번 곡은 <strong class="accent">평균 3.7 · 리뷰 3건</strong><br><small>(5 + 5 + 1) ÷ 3, 소수 첫째 자리 반올림</small></p>
            </article>
          </div>
          <small class="reference">리뷰 등록 · <span class="status-error">401</span> 미로그인 · <span class="status-error">404</span> 곡 없음 <span aria-hidden="true">　|　</span> <code>GET /api/songs/:id</code> · <span class="status-ok">200</span> 평균과 리뷰 수 포함</small>`),
        notes: '질의응답용. reviews.routes.ts에서 별점을 먼저 검증한 뒤 createReview가 중복을 조회합니다. 같은 사용자·곡의 동시 등록도 DB 유일 조건과 errorHandler에서 409로 처리됩니다. 평균 필드에 값을 저장하지 않고 getRatingStats가 review.groupBy로 집계합니다. 리뷰가 없는 곡은 평균 null, 개수 0입니다.'
      },
      {
        title: '④ 추천 1 — 비슷한 사용자 찾기',
        html: layout('④ 추천 1 — 비슷한 사용자 찾기', `${recommendationsApi} · 둘 다 리뷰한 곡의 별점을 비교`, `
          <p>유사도 = (1 − 곡별 별점 차이의 평균 ÷ 4) × min(공통 곡 수, 5) ÷ 5</p>
          <table class="calculation" aria-label="시드 사용자의 유사도 계산">
            <thead><tr><th scope="col">계산 단계</th><th scope="col">시드 A–B</th><th scope="col">시드 A–D</th></tr></thead>
            <tbody>
              <tr data-feature-step><th scope="row">공통 곡 수 <small class="description">· 2곡부터 비교</small></th><td>5곡</td><td>4곡</td></tr>
              <tr data-feature-step><th scope="row">평균 차이 <small class="description">· 곡마다 절댓값</small></th><td>(0 + 1 + 0 + 1 + 0) ÷ 5 = 0.4</td><td>(4 + 3 + 3 + 4) ÷ 4 = 3.5</td></tr>
              <tr data-feature-step><th scope="row">공통 곡 수 반영 <small class="description">· 최대 5곡 반영</small></th><td>min(5, 5) ÷ 5 = 1</td><td>min(4, 5) ÷ 5 = 0.8</td></tr>
              <tr data-feature-step><th scope="row">유사도와 이웃 선정</th><td>(1 − 0.4 ÷ 4) × 1 = <strong class="status-ok" data-similarity="B">0.90</strong> · 통과</td><td>(1 − 3.5 ÷ 4) × 0.8 = <strong class="description" data-similarity="D">0.10</strong> · 제외</td></tr>
            </tbody>
          </table>
          <p><strong class="accent">유사도 0.5 이상</strong>인 사용자 중 점수가 높은 순으로 최대 10명을 이웃으로 선정합니다.</p>
          <small class="reference"><code>recommend.service.ts</code> · <code>computeSimilarity</code>, <code>findNeighbors</code> <span aria-hidden="true">　|　</span> ${recommendationsStatus}</small>`),
        steps: 3,
        onStep: highlightStep,
        notes: '질의응답용. computeSimilarity가 곡별 별점 차이의 절댓값을 더합니다. 4는 1~5점 사이의 최대 차이입니다. 공통 곡이 많을수록 결과에 더 큰 비중을 주되 5곡에서 가중치가 1이 됩니다. findNeighbors는 내 리뷰가 2개 미만이면 바로 종료하고, 유사도가 같은 사용자는 ID 오름차순으로 정렬합니다.'
      },
      {
        title: '④ 추천 2 — 플레이리스트 점수',
        html: layout('④ 추천 2 — 플레이리스트 점수', `${recommendationsApi} · 이웃의 공개 목록 중 수록곡 3곡 이상`, `
          <p>시드 플레이리스트 4 <strong>함께 듣고 싶은 노래</strong> · B의 목록, A 기준</p>
          <table class="calculation" aria-label="시드 플레이리스트 4의 추천 점수 계산">
            <tbody>
              <tr data-feature-step>
                <th scope="row">새 곡 비율</th>
                <td>내가 리뷰하지 않은 곡의 비율 <small class="description">· 곡 12, 13</small></td>
                <td>2곡 ÷ 4곡 = <strong data-new-share>0.5</strong></td>
              </tr>
              <tr data-feature-step>
                <th scope="row">취향 적합도</th>
                <td>내가 리뷰한 수록곡의 평균 별점을 0~1로 환산 <small class="description">· 곡 1, 2</small></td>
                <td>평균 (5 + 4) ÷ 2 = 4.5<br>(4.5 − 1) ÷ 4 = <strong data-taste>0.875</strong></td>
              </tr>
              <tr data-feature-step>
                <th scope="row">플레이리스트 점수</th>
                <td>유사도 × (0.6 × 새 곡 비율 + 0.4 × 취향 적합도)</td>
                <td>0.90 × (0.6 × 0.5 + 0.4 × 0.875)<br>= <strong class="status-ok" data-playlist-score>0.585</strong> · 1위</td>
              </tr>
            </tbody>
          </table>
          <p>이웃의 추천 결과가 비면 수록곡 평균 별점이 높은 다른 사용자의 공개 목록을 추천합니다.</p>
          <small class="reference"><code>recommend.service.ts</code> · <code>scorePlaylist</code>, <code>recommendPlaylists</code> <span aria-hidden="true">　|　</span> ${recommendationsStatus}</small>`),
        steps: 2,
        onStep: highlightStep,
        notes: '질의응답용. 내가 리뷰한 수록곡이 하나도 없으면 취향 적합도는 0.5입니다. 추천 점수 내림차순으로 최대 5개를 반환하며 점수가 같으면 플레이리스트 ID가 작은 것이 먼저입니다. 추천 결과가 비면 다른 사용자의 공개 목록 중 3곡 이상을 대상으로, 리뷰가 있는 수록곡의 곡별 평균을 다시 평균 내어 순위를 매깁니다.'
      }
    ]
  });
})();
