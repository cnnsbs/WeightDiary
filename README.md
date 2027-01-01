# 체중일기 · Weight Diary

광고 없는 안드로이드 체중 기록 앱입니다. 인터넷 권한이 없어서 기록은 휴대폰과 사용자가 고른 백업 파일에만 저장됩니다.
An ad-free weight tracker for Android. It has no internet permission: your data stays on your phone and in the backup files you choose.

[English ↓](#english)

| 입력 | 그래프 | 통계 | 내 정보 |
|---|---|---|---|
| ![입력](docs/screenshots/ko_entry.png) | ![그래프](docs/screenshots/ko_graph.png) | ![통계](docs/screenshots/ko_stats.png) | ![내 정보](docs/screenshots/ko_info.png) |

> 스크린샷은 가상의 예시 데이터(`docs/sample-backup.csv`)로 만든 것입니다.

## 기능

- **체중 입력**: 날짜별 체중(±0.1), 운동·음주 체크, 메모
- **그래프**: 일별 체중과 7일·30일 이동평균, 목표 체중 점선, 세로축 자동 범위, 좌우로 밀어 이전 기간 보기. 그래프 아래 같은 날짜 축에 운동·음주 막대
- **통계**: 주간·월간·연간 평균, 직전 기간 대비 변화, 운동·음주 일수 (아래로 계속 스크롤)
- **내 정보**: 키·나이·성별·목표 체중 → BMI(대한비만학회 기준), 기초대사량(Mifflin-St Jeor), 권장 목표체중과 건강 체중 범위
- **백업**: 구글 드라이브의 CSV 파일에 자동 백업, 새 달 첫 실행 때 월별 백업(`2026-10-체중일기_백업.csv`, 지난달 말까지 기록), 휴대폰 다운로드 폴더에 저장, CSV에서 복구
- **설정**: 언어(한국어 기본 / English), 단위(kg·lb, cm·inch)

## 설치

[Releases](../../releases/latest)에서 `WeightDiary-x.y.z.apk`를 휴대폰으로 내려받아 여세요. 처음에는 "출처를 알 수 없는 앱 설치"를 허용해야 합니다. 새 버전을 기존 앱 위에 설치해도 기록은 그대로 남습니다.

## 백업 파일 형식

UTF-8 CSV라서 엑셀, 구글 스프레드시트, 메모장에서 바로 열립니다. `#`로 시작하는 윗줄은 내 정보이고, 그 아래가 날짜별 기록입니다. 예시는 [`docs/sample-backup.csv`](docs/sample-backup.csv)를 참고하세요. 한국어·영어 어느 쪽으로 만든 백업이든 읽을 수 있습니다.

```
#체중일기 백업,v1
#키(cm),175
...
날짜,체중(kg),운동,음주,메모
2026-10-01,70.4,1,0,
```

## 개인정보

- 앱은 인터넷 권한(`INTERNET`)을 요청하지 않으며, 어떤 데이터도 외부로 보내지 않습니다.
- 기록은 앱 내부 저장소와, 사용자가 안드로이드 저장 화면에서 직접 고른 파일(예: 구글 드라이브)에만 쓰입니다.
- 자세한 내용: [PRIVACY.md](PRIVACY.md)

## 직접 빌드하기

Gradle 없이 Android SDK build-tools만으로 빌드합니다.

```bash
export ANDROID_JAR=$ANDROID_HOME/platforms/android-34/android.jar
export BUILD_TOOLS=$ANDROID_HOME/build-tools/34.0.0
./scripts/build.sh          # → build/WeightDiary-<버전>.apk (임시 디버그 키로 서명)
```

서명 키를 쓰려면 `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`를 함께 지정하세요. 자세한 옵션은 `scripts/build.sh` 맨 위에 있습니다.

```
app/
  AndroidManifest.xml
  assets/        화면 (index.html, style.css, app.js, i18n.js)
  res/           아이콘, 앱 이름
  src/           Java: WebView + 저장·백업 브릿지
scripts/build.sh
.github/workflows/  build.yml (푸시마다 빌드 확인), release.yml (릴리스 자동 생성)
```

## 릴리스 자동 생성 (관리자용)

`v1.7.1`처럼 버전 태그를 올리면 GitHub Actions가 서명된 APK를 빌드해 Release를 자동으로 만듭니다. Actions 탭 → **Release** → **Run workflow**에 버전을 입력해도 됩니다. versionCode는 버전에서 자동 계산됩니다(1.7.1 → 10701).

처음 한 번, 저장소 **Settings → Secrets and variables → Actions**에 아래 4개를 등록하세요. 서명 키 파일(`.jks`)은 절대 저장소에 올리지 마세요.

| 이름 | 값 |
|---|---|
| `KEYSTORE_BASE64` | 키 파일을 base64로 바꾼 한 줄 (`base64 -w0 release.jks`, macOS는 `base64 -i release.jks`, Windows는 `certutil -encode` 뒤 머리·꼬리 줄 제거) |
| `KEYSTORE_PASSWORD` | 키 저장소 비밀번호 |
| `KEY_ALIAS` | 키 별칭 |
| `KEY_PASSWORD` | 키 비밀번호 |

> 기존 사용자가 업데이트하려면 **항상 같은 키**로 서명해야 합니다. 키를 잃어버리면 새 키로 만든 앱은 기존 앱을 지우고 다시 설치해야 합니다.

## 언어 추가

`app/assets/i18n.js`에 `ko`와 같은 키를 가진 덩어리(예: `ja: { ... }`)를 추가하고, `index.html`의 언어 버튼(`#lang-seg`)에 버튼을 하나 더하면 됩니다. 빠진 키는 한국어로 표시됩니다.

## 라이선스

[MIT](LICENSE)

---

## English

| Log | Chart | Stats | Profile |
|---|---|---|---|
| ![Log](docs/screenshots/en_entry.png) | ![Chart](docs/screenshots/en_graph.png) | ![Stats](docs/screenshots/en_stats.png) | ![Profile](docs/screenshots/en_info.png) |

*Screenshots use made-up sample data ([`docs/sample-backup.csv`](docs/sample-backup.csv)).*

### Features
- Daily weight (±0.1) with exercise / alcohol check-boxes and a note
- Chart with daily weight, 7- and 30-day moving averages, a dashed goal line, auto-scaled y-axis and swipe-to-scroll; exercise/alcohol bars aligned underneath
- Weekly / monthly / yearly statistics with infinite scroll
- Profile: BMI (Asian cut-offs), basal metabolic rate (Mifflin-St Jeor), recommended weight and healthy range
- Backups: automatic CSV backup to a Google Drive file, a monthly snapshot offered on the first launch of each month, save to the phone's Download folder, restore from CSV
- Language (Korean default / English) and units (kg·lb, cm·inch)

### Install
Download `WeightDiary-x.y.z.apk` from [Releases](../../releases/latest) on your phone and open it (allow installing from unknown sources). Updating over an earlier version keeps your data.

### Privacy
No `INTERNET` permission, no analytics, no ads. Data is written only to app storage and to files you pick in Android's file picker. See [PRIVACY.md](PRIVACY.md).

### Build
```bash
export ANDROID_JAR=$ANDROID_HOME/platforms/android-34/android.jar
export BUILD_TOOLS=$ANDROID_HOME/build-tools/34.0.0
./scripts/build.sh   # → build/WeightDiary-<version>.apk (debug-signed unless KEYSTORE_* are set)
```

### Automatic releases
Push a tag such as `v1.7.1` (or run **Actions → Release → Run workflow**). The workflow builds a signed APK and publishes a GitHub Release with auto-generated notes. One-time setup: add the repository secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`. Never commit the keystore itself. Always sign with the same key, or existing users can't update.

### Adding a language
Add a block with the same keys as `ko` to `app/assets/i18n.js` and a button to `#lang-seg` in `index.html`. Missing keys fall back to Korean.

### License
[MIT](LICENSE)
