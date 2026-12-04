(() => {
  const styles = `
    <style>
      .architecture .slide-body { align-content: center; grid-auto-rows: auto; }
      .architecture .path-rows { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--space-xs); }
      .architecture .path-rows li {
        display: grid;
        grid-template-columns: 158px 340px 1fr;
        align-items: center;
        gap: var(--space-base);
        min-height: 55px;
        padding: var(--space-xs) var(--space-base);
        border: 1px solid var(--line);
        border-inline-start: 4px solid var(--line);
        border-radius: var(--rounded-md);
        background: var(--surface-card);
      }
      .architecture .path-rows [aria-current="step"] {
        border-inline-start-color: var(--accent);
        background: var(--surface-card-elevated);
      }
      .architecture .path-rows code, .architecture .path-rows small { color: var(--body); }
      .architecture .path-rows .status-ok { color: var(--semantic-success); }
      .architecture .path-rows .status-error { color: var(--semantic-error); }
      .architecture .inspection li { grid-template-columns: 158px 420px 1fr; }
      .architecture .error-shape { color: var(--body); }
      .architecture .error-shape code { color: var(--ink); font-size: 18px; }
      .architecture .login-body {
        grid-template-columns: minmax(0, 804px) minmax(0, 1fr);
        align-items: start;
      }
      .architecture .session {
        display: grid;
        gap: var(--space-base);
        padding: var(--space-md);
        border: 1px solid var(--line);
        border-radius: var(--rounded-lg);
        background: var(--surface-card);
      }
      .architecture .session p { word-break: keep-all; }
      .architecture .session code { font-size: 16px; }
      .architecture .model-body { gap: var(--space-sm); }
      .architecture .model-graph .anim-node-label { font-size: 22px; }
      /* Keep the two vertical and two diagonal labels clear of their lines. */
      .architecture .model-graph .anim-edge-label:nth-of-type(1) { transform: translateX(80px); }
      .architecture .model-graph .anim-edge-label:nth-of-type(5) { transform: translateX(-75px); }
      .architecture .model-graph .anim-edge-label:nth-of-type(3),
      .architecture .model-graph .anim-edge-label:nth-of-type(4) { transform: translateY(-15px); }
      .architecture .constraints { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-base); }
      .architecture .constraints p {
        padding: var(--space-xs) var(--space-base);
        border-inline-start: 3px solid var(--accent);
        background: var(--surface-card);
      }
      .architecture .constraints code { color: var(--ink); font-size: 16px; }
      .architecture .constraints small { color: var(--body); }
      .architecture .api-body { gap: var(--space-sm); }
      .architecture .api-table { width: 100%; border-collapse: collapse; text-align: left; }
      .architecture .api-table th, .architecture .api-table td {
        padding: var(--space-xxs) var(--space-sm);
        border-bottom: 1px solid var(--line);
        vertical-align: top;
        line-height: 1.38;
      }
      .architecture .api-table thead { background: var(--surface-card-elevated); }
      .architecture .api-table thead th, .architecture .api-table td { font-size: 16px; }
      .architecture .api-table tbody th { width: 210px; font-weight: 500; word-break: keep-all; }
      .architecture .api-table .entries > * { display: block; }
      .architecture .api-table .file { color: var(--accent); }
      .architecture .api-table .query, .architecture .api-table .reason { color: var(--body); }
      .architecture .api-table .api { white-space: nowrap; }
      .architecture .api-table .api, .architecture .api-table tbody td:last-child {
        padding-top: calc(var(--space-xxs) + 1.38em);
      }
    </style>`;

  const loginSource = `// ...
    const user = await prisma.user.findUnique({
      where: { email },
      select: { ...publicUserFields, passwordHash: true },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return done(null, false);
    }
// ...
passport.serializeUser((user, done) => done(null, user.id));`;
  const loginFocus = [[[2, 5]], [[7, 9]], [[11, 11]]];

  const models = [
    { id: 'User', x: 386, y: 16, w: 168, h: 64, label: 'User' },
    { id: 'Song', x: 386, y: 246, w: 168, h: 64, label: 'Song' },
    { id: 'Playlist', x: 905, y: 16, w: 204, h: 64, label: 'Playlist' },
    { id: 'PlaylistItem', x: 905, y: 246, w: 204, h: 64, label: 'PlaylistItem' },
    { id: 'Review', x: 12, y: 131, w: 168, h: 64, label: 'Review' }
  ];
  const required = '1 → 0..N · Cascade';
  const relations = [
    { from: 'User', to: 'Song', label: '0..1 → 0..N · SetNull' },
    { from: 'User', to: 'Playlist', label: required },
    { from: 'User', to: 'Review', label: required },
    { from: 'Song', to: 'Review', label: required },
    { from: 'Playlist', to: 'PlaylistItem', label: required },
    { from: 'Song', to: 'PlaylistItem', label: required }
  ];

  function layout(title, subtitle, body, bodyClass = '') {
    return `${styles}
      <div class="slide-layout architecture">
        <header class="slide-header">
          <h2>${title}</h2>
          ${subtitle ? `<p class="slide-subtitle">${subtitle}</p>` : ''}
        </header>
        <div class="slide-body ${bodyClass}">${body}</div>
      </div>`;
  }

  function pointToRow(el, step) {
    for (const [index, row] of el.querySelectorAll('.path-rows li').entries()) {
      if (index === step) row.setAttribute('aria-current', 'step');
      else row.removeAttribute('aria-current');
    }
  }

  Deck.registerSection({
    id: 'architecture',
    order: 20,
    title: '부록: 구조와 기본 기능',
    minutes: 0,
    slides: [
      {
        title: '요청 한 건의 이동',
        html: layout('요청 한 건의 이동', '<code>POST /api/playlists</code> · 새 플레이리스트 등록', `
          <ol class="path-rows">
            <li><strong>브라우저</strong><small><code data-file="public/js/playlist-form.js">playlist-form.js</code></small><span>폼의 제목·설명·공개 여부를 전송</span></li>
            <li><strong>라우터</strong><small><code data-file="src/routes/playlists.routes.ts">playlists.routes.ts</code></small><span>로그인과 등록 입력을 검사</span></li>
            <li><strong>컨트롤러</strong><small><code data-file="src/controllers/playlists.controller.ts">playlists.controller.ts</code></small><span><code>createPlaylist</code>가 로그인 사용자의 ID를 추가</span></li>
            <li><strong>Prisma</strong><small><code data-file="src/config/prisma.ts">config/prisma.ts</code></small><span>공유 클라이언트의 <code>prisma.playlist.create</code> 실행</span></li>
            <li><strong>PostgreSQL</strong><small><code data-file="prisma/schema.prisma">prisma/schema.prisma</code></small><span><code>Playlist</code> 행 저장</span></li>
            <li><strong>응답</strong><small><code data-file="src/controllers/playlists.controller.ts">playlists.controller.ts</code></small><span><strong class="status-ok">201 Created</strong> · <code>{ playlist }</code> 반환</span></li>
          </ol>`),
        steps: 5,
        onStep: pointToRow,
        notes: '질의응답용. submitPlaylist가 api.js의 api를 호출하면 /api가 붙습니다. createPlaylist는 검증된 입력과 req.user.id로 저장하고, 소유자 이름과 수록곡 수를 담아 201을 보냅니다. 브라우저는 응답의 playlist.id로 상세 화면을 엽니다.'
      },
      {
        title: '요청 검사 순서',
        html: layout('요청 검사 순서', '<code>PATCH /api/playlists/:id</code> · 라우터에 들어온 요청', `
          <ol class="path-rows inspection">
            <li><strong>로그인</strong><code>requireAuth</code><span><strong class="status-error">401</strong> 세션 없음</span></li>
            <li><strong>ID 형식</strong><code>idParam("id") → validate</code><span><strong class="status-error">400</strong> ID가 유효 범위의 정수가 아님</span></li>
            <li><strong>존재·소유권</strong><code>requirePlaylistOwner</code><span><strong class="status-error">404</strong> 대상 없음 · <strong class="status-error">403</strong> 소유자 아님</span></li>
            <li><strong>본문</strong><code>playlistUpdateRules → validate</code><span><strong class="status-error">400</strong> 수정 필드 없음 또는 값 오류</span></li>
            <li><strong>컨트롤러</strong><code>updatePlaylist</code><span><strong class="status-ok">200</strong> 수정한 <code>{ playlist }</code></span></li>
          </ol>
          <p class="error-shape">실패 지점에서 중단 → <code data-file="src/middlewares/errorHandler.ts">errorHandler.ts</code> → <code>{ error: { code, message } }</code><br>
            <small>입력 검증 오류에는 <code>details</code>도 포함됩니다.</small>
          </p>`),
        steps: 4,
        onStep: pointToRow,
        notes: '질의응답용. playlists.routes.ts가 검사 순서를 정합니다. requirePlaylistOwner는 ownership.ts의 findOwnedPlaylist를 호출합니다. 다른 사람 소유의 목록에 잘못된 본문을 보내면 소유권 검사에서 403이 먼저 나옵니다. 이 흐름은 JSON 파싱이 끝나고 라우터에 진입한 뒤부터입니다.'
      },
      {
        title: '로그인과 세션',
        html: layout('로그인과 세션', '이메일로 계정을 찾고, 비밀번호를 확인한 뒤 사용자 ID를 저장합니다.', `
          <div class="login-source"></div>
          <aside class="session">
            <h3>세션에 남는 값</h3>
            <p><code>user.id</code>만 저장합니다.</p>
            <p>다음 요청에서 <code>deserializeUser</code>가 ID로 사용자를 조회합니다.</p>
            <p><code data-file="src/app.ts">src/app.ts</code>는 기본 <code>MemoryStore</code>를 씁니다. 서버를 재시작하면 로그인이 풀립니다.</p>
          </aside>`, 'login-body'),
        render(el) {
          const source = el.querySelector('.login-source');
          source.dataset.file = 'src/config/passport.ts';
          source.innerHTML = Code.block(loginSource, { file: 'src/config/passport.ts' });
        },
        steps: loginFocus.length - 1,
        onStep(el, step) {
          Code.focus(el.querySelector('.login-source'), loginFocus[step]);
        },
        notes: '질의응답용. passport-local은 이메일을 키로 사용합니다. 계정이 없거나 bcrypt.compare가 실패하면 로그인 컨트롤러가 401을 반환합니다. 성공하면 req.logIn이 호출되고 serializeUser가 ID를 세션에 저장합니다.'
      },
      {
        title: '데이터 모델',
        html: layout('데이터 모델', '<code data-file="prisma/schema.prisma">prisma/schema.prisma</code> · 플레이리스트와 곡은 수록 항목으로 연결', `
          <div class="model-graph" aria-label="User는 Playlist와 Review를 여러 건 가질 수 있습니다. Song의 등록자는 없거나 한 명입니다. Song과 Playlist는 PlaylistItem을 여러 건 가질 수 있고, Song에는 Review가 여러 건 달릴 수 있습니다."></div>
          <div class="constraints">
            <p><strong>PlaylistItem</strong><br><code>@@unique([playlistId, songId])</code><br><small><code>position</code>에 목록 안의 순서를 저장</small></p>
            <p><strong>Review</strong><br><code>@@unique([userId, songId])</code><br><small>사용자마다 같은 곡에 리뷰 한 건</small></p>
          </div>`, 'model-body'),
        render(el) {
          Anim.diagram(el.querySelector('.model-graph'), {
            viewBox: '0 0 1136 326', nodes: models, edges: relations
          });
        },
        notes: '질의응답용. 관계선은 부모에서 자식으로 향합니다. Song의 등록자만 선택 관계이며, 등록 계정을 삭제하면 createdById가 비워집니다. 나머지 관계의 자식 레코드는 부모 삭제 시 함께 삭제됩니다. position은 0부터 저장하고 상세 조회는 position, id 오름차순입니다.'
      },
      {
        title: '기본 기능 구현 위치',
        html: layout('기본 기능 구현 위치', '', `
          <table class="api-table" aria-label="기본 기능 API와 구현 위치">
            <thead><tr><th scope="col">기능</th><th scope="col">API</th><th scope="col">구현 위치</th><th scope="col">거부 응답</th></tr></thead>
            <tbody>
              <tr>
                <th scope="row">가입·로그인·<br>로그아웃</th>
                <td class="entries api"><code>POST /api/auth/signup</code><code>POST /api/auth/login</code><code>POST /api/auth/logout</code></td>
                <td class="entries"><code class="file" data-file="src/controllers/auth.controller.ts">auth.controller.ts</code><code>signup</code><code>login</code><code>logout</code></td>
                <td class="entries"><span>400 입력 · 409 이메일 중복</span><span>400 입력 · 401 인증 실패</span><span>401 미로그인</span></td>
              </tr>
              <tr>
                <th scope="row">곡 등록·수정·삭제</th>
                <td class="entries api"><code>POST /api/songs</code><code>PATCH /api/songs/:id</code><code>DELETE /api/songs/:id</code></td>
                <td class="entries"><code class="file" data-file="src/controllers/songs.controller.ts">songs.controller.ts</code><code>createSong</code><code>updateSong</code><code>deleteSong</code></td>
                <td class="entries"><span>400 입력 · 401 · 409 곡 중복</span><span>400 입력·ID · 401 · 403 · 404</span><span>400 ID · 401 · 403 · 404</span></td>
              </tr>
              <tr>
                <th scope="row">곡 검색과 정렬</th>
                <td class="entries api"><code>GET /api/songs</code><code class="query">q · artist · sort</code></td>
                <td class="entries"><code class="file" data-file="src/controllers/songs.controller.ts">songs.controller.ts</code><code>listSongs</code></td>
                <td class="entries"><span>400 쿼리 값 오류</span></td>
              </tr>
              <tr>
                <th scope="row">플레이리스트<br>등록·조회·수정·삭제</th>
                <td class="entries api"><code>POST /api/playlists</code><code>GET /api/playlists</code><code>GET /api/playlists/:id</code><code>PATCH /api/playlists/:id</code><code>DELETE /api/playlists/:id</code></td>
                <td class="entries"><code class="file" data-file="src/controllers/playlists.controller.ts">playlists.controller.ts</code><code>createPlaylist</code><code>listPlaylists</code><code>getPlaylist</code><code>updatePlaylist <span class="reason">(isPublic)</span></code><code>deletePlaylist</code></td>
                <td class="entries"><span>400 입력 · 401</span><span>400 쿼리 · 401</span><span>400 ID · 401 · 403 비공개 · 404</span><span>400 입력·ID · 401 · 403 · 404</span><span>400 ID · 401 · 403 · 404</span></td>
              </tr>
            </tbody>
          </table>
          <p><small>401 미로그인 · 403 권한 없음 · 404 대상 없음. 공개 여부는 등록·수정 시 <code>isPublic</code>으로 지정합니다.</small></p>`, 'api-body'),
        notes: '질의응답용. 곡의 수정·삭제는 requireSongOwner, 플레이리스트의 수정·삭제는 requirePlaylistOwner가 앞에서 막습니다. getPlaylist는 ownership.ts의 findViewablePlaylist로 내 목록 또는 공개 목록만 허용합니다. listSongs는 q로 제목·가수를 부분 검색하고 artist로 가수명을 정확히 검색합니다. sort는 title, artist, newest, rating을 지원합니다.'
      }
    ]
  });
})();
