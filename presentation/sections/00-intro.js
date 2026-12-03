(() => {
  const serviceName = '음악 플레이리스트 서비스';

  Deck.registerSection({
    id: 'intro',
    order: 0,
    title: '소개',
    minutes: 20 / 60,
    slides: [
      {
        title: serviceName,
        html: `
          <div class="slide-layout slide-layout--cover">
            <header class="slide-header"><h1>${serviceName}</h1></header>
            <div class="slide-body">
              <p class="slide-subtitle">곡을 담고, 순서를 정하고, 취향이 비슷한 사용자의 목록을 찾습니다.</p>
            </div>
          </div>`,
        notes: '약 6초. 곡을 모아 듣고, 별점을 바탕으로 다른 사람의 목록도 찾아보는 서비스입니다.'
      },
      {
        title: '고유 기능',
        html: `
          <div class="slide-layout">
            <header class="slide-header"><h2>고유 기능</h2></header>
            <ol class="slide-body slide-body--grid feature-list" role="list">
              <li class="feature-card">
                <span class="feature-number" aria-hidden="true">①</span>
                <p>수록 순서 저장과 자동 정렬</p>
              </li>
              <li class="feature-card">
                <span class="feature-number" aria-hidden="true">②</span>
                <p>같은 목록에 같은 곡 중복 담기 차단</p>
              </li>
              <li class="feature-card">
                <span class="feature-number" aria-hidden="true">③</span>
                <p>곡별 한 사람당 리뷰 한 건과 평균 별점</p>
              </li>
              <li class="feature-card">
                <span class="feature-number" aria-hidden="true">④</span>
                <p>비슷한 취향의 사용자 공개 목록 추천</p>
              </li>
            </ol>
          </div>`,
        notes: '약 8초. 곡 순서 저장, 중복 차단, 리뷰 집계, 취향 기반 추천을 순서대로 보여 드리겠습니다.'
      },
      {
        title: '브라우저에서 데이터베이스까지',
        html: `
          <div class="slide-layout">
            <header class="slide-header">
              <h2>브라우저에서 데이터베이스까지</h2>
              <p class="slide-subtitle">브라우저의 fetch 요청을 Express가 처리합니다.</p>
            </header>
            <div class="slide-body">
              <div class="request-flow" aria-label="브라우저 · fetch → Express 라우터 → 컨트롤러·서비스 → Prisma → PostgreSQL"></div>
            </div>
          </div>`,
        render(el) {
          Anim.diagram(el.querySelector('.request-flow'), {
            viewBox: '0 0 1136 128',
            nodes: [
              { id: 'browser', x: 2, y: 12, w: 196, h: 104, label: '브라우저 · fetch' },
              { id: 'router', x: 236, y: 12, w: 196, h: 104, label: 'Express 라우터' },
              { id: 'application', x: 470, y: 12, w: 196, h: 104, label: '컨트롤러·서비스' },
              { id: 'prisma', x: 704, y: 12, w: 196, h: 104, label: 'Prisma' },
              { id: 'database', x: 938, y: 12, w: 196, h: 104, label: 'PostgreSQL' }
            ],
            edges: [
              { from: 'browser', to: 'router' },
              { from: 'router', to: 'application' },
              { from: 'application', to: 'prisma' },
              { from: 'prisma', to: 'database' }
            ]
          });
        },
        notes: '약 6초. Express가 요청을 받고, 서비스의 처리 결과는 Prisma를 통해 조회하고 저장합니다.\n(브라우저로 전환해 시연을 시작합니다.)'
      }
    ]
  });
})();
