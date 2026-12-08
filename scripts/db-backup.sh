#!/usr/bin/env bash
set -euo pipefail
umask 077

# 빈 배포 DB에 복원할 때는 gzip -dc로 푼 SQL을 db 컨테이너의 psql에 전달한다.
# Supabase에서 옮길 때는 직접 연결 주소로 public 스키마를 pg_dump한 뒤
# 같은 psql 명령으로 복원한다. 실행 예시는 README.md의 백업과 복원 절에 있다.
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
mkdir -p backups

backup_file="backups/music-$(date -u +%Y-%m-%dT%H%M%SZ).sql.gz"
temporary_file="$(mktemp "${backup_file}.XXXXXX")"
trap 'rm -f -- "$temporary_file"' EXIT

docker compose exec -T db sh -c 'exec pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip > "$temporary_file"
ln -- "$temporary_file" "$backup_file"
printf '%s\n' "$backup_file"
