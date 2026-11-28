import sys 
sys.path.append('../')

import pandas as pd
import pymysql
import config
# 1. DB 접속 설정
db_config = config.db_config

def normalize_artist(name):
    """가수 이름의 대소문자를 통일하고 앞뒤 공백을 제거합니다."""
    # 예: 'iu', 'IU ', 'Iu' -> 'IU'
    mapping = {
        'iu': 'IU',
        'psy': 'PSY',
        'Ahn Ye Eun': 'AHN YE EUN',
        'Akane Lize':'아카네 리제 AKANE LIZE',
        '리제 노래 아카이브':'아카네 리제 AKANE LIZE'
        # 여기에 변환하고 싶은 목록을 추가하세요.
    }
    name = name.strip()
    return mapping.get(name.lower(), name)

def debug_migrate(csv_path):
    conn = pymysql.connect(**db_config)
    cursor = conn.cursor()
    
    df = pd.read_csv(csv_path)
    # 컬럼명을 소문자로 통일해서 실수 방지
    df.columns = [c.strip().lower().replace(' ', '_') for c in df.columns]
    
    print(f"📊 총 {len(df)}개의 데이터를 찾았습니다.")
    print(f"🔎 실제 사용될 컬럼명: {df.columns.tolist()}")

    success_count = 0
    
    for i, row in df.iterrows():
        try:
            # 여기 컬럼명을 본인의 CSV 출력 결과에 맞춰 다시 확인하세요!
            v_id = str(row['링크']) # 'video_id' 혹은 'id' 등 확인 필요
            title = str(row['제목'])
            artist = str(row['가수'])
            v_id = v_id.replace('https://music.youtube.com/watch?v=', '')
            # 디버깅 출력

            sql = "INSERT INTO songs (video_id, title, artist_name) VALUES (%s, %s, %s) ON DUPLICATE KEY UPDATE title=VALUES(title)"
            cursor.execute(sql, (v_id, title, artist))
            
            # 매번 커밋해서 확실히 저장
            conn.commit()
            success_count += 1
            
        except Exception as e:
            print(f"❌ {i+1}번째 행에서 오류 발생: {e}")
            continue # 에러 나도 다음 곡으로 진행

    print(f"✅ 완료! 총 {success_count}곡이 DB에 저장되었습니다.")
    conn.close()

debug_migrate('my_ytmusic_list.csv')