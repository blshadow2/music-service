#!/usr/bin/env bash
# 음악 VM 배포 스크립트 (앱 + PostgreSQL, docker compose)
#
#   bash scripts/deploy.sh install    처음 배포: .env 생성, 빌드, 마이그레이션, 빈 DB면 시드
#   bash scripts/deploy.sh update     main 최신 코드 받기, DB 백업, 빌드, 마이그레이션, 재시작
#   bash scripts/deploy.sh status     코드 버전, 컨테이너 상태, 곡 수, 최근 로그
#   bash scripts/deploy.sh backup     DB 백업 (scripts/db-backup.sh)
#   bash scripts/deploy.sh logs       앱 로그 따라 보기
#   bash scripts/deploy.sh check-dmz  DMZ에서 내부망이 막혔는지 확인
#
# sudo 없이 일반 사용자로 실행한다. docker 명령에만 내부에서 sudo를 붙인다.
# 저장소가 아직 없으면 이 파일만 받아서 실행해도 된다 (APP_DIR에 clone).
#   curl -fsSLO https://raw.githubusercontent.com/blshadow2/music-service/main/scripts/deploy.sh
#   bash deploy.sh install
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/blshadow2/music-service.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="${APP_DIR:-$HOME/music-service}"   # 저장소 밖에서 실행할 때만 사용
APP_PORT=3000                                # compose.yaml의 ports와 같아야 함
WAIT_TIMEOUT="${WAIT_TIMEOUT:-180}"          # 컨테이너가 healthy가 될 때까지 기다릴 초
SEED_SONG_COUNT=314                          # 시드 직후 곡 수 (README 기준)

# DMZ에서 닿으면 안 되는 내부 주소 (NPM, AI VM, TrueNAS, Proxmox, 공유기)
PRIVATE_HOSTS=(192.168.1.100 192.168.1.101 192.168.1.105 192.168.0.15 192.168.0.1)

# ---------------------------------------------------------------- 공용 함수
if [[ -t 1 ]]; then
  C_OK=$'\e[32m'; C_WARN=$'\e[33m'; C_ERR=$'\e[31m'; C_STEP=$'\e[36m'; C_OFF=$'\e[0m'
else
  C_OK=""; C_WARN=""; C_ERR=""; C_STEP=""; C_OFF=""
fi
step() { printf '\n%s==> %s%s\n' "$C_STEP" "$*" "$C_OFF"; }
ok()   { printf '%s  ✓ %s%s\n' "$C_OK" "$*" "$C_OFF"; }
warn() { printf '%s  ! %s%s\n' "$C_WARN" "$*" "$C_OFF" >&2; }
die()  { printf '%s  ✗ %s%s\n' "$C_ERR" "$*" "$C_OFF" >&2; exit 1; }

# sudo bash로 실행하면 git 파일이 root 소유가 되므로 막는다
if [[ $EUID -eq 0 && -n "${SUDO_USER:-}" ]]; then
  die "sudo 없이 실행하세요: bash $0 ${1:-}"
fi
if [[ $EUID -eq 0 ]]; then SUDO=(); else SUDO=(sudo); fi
run_root() { "${SUDO[@]}" "$@"; }

# 저장소 위치: 이 파일이 scripts/ 안에 있으면 그 상위, 아니면 APP_DIR
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$SCRIPT_DIR/../compose.yaml" && -d "$SCRIPT_DIR/../.git" ]]; then
  ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
else
  ROOT="$APP_DIR"
fi
ENV_FILE="$ROOT/.env"

dc() { run_root docker compose --project-directory "$ROOT" -f "$ROOT/compose.yaml" "$@"; }

ask() {
  local prompt="$1" var=""
  if [[ -r /dev/tty ]]; then read -r -p "$prompt" var </dev/tty || true; fi
  printf '%s' "$var"
}

env_value() {
  grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- || true
}

# 곡 수 (테이블이 없거나 DB가 꺼져 있으면 빈 값)
song_count() {
  dc exec -T db sh -c \
    'exec psql -X -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM \"Song\""' \
    2>/dev/null | tr -d '[:space:]' || true
}

