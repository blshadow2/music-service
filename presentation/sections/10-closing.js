(() => {
  Deck.registerSection({
    id: 'closing',
    order: 10,
    title: '마무리',
    minutes: 10 / 60,
    slides: [
      {
        title: '시연 정리',
        html: `
          <div class="slide-layout">
            <header class="slide-header"><h2>시연 정리</h2></header>
            <div class="slide-body closing-statements">
              <div class="feature-card"><p><strong>내 목록</strong>은 순서를 바꾸고 저장할 수 있습니다.</p></div>
              <div class="feature-card"><p><strong>다른 사용자의 공개 목록</strong>은 조회하고 재생할 수 있습니다.</p></div>
            </div>
          </div>`,
        notes: '약 10초. 내 목록은 편집할 수 있고, 다른 사람의 공개 목록은 열어서 들을 수 있습니다. 이상입니다.'
      }
    ]
  });
})();
