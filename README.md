# 음악 플레이리스트 서비스

## 개발

`.env.example`을 `.env`로 복사하고 개발용 Supabase의 `DATABASE_URL`(앱 연결), `DIRECT_URL`(마이그레이션용 직접 연결), `SESSION_SECRET`을 설정한다. `DIRECT_URL`을 생략하면 Prisma CLI도 `DATABASE_URL`을 사용한다.

```bash
npm ci
npm run dev
```

개발 스키마를 변경할 때는 개발용 Supabase를 대상으로 `npx prisma migrate dev`를 실행한다. 같은 마이그레이션 파일을 배포 PostgreSQL에도 적용한다.

## 배포(docker compose)

1. 음악 VM에서 GitHub의 `blshadow2/music-service` 저장소 `main` 최신 코드를 받는다.
2. 저장소 루트의 `.env`에 `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `SESSION_SECRET`과 필요한 선택 키(예를 들어 `MUSICBRAINZ_CONTACT`)를 설정한다. Compose는 `POSTGRES_*` 값을 연결 URL에 그대로 쓰므로 영문, 숫자, `-`, `_`, `.`, `~`로 구성하고 `POSTGRES_PASSWORD`는 충분히 길게 생성한다. `DATABASE_URL`과 `DIRECT_URL`은 Compose에서 정하므로 비워 두어도 된다.
3. 빈 배포 DB를 처음 시작할 때 다음 명령을 순서대로 실행한다.

   ```bash
   sudo docker compose up -d --build
   sudo docker compose --profile tools run --rm migrate
   sudo docker compose --profile tools run --rm seed
   ```

4. 사이트에서 곡 314개를 확인한다. 이후 배포에서는 앱을 다시 빌드하고 마이그레이션을 적용한다. 시드는 빈 DB를 처음 채울 때 사용한다.

PostgreSQL 데이터는 `music-db-data` 볼륨에 저장된다. DB는 Compose 내부의 `db`로 연결하며 호스트에 포트를 공개하지 않는다. 앱 로그는 `sudo docker compose logs -f app`으로 본다.

### 곡 태그 일괄 조회

배포 서버에서 `MUSICBRAINZ_CONTACT`를 설정한 뒤 실행한다.
곡 태그는 MusicBrainz를 먼저 조회하고, 태그를 찾지 못한 일반 곡에는 YouTube 태그를 붙인다.
YouTube 태그는 영상 주제 13종에서 고른 장르 최대 2개와 제목·가수의 문자로 판정한 언어 최대 1개로 구성한다.
히라가나·가타카나가 있으면 `japanese`, 그 외에 한글이 있으면 `korean`을 붙인다. YouTube의 독립 음악 주제에는 `indie`를 붙이지 않는다.
YouTube 주제 분류를 사용하려면 Google Cloud 콘솔에서 YouTube Data API v3를 사용 설정하고 사용자 인증 정보에서 API 키를 만든다.
키의 API 제한에서 YouTube Data API v3만 허용한 뒤 `YOUTUBE_API_KEY`에 설정한다. 영상 주제 조회에는 곡당 1 unit이 든다.

```sh
sudo docker compose run --rm --no-deps app node_modules/.bin/tsx scripts/fill-tags.ts [--limit N] [--retry-untagged]
```

대괄호는 선택 옵션을 뜻한다. `--limit N`으로 이번 실행의 대상 곡 수를 제한한다.
기본 대상은 조회 시각이 없는 곡이다. `--retry-untagged`는 조회 시각에 관계없이 태그가 하나도 없는 곡을 조회한다.
MusicBrainz 요청 간격은 프로세스마다 관리하므로 곡 불러오기와 동시에 실행하지 않는다.
녹음은 원문, 여러 가수 중 첫 가수, 괄호 밖·안 표기 순서로 검색한다. 모두 점수 미달이면 가수 별칭을 찾고 가수 ID로 녹음을 검색한다.
검색 후보에 따라 곡당 검색은 최대 6번, 조회는 최대 2번까지 늘어날 수 있다.
MusicBrainz가 503·429를 반환하면 `Retry-After`를 지키며 요청당 최대 4번, 곡당 합계 최대 8번 재시도한다.

MusicBrainz 조회가 실패하면 기존 MusicBrainz 태그가 없는 곡에 YouTube 임시 태그를 붙일 수 있다.
이 곡은 나중에 기본 실행으로 다시 조회할 수 있다. MusicBrainz에서 태그를 찾으면 임시 태그가 MusicBrainz 태그로 바뀐다.
실패가 이어지면 다음 곡을 조회하기 전에 5초부터 두 배씩 기다린다. 5곡 연속 실패하면 중단한다.
요약의 `태그 붙음`은 태그를 확정한 곡 수이며 괄호 안에 YouTube로 채운 곡 수를 표시한다.
`임시`는 YouTube로 임시 태그를 붙인 곡 수이며 연속 실패 집계를 초기화한다. `못 찾음`은 조회를 끝냈지만 저장할 태그가 없었던 곡 수다.
`실패`는 조회를 마치지 못한 곡 수, `남은 곡`은 이번 실행에서 선택했지만 중단 전에 시도하지 못한 곡 수다.
실패 없이 완료하면 종료 코드 0이고, 조회 실패가 한 건이라도 있거나 실행 설정에 문제가 있으면 1이다.

기존 YouTube 태그를 다시 계산하려면 `--refresh-youtube`를 사용한다. YouTube 태그가 있는 일반 곡의 태그를 새 규칙으로 교체하고 연결이 없는 태그를 삭제한다. 기존 조회 시각과 임시·확정 상태를 보존한다.

```sh
sudo docker compose run --rm --no-deps app node_modules/.bin/tsx scripts/fill-tags.ts --refresh-youtube [--limit N]
```

`--refresh-youtube`는 `--covers`, `--retry-untagged`와 각각 별도로 실행한다.

#### 커버곡

`--covers`는 커버곡의 원곡 정보와 태그를 다시 조회한다.
원곡 후보는 영상의 음악 패널 → 커버 제목 → 설명란(YouTube Data API, 키가 없거나 조회 실패 시 ytmusicapi) → 키워드 → YouTube Music 제목 검색 순서로 확인한다.
YouTube Data API는 커버 영상과 설명란의 첫 원곡 링크 영상에 각각 1 unit씩, 커버곡당 최대 2 unit을 사용한다.

### 백업과 복원

배포 서버에서 다음 명령으로 백업한다. 백업은 `backups/music-<UTC 날짜와 시각>.sql.gz`에 저장된다.

```bash
sudo bash scripts/db-backup.sh
```

복원은 마이그레이션이나 시드를 실행하기 전의 빈 배포 DB에서 진행한다. `BACKUP_FILE`에 실제 백업 경로를 넣는다.

```bash
BACKUP_FILE=backups/music-YYYY-MM-DDTHHMMSSZ.sql.gz
set -o pipefail
sudo gzip -t -- "$BACKUP_FILE" && sudo gzip -dc -- "$BACKUP_FILE" | \
  sudo docker compose exec -T db sh -c \
    'exec psql -X -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -'
```

Supabase 운영 데이터를 별도로 옮기는 경우, `SUPABASE_DIRECT_URL`에 기존 DB의 직접 연결 주소를 설정한 환경에서 `pg_dump`로 앱의 `public` 스키마를 내보낸다. 덤프를 배포 서버에 전달한 뒤 마이그레이션과 시드를 적용하기 전의 빈 DB에 복원한다. 복원 후 배포 대상에 아직 적용되지 않은 마이그레이션이 있으면 `migrate` 명령을 실행한다.

```bash
umask 077
pg_dump --dbname="$SUPABASE_DIRECT_URL" --schema=public --no-owner --no-acl --file=music-supabase.sql
```

```bash
sudo docker compose exec -T db sh -c \
  'exec psql -X -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' \
  < music-supabase.sql
```
