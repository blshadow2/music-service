# Static Playlist Player 수정 설명

## 수정 방향

기존 버전은 JavaScript에서 CSV 파일을 직접 불러오고 분석했습니다.

이번 버전은 요청에 맞게 CSV 불러오기 기능을 제거하고,
CSV에 있던 음악 데이터를 `index.html`의 `td` 안에 직접 넣었습니다.

## 변경된 점

### 1. CSV 불러오기 영역 삭제

다음 기능을 제거했습니다.

- `input type="file"`로 CSV 선택
- `fetch()`를 이용한 CSV 자동 불러오기
- `FileReader`를 이용한 파일 읽기
- `parseCsv()` 함수
- `findHeaderIndex()` 함수
- `loadCsvText()` 함수

### 2. HTML의 td에 음악 데이터 직접 입력

전체 음악 목록은 다음과 같은 방식으로 HTML에 직접 작성되어 있습니다.

```html
<tr>
  <td><input type="checkbox" name="sourceMusic"></td>
  <td class="song-title">곡 제목</td>
  <td class="artist">가수</td>
  <td class="link-cell">
    <a href="음악 링크">음악 링크</a>
  </td>
</tr>
```

전체 곡 수는 314곡입니다.

### 3. JavaScript는 td 내용을 읽는 방식으로 변경

`script.js`에서는 CSV를 읽지 않습니다.
대신 사용자가 체크한 행의 `td` 내용을 읽어서 재생 리스트에 추가합니다.

```javascript
function getSongFromRow(row) {
  const titleCell = row.querySelector('.song-title');
  const artistCell = row.querySelector('.artist');
  const linkElement = row.querySelector('.link-cell a');

  return {
    title: titleCell.textContent.trim(),
    artist: artistCell.textContent.trim(),
    link: linkElement.href
  };
}
```

## 파일 구성

- `index.html`: CSV 데이터를 td에 직접 넣은 HTML 파일
- `style.css`: 디자인 코드
- `script.js`: 재생 리스트 생성 및 음악 재생 기능

## 실행 방법

1. 압축을 풉니다.
2. `index.html`, `style.css`, `script.js`를 같은 폴더에 둡니다.
3. `index.html`을 브라우저에서 실행합니다.

이제 CSV 파일을 따로 불러오지 않기 때문에 Live Server 없이도 실행할 수 있습니다.
