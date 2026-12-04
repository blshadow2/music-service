# 음악 플레이리스트 서비스 발표 덱

Chrome에서 `presentation/index.html`을 파일로 엽니다. 오프라인으로 사용하거나 옮길 때는 `presentation/` 폴더를 통째로 복사합니다.

| 조작 | 동작 |
| --- | --- |
| → / Space / 무대 클릭 | 다음 단계 또는 다음 장 |
| ← | 이전 단계 또는 이전 장의 마지막 단계 |
| Home / End | 첫 장 / 마지막 장 |
| 숫자 입력 후 Enter | 해당 번호의 장 |
| O / Esc | 슬라이드 목록 열기 / 닫기 |
| N | 발표자 노트 표시 전환 |
| T | 전체와 파트의 경과 시간 표시 전환 |

주소 끝의 `#slide-3` 같은 해시로 해당 장을 바로 열 수 있습니다.

## 파일 구성

- `index.html`은 진입점입니다.
- `sections/`에는 아래 표의 파트가 있습니다.
- `assets/`에는 테마, 덱 엔진, 다이어그램 및 TypeScript 코드 강조 도구가 있습니다.
- `tests/deck.cjs`는 Chrome에서 오프라인 조작과 모든 장의 레이아웃을 검사합니다.

| 파트 | 장 |
| --- | --- |
| 소개 | 1~3 |
| 마무리 | 4 |
| 부록: 구조와 기본 기능 | 5~9 |
| 부록: 고유 기능 | 10~15 |

## 파트 추가

1. `sections/`에 파일을 만들고 기존 파일처럼 `Deck.registerSection({ id, order, title, minutes, slides })`를 호출합니다. `order`는 파일 접두사와 맞춥니다.
2. 각 장은 `title`, `html`, `notes`를 둡니다. DOM을 그리는 `render(el)`과 단계를 적용하는 `steps`, `onStep(el, step)`은 필요할 때 사용합니다. `onStep`은 0단계부터 모든 단계의 상태를 설정해야 합니다.
3. 발표 파트의 노트는 `약 N초.`로 시작하고 합계가 `minutes`와 일치해야 합니다. 부록은 `minutes: 0`으로 두고 노트를 `질의응답용.`으로 시작합니다.
4. `index.html`에 일반 `<script defer>`를 추가하고 `tests/deck.cjs`의 `expectedParts`에 파트를 추가합니다.

## 테스트

저장소 루트에서 실행합니다.

```sh
bash /opt/deck-test/run.sh
```

실행기는 각 장의 마지막 단계를 `.review-captures/deck-final/`에 저장합니다.
