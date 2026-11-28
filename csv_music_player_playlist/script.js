/*
  script.js

  기능:
  1. HTML td에 이미 작성된 음악 목록을 읽는다.
  2. 사용자가 체크한 곡만 재생 리스트에 추가한다.
  3. 재생 리스트에서 하나의 곡을 선택하여 재생한다.

*/

let playlist = [];
let selectedPlaylistIndex = -1;

const sourceTableBody = document.getElementById('sourceTableBody');
const playlistTableBody = document.getElementById('playlistTableBody');

const addSelectedBtn = document.getElementById('addSelectedBtn');
const clearCheckedBtn = document.getElementById('clearCheckedBtn');
const playPlaylistBtn = document.getElementById('playPlaylistBtn');
const playFirstBtn = document.getElementById('playFirstBtn');
const clearPlaylistBtn = document.getElementById('clearPlaylistBtn');

const youtubePlayer = document.getElementById('youtubePlayer');
const emptyPlayer = document.getElementById('emptyPlayer');
const nowTitle = document.getElementById('nowTitle');
const nowArtist = document.getElementById('nowArtist');
const originalLink = document.getElementById('originalLink');

/* 전체 음악 목록의 행을 클릭하면 체크박스를 선택하거나 해제한다. */
sourceTableBody.addEventListener('click', function(event) {
  const row = event.target.closest('tr');

  if (!row) {
    return;
  }

  if (event.target.tagName.toLowerCase() === 'a') {
    return;
  }

  const checkbox = row.querySelector('input[name="sourceMusic"]');

  if (!checkbox) {
    return;
  }

  if (event.target !== checkbox) {
    checkbox.checked = !checkbox.checked;
  }
});

/* 체크한 곡들을 재생 리스트에 추가한다. */
addSelectedBtn.addEventListener('click', function() {
  const checkedBoxes = document.querySelectorAll('input[name="sourceMusic"]:checked');

  if (checkedBoxes.length === 0) {
    alert('재생 리스트에 추가할 음악을 먼저 선택하세요.');
    return;
  }

  checkedBoxes.forEach(function(checkbox) {
    const row = checkbox.closest('tr');
    const song = getSongFromRow(row);

    if (!song) {
      return;
    }

    const alreadyAdded = playlist.some(function(item) {
      return item.link === song.link;
    });

    if (!alreadyAdded) {
      playlist.push(song);
    }
  });

  clearSourceChecked();
  renderPlaylist();

  if (selectedPlaylistIndex === -1 && playlist.length > 0) {
    selectedPlaylistIndex = 0;
    updateSelectedPlaylistInfo(0);
    renderPlaylist();
  }
});

/* 전체 음악 목록에서 체크한 항목을 모두 해제한다. */
clearCheckedBtn.addEventListener('click', function() {
  clearSourceChecked();
});

/* 재생 리스트에서 선택된 곡을 재생한다. */
playPlaylistBtn.addEventListener('click', function() {
  if (playlist.length === 0) {
    alert('재생 리스트가 비어 있습니다.');
    return;
  }

  if (selectedPlaylistIndex === -1) {
    alert('재생 리스트에서 재생할 음악을 선택하세요.');
    return;
  }

  playSong(selectedPlaylistIndex);
});

/* 재생 리스트의 첫 곡을 재생한다. */
playFirstBtn.addEventListener('click', function() {
  if (playlist.length === 0) {
    alert('재생 리스트가 비어 있습니다.');
    return;
  }

  selectedPlaylistIndex = 0;
  updateSelectedPlaylistInfo(0);
  renderPlaylist();
  playSong(0);
});

/* 재생 리스트를 모두 비운다. */
clearPlaylistBtn.addEventListener('click', function() {
  if (playlist.length === 0) {
    return;
  }

  const result = confirm('재생 리스트를 모두 비우시겠습니까?');

  if (result) {
    playlist = [];
    selectedPlaylistIndex = -1;
    renderPlaylist();
    resetPlayer();
  }
});

/* HTML 표의 td에서 곡 제목, 가수, 링크를 읽어 객체로 만든다. */
function getSongFromRow(row) {
  const titleCell = row.querySelector('.song-title');
  const artistCell = row.querySelector('.artist');
  const linkElement = row.querySelector('.link-cell a');

  if (!titleCell || !artistCell || !linkElement) {
    return null;
  }

  return {
    title: titleCell.textContent.trim(),
    artist: artistCell.textContent.trim(),
    link: linkElement.href
  };
}