# ---------------------------------------------------------------- 단계
check_prereqs() {
  step "필수 프로그램 확인"
  local missing=() cmd
  for cmd in git curl openssl; do
    command -v "$cmd" >/dev/null 2>&1 || missing+=("$cmd")
  done
  if ((${#missing[@]})); then
    warn "설치합니다: ${missing[*]}"
    run_root apt-get update -qq
    run_root apt-get install -y -qq "${missing[@]}"
  fi
  ok "git, curl, openssl"

  command -v docker >/dev/null 2>&1 \
    || die "Docker가 없습니다: https://docs.docker.com/engine/install/debian/"
  run_root docker info >/dev/null 2>&1 \
    || die "Docker 데몬에 접속할 수 없습니다: sudo systemctl start docker"
  run_root docker compose version >/dev/null 2>&1 \
    || die "docker compose 플러그인이 없습니다: sudo apt install docker-compose-plugin"
  ok "docker $(run_root docker version --format '{{.Server.Version}}'), compose $(run_root docker compose version --short)"
}

check_internet() {
  step "인터넷 연결 확인"
  if [[ "$(curl -m 5 -sI https://registry-1.docker.io/v2/ 2>/dev/null | head -1)" == HTTP/* ]]; then
    ok "Docker Hub 접속 가능"
  else
    die "Docker Hub에 접속할 수 없습니다. pfSense DMZ 규칙(마지막 Pass any)과 DNS를 확인하세요."
  fi
}

sync_code() {
  step "코드 받기 ($BRANCH → $ROOT)"
  if [[ -d "$ROOT/.git" ]]; then
    cd "$ROOT"
    if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
      git status --short
      die "$ROOT 에 커밋하지 않은 변경이 있습니다. 정리한 뒤 다시 실행하세요."
    fi
    local before after
    before=$(git rev-parse HEAD)
    git fetch --quiet origin "$BRANCH"
    git checkout --quiet "$BRANCH"
    git merge --ff-only --quiet "origin/$BRANCH" \
      || die "fast-forward로 받을 수 없습니다. VM에서 커밋한 내용이 있는지 확인하세요."
    after=$(git rev-parse HEAD)
    if [[ "$before" == "$after" ]]; then
      ok "이미 최신 ($(git log -1 --format='%h %s'))"
    else
      ok "업데이트 ${before:0:7} → ${after:0:7}"
      git log --oneline "$before..$after" | sed 's/^/      /'
    fi
  elif [[ -e "$ROOT" ]]; then
    die "$ROOT 가 이미 있지만 git 저장소가 아닙니다. 지우거나 APP_DIR을 바꾸세요."
  else
    git clone --quiet -b "$BRANCH" "$REPO_URL" "$ROOT"
    cd "$ROOT"
    ok "clone 완료 ($(git log -1 --format='%h %s'))"
  fi
}

# DB 볼륨이 이미 있는지 (있는데 .env를 새로 만들면 비밀번호가 맞지 않게 됨)
db_volume_exists() {
  [[ -n "$(run_root docker volume ls -q \
    --filter label=com.docker.compose.volume=music-db-data 2>/dev/null)" ]]
}

create_env() {
  step ".env 확인"
  if [[ -f "$ENV_FILE" ]]; then
    ok ".env 가 이미 있어 그대로 씁니다."
    validate_env
    return
  fi
  if db_volume_exists; then
    die "music-db-data 볼륨은 있는데 .env 가 없습니다. 예전 .env 를 복구하세요.
      새 비밀번호로 만들면 기존 DB에 접속할 수 없습니다.
      (데이터를 버려도 되면: sudo docker volume rm <프로젝트>_music-db-data)"
  fi

  local musicbrainz_contact
  musicbrainz_contact=$(ask "  MUSICBRAINZ_CONTACT (선택, 이메일 또는 URL, 비우면 태그 기능만 꺼짐): ")

  # POSTGRES_* 는 연결 URL에 그대로 들어가므로 영문·숫자만 쓴다 (hex)
  (
    umask 077
    {
      echo "# deploy.sh install 이 $(date '+%F %T') 에 생성"
      echo "# DATABASE_URL, DIRECT_URL 은 compose.yaml 이 db 컨테이너 주소로 정한다."
      echo "POSTGRES_USER=music"
      echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
      echo "POSTGRES_DB=music"
      echo "SESSION_SECRET=$(openssl rand -hex 32)"
      echo "PORT=$APP_PORT"
      printf 'MUSICBRAINZ_CONTACT=%s\n' "$musicbrainz_contact"
    } >"$ENV_FILE"
  )
  chmod 600 "$ENV_FILE"
  ok ".env 생성 (권한 600, 비밀번호와 SESSION_SECRET 자동 생성)"
  warn ".env 는 DB 비밀번호의 유일한 사본입니다. 지우지 마세요."
  validate_env
}

validate_env() {
  [[ -f "$ENV_FILE" ]] || die ".env 가 없습니다. 먼저 install 을 실행하세요."
  local key val bad=0
  [[ "$(stat -c %a "$ENV_FILE")" == "600" ]] || { chmod 600 "$ENV_FILE"; warn ".env 권한을 600으로 바꿨습니다."; }
  for key in POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB SESSION_SECRET; do
    val=$(env_value "$key")
    if [[ -z "$val" ]]; then
      warn "$key 값이 비어 있습니다."; bad=1
    elif [[ "$val" =~ [[:space:]]# ]]; then
      warn "$key 값 뒤에 주석이 붙어 있습니다. Docker는 주석까지 값으로 읽습니다."; bad=1
    elif [[ "$key" == POSTGRES_* && ! "$val" =~ ^[A-Za-z0-9._~-]+$ ]]; then
      warn "$key 에는 영문, 숫자, - _ . ~ 만 쓸 수 있습니다 (연결 URL에 그대로 들어감)."; bad=1
    fi
  done
  ((bad == 0)) || die ".env 를 고친 뒤 다시 실행하세요: nano $ENV_FILE"
  ok ".env 값 형식 정상"
}

# 예전 배포(~/music, Supabase 방식 등)가 같은 포트를 쓰고 있으면 멈춘다
check_port() {
  step "포트 ${APP_PORT} 확인"
  local name dir
  while read -r name dir; do
    [[ -z "$name" ]] && continue
    if [[ "$dir" != "$ROOT" ]]; then
      die "포트 ${APP_PORT}을(를) 다른 컨테이너가 쓰고 있습니다: $name (${dir:-compose 아님})
      예전 배포라면 그 폴더에서 정지하세요: cd ${dir:-<폴더>} && sudo docker compose down"
    fi
  done < <(run_root docker ps --filter "publish=${APP_PORT}"             --format '{{.Names}} {{.Label "com.docker.compose.project.working_dir"}}')
  ok "포트 ${APP_PORT} 사용 가능"
}

build_image() {
  step "앱 이미지 빌드 (처음엔 몇 분 걸림)"
  dc build app
  ok "music-playlist:local 빌드 완료"
}

start_db() {
  step "PostgreSQL 시작"
  dc up -d --wait --wait-timeout "$WAIT_TIMEOUT" db || { dc logs --tail 30 db; die "db 가 healthy 가 되지 않았습니다."; }
  ok "db healthy"
}

backup_db() {
  step "DB 백업"
  local file
  file=$(run_root bash "$ROOT/scripts/db-backup.sh") || die "백업 실패. 업데이트를 멈춥니다."
  ok "$file ($(run_root du -h "$ROOT/$file" | cut -f1))"
}

migrate_db() {
  step "마이그레이션 적용"
  dc --profile tools run --rm migrate || {
    local status=$?
    warn "이미지의 Prisma 엔진 문제일 수 있습니다. 확인 명령: docker run --rm --entrypoint sh music-playlist:local -c 'ls node_modules/@prisma/engines'"
    return "$status"
  }
  ok "prisma migrate deploy 완료"
}

seed_if_empty() {
  step "시드 확인"
  local count
  count=$(song_count)
  [[ "$count" =~ ^[0-9]+$ ]] || die "곡 수를 읽지 못했습니다. 마이그레이션 결과를 확인하세요."
  if ((count > 0)); then
    ok "곡 ${count}개가 이미 있어 시드를 건너뜁니다."
    return
  fi
  dc --profile tools run --rm seed
  count=$(song_count)
  if [[ "$count" == "$SEED_SONG_COUNT" ]]; then
    ok "시드 완료 (곡 ${count}개)"
  else
    warn "시드 후 곡 수가 ${count}개입니다 (예상 ${SEED_SONG_COUNT}개)."
  fi
}

start_app() {
  step "앱 시작 (healthy 대기, 최대 ${WAIT_TIMEOUT}초)"
  dc up -d --wait --wait-timeout "$WAIT_TIMEOUT" \
    || { dc logs --tail 40 app; die "앱이 healthy 가 되지 않았습니다 (위 로그 확인)."; }
  ok "db, app healthy"
}

smoke_test() {
  step "동작 확인"
  local body
  body=$(curl -fsS -m 10 "http://127.0.0.1:${APP_PORT}/api/songs") \
    || die "http://127.0.0.1:${APP_PORT}/api/songs 응답 실패"
  ok "/api/songs 응답 ${#body}바이트"
  ok "DB 곡 수: $(song_count)"
}

check_dmz() {
  step "DMZ 격리 확인 (모두 '막힘'이어야 함)"
  local ip open=0
  for ip in "${PRIVATE_HOSTS[@]}"; do
    if ping -c 1 -W 2 "$ip" >/dev/null 2>&1; then
      printf '  %-15s %s열림%s\n' "$ip" "$C_ERR" "$C_OFF"; open=1
    else
      printf '  %-15s %s막힘%s\n' "$ip" "$C_OK" "$C_OFF"
    fi
  done
  if ((open)); then
    warn "내부망에 닿습니다. pfSense DMZ 규칙을 고치기 전에는 NPM으로 공개하지 마세요."
    return 1
  fi
  ok "내부망 차단 정상"
}

show_status() {
  [[ -d "$ROOT/.git" ]] || die "$ROOT 에 설치되어 있지 않습니다."
  step "상태"
  printf '  코드: %s (%s)\n' "$(git -C "$ROOT" log -1 --format='%h %s')" "$BRANCH"
  printf '  곡 수: %s\n\n' "$(song_count)"
  dc ps
  echo
  dc logs --tail 15 app || true
}

print_next_steps() {
  cat <<EOF

${C_OK}배포 완료.${C_OFF} 남은 일:
  1. NPM 프록시 호스트: music.<도메인> → http://<음악 VM IP>:${APP_PORT}
     SSL 발급과 Force SSL을 켜고, Advanced에 ai-workflow의 deploy/npm/music.conf 를 넣는다 (Authelia 조각은 넣지 않음).
  2. 휴대폰 데이터망으로 https://music.<도메인> 접속, 시드 계정 로그인 확인
  3. 정기 백업: bash $ROOT/scripts/deploy.sh backup  (cron 등록 권장)

업데이트: bash $ROOT/scripts/deploy.sh update
EOF
}

usage() {
  sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

# ---------------------------------------------------------------- 실행
case "${1:-}" in
  install|init)
    check_prereqs
    check_internet
    sync_code
    create_env
    check_port
    build_image
    start_db
    migrate_db
    seed_if_empty
    start_app
    smoke_test
    check_dmz || true
    print_next_steps
    ;;
  update)
    check_prereqs
    sync_code
    validate_env
    build_image
    start_db
    backup_db
    migrate_db
    start_app
    smoke_test
    run_root docker image prune -f >/dev/null && ok "쓰지 않는 이미지 정리"
    echo; ok "업데이트 완료. 로그인 세션은 메모리에 있어서 모든 사용자가 로그아웃됩니다."
    ;;
  status)    show_status ;;
  backup)    [[ -d "$ROOT/.git" ]] || die "$ROOT 에 설치되어 있지 않습니다."; backup_db ;;
  logs)      dc logs -f --tail 50 app ;;
  check-dmz) check_dmz ;;
  -h|--help|help) usage 0 ;;
  *) usage 1 ;;
esac