/* 재생 리스트 표를 만든다. */
function renderPlaylist() {
  playlistTableBody.innerHTML = '';

  if (playlist.length === 0) {
    playlistTableBody.innerHTML = '<tr><td colspan="5" class="empty-row">아직 재생 리스트에 추가된 곡이 없습니다.</td></tr>';
    return;
  }

  playlist.forEach(function(song, index) {
    const tr = document.createElement('tr');

    if (index === selectedPlaylistIndex) {
      tr.classList.add('selected');
    }

    tr.innerHTML =
      '<td><input type="radio" name="playlistMusic" value="' + index + '"></td>' +
      '<td>' + (index + 1) + '</td>' +
      '<td class="song-title">' + escapeHtml(song.title) + '</td>' +
      '<td class="artist">' + escapeHtml(song.artist) + '</td>' +
      '<td><button type="button" class="delete-btn">삭제</button></td>';

    const radio = tr.querySelector('input[type="radio"]');
    const deleteBtn = tr.querySelector('.delete-btn');

    if (index === selectedPlaylistIndex) {
      radio.checked = true;
    }

    radio.addEventListener('change', function() {
      selectedPlaylistIndex = index;
      updateSelectedPlaylistInfo(index);
      renderPlaylist();
    });

    tr.addEventListener('click', function(event) {
      if (event.target === deleteBtn || event.target === radio) {
        return;
      }

      selectedPlaylistIndex = index;
      updateSelectedPlaylistInfo(index);
      renderPlaylist();
    });

    deleteBtn.addEventListener('click', function(event) {
      event.stopPropagation();
      removeFromPlaylist(index);
    });

    playlistTableBody.appendChild(tr);
  });
}

/* 재생 리스트에서 특정 곡을 삭제한다. */
function removeFromPlaylist(index) {
  playlist.splice(index, 1);

  if (playlist.length === 0) {
    selectedPlaylistIndex = -1;
    resetPlayer();
  } else if (selectedPlaylistIndex >= playlist.length) {
    selectedPlaylistIndex = playlist.length - 1;
    updateSelectedPlaylistInfo(selectedPlaylistIndex);
  } else if (selectedPlaylistIndex === index) {
    selectedPlaylistIndex = -1;
  }

  renderPlaylist();
}

/* 재생 리스트에서 선택한 곡 정보를 현재 재생 영역에 표시한다. */
function updateSelectedPlaylistInfo(index) {
  const song = playlist[index];

  if (!song) {
    return;
  }

  nowTitle.textContent = song.title;
  nowArtist.textContent = song.artist;
  originalLink.href = song.link;
}

/* 선택한 곡을 YouTube iframe으로 재생한다. */
function playSong(index) {
  const song = playlist[index];

  if (!song) {
    return;
  }

  const embedUrl = makeEmbedUrl(song.link);

  if (!embedUrl) {
    alert('YouTube 링크 형식이 올바르지 않습니다.');
    return;
  }

  updateSelectedPlaylistInfo(index);
  emptyPlayer.style.display = 'none';
  youtubePlayer.style.display = 'block';
  youtubePlayer.src = embedUrl;
}

/* 플레이어를 초기화한다. */
function resetPlayer() {
  nowTitle.textContent = '음악을 선택하세요';
  nowArtist.textContent = '선택된 음악 없음';
  originalLink.href = '#';
  youtubePlayer.src = '';
  youtubePlayer.style.display = 'none';
  emptyPlayer.style.display = 'flex';
}

/* 전체 음악 목록에서 체크된 항목을 해제한다. */
function clearSourceChecked() {
  const checkedBoxes = document.querySelectorAll('input[name="sourceMusic"]:checked');

  checkedBoxes.forEach(function(checkbox) {
    checkbox.checked = false;
  });
}

/* 일반 YouTube 또는 YouTube Music 링크를 iframe에서 재생 가능한 주소로 바꾼다. */
function makeEmbedUrl(url) {
  let videoId = '';

  try {
    const parsedUrl = new URL(url);

    if (parsedUrl.hostname.includes('youtube.com') || parsedUrl.hostname.includes('music.youtube.com')) {
      videoId = parsedUrl.searchParams.get('v');
    }

    if (parsedUrl.hostname.includes('youtu.be')) {
      videoId = parsedUrl.pathname.replace('/', '');
    }
  } catch (error) {
    return '';
  }

  if (!videoId) {
    return '';
  }

  return 'https://www.youtube.com/embed/' + videoId + '?autoplay=1';
}

/* HTML 특수문자 처리 */
function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
