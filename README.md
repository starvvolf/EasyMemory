# Recaller

**로컬 PC 학습 프로그램** · 졸업 작품(1인 개발, 2026.09–11)

강의 PDF는 읽어서, 알고리즘은 풀어서, 실습은 만들어 보며 배운 것을 한곳에 쌓고, 그 기록으로 다시 복습하는 PC 앱입니다.

> AI는 만들고 돕기만 합니다. **판정 · 기록 · 복습 날짜는 코드가 정합니다.**

<p align="center"><img src="docs/readme/demo_material.gif" width="860" alt="강의 PDF로 만든 기억 카드를 넘기며 복습하는 화면"></p>

## 만든 이유

- AI로 요약이나 정답은 쉽게 얻을 수 있었지만, 나중에 복습하려면 몰랐던 부분을 결국 제가 직접 정리해야 했습니다.
- 강의 자료, 알고리즘 풀이, 실습 기록도 여기저기 흩어져 있어서 한곳에 모으고 싶었습니다.

AI는 ChatGPT 구독 계정으로 로그인해서 씁니다. 그래서 API 키나 서버 없이, 따로 드는 비용 없이 내 PC에서 돌아갑니다.

## 무엇을 하나

### 1. 자료 — 강의 PDF → 기억 카드

PDF를 넣으면 쪽을 나눠 읽고, 배울 것을 목차처럼 정한 뒤 기억 카드(질문 · 답 · 근거 쪽)로 만듭니다. 카드는 자료 지도에 붙어 보이고, 플래시카드로 넘기며 복습합니다.

| 자료 지도 | 기억 카드 복습 |
|---|---|
| <img src="docs/readme/screen_material_map.png" alt="자료 지도"> | <img src="docs/readme/screen_flashcard.png" alt="기억 카드"> |

### 2. 알고리즘 — 문제 풀이 → 채점 · 튜터 · 상황 재현

제출하면 내 PC에서 숨은 테스트로 채점하고, AI 튜터가 단계별 힌트(볼 곳 → 방법 이름 → 계획 → 뼈대 코드)를 줍니다. 틀린 입력에서 기대 출력과 내 출력이 왜 다른지부터 짚습니다.

<p align="center"><img src="docs/readme/demo_algorithm.gif" width="860" alt="알고리즘 문제를 제출하고 튜터에게 묻는 화면"></p>

맞힌 뒤에는 **상황 재현**이 이어집니다. 풀이 기록(튜터 채팅 · 실행 · 제출과 그때 코드)에서 막혔던 생각을 찾아, 원래 문제와 다른 상황에서 그 생각만 다시 쓰게 하는 작은 문제를 만듭니다. 그때 내가 쓴 틀린 코드를 실제로 돌려 정말 틀리는 문제만 남기고, 채점도 실행 결과로 합니다.

<p align="center"><img src="docs/readme/screen_scene.png" width="760" alt="상황 재현 문제"></p>

### 3. 실습 — 프로젝트를 만들며 배우기

장기 목표(예: 콘솔 멀티플레이 서버 만들기)를 단계로 나누고, 앱 안의 VS Codium 편집기에서 직접 코드를 고치며 튜터와 진행합니다. 튜터는 작업 폴더의 파일과 실행 결과를 보고 다음 단계를 짚습니다.

<p align="center"><img src="docs/readme/demo_practice.gif" width="860" alt="실습 화면"></p>

## 만들면서 부딪힌 문제

### 강의 PDF로 카드를 만드는 게 느리고 비쌌다

PDF를 통째로 넣으면 글만 있는 쪽까지 이미지로 함께 들어가 입력 토큰이 컸고, 50쪽에 215초가 걸렸습니다.

- **쪽별 전처리:** 쪽마다 글 · 그림 비중을 코드로 재서, 글은 글로 · 그림은 필요한 부분만 잘라 보냅니다. → 입력 토큰 −78%
- **생성 계획 → 카드 생성:** 먼저 만들 카드 목록을 목차처럼 정하고, 영역별로 나눠 동시에 부릅니다. → 156초 → 69초
- 결과(같은 50쪽, 자체 실험 3회 평균): **215초 → 69초(−68%)**, 입력 토큰 −29% ([분석](docs/결과/PDF_시간토큰비용분석.md))

<p align="center"><img src="docs/readme/pipeline.png" width="860" alt="자료 처리 파이프라인"></p>

### 알고리즘 풀이를 어떻게 복습 자료로 줄까

강의 자료는 질문 · 답 카드로 복습할 수 있지만, 알고리즘 풀이는 카드 한 장으로 담기 어려웠습니다. 그래서 위의 상황 재현을 만들었습니다. AI는 막힌 곳을 찾고 문제를 만들기만 하고, 쓸 문제인지와 맞았는지는 코드를 실행해서 정합니다.

## 구조

```
화면(Next.js, src/app/study) ──> API(src/app/api) ──> 기능(src/lib)
                                                     ├ study/gen   PDF → 기억 엔진
                                                     ├ code        알고리즘 · 채점기
                                                     ├ scene       상황 재현(뽑기 · 고르기 · 만들기 · 검사 · 채점 · 반영)
                                                     └ knowledge   기억 저장소 · 복습 날짜
데스크톱 창(desktop, Electron) ── 앱 서버(3000) + 실습 서버(experiments/project-course, 4100)
```

자세한 그림: [docs/구조도](docs/구조도/구조도.html) · 동작 설명: [docs](docs)

기술: Next.js 16 · React 19 · TypeScript · Electron 33 · Node.js 24 · pdf.js · OpenCode SDK

## 설치와 켜기 (Windows)

### 1. 먼저 깔 것

| 무엇 | 왜 | 받는 곳 |
|---|---|---|
| **Node.js 24 LTS** | 앱 실행 (22·23이어도 되지만, 그러면 실습 튜터용 Node 24를 따로 180MB 더 받습니다) | https://nodejs.org |
| **Python 3** | 알고리즘 채점 · 상황 재현 (설치할 때 "Add python.exe to PATH" 체크) | https://www.python.org |
| **VS Code** | 실습 (고치기는 VS Code에서 합니다) | https://code.visualstudio.com |
| ChatGPT 계정 | AI 기능 (앱 안에서 로그인) | — |
| (선택) g++ · .NET SDK | C++ · C#으로 풀 때만 | — |

### 2. 받기

저장소: https://github.com/starvvolf/EasyMemory/tree/recaller/v3-release (`recaller/v3-release` 브랜치)

- Git이 있으면: `git clone -b recaller/v3-release https://github.com/starvvolf/EasyMemory.git`
- 없으면: 위 주소의 **Code → Download ZIP**으로 받아 풀어 둡니다. 폴더 이름 · 위치는 마음대로 해도 됩니다.

### 3. 켜기

**`Recaller 켜기.cmd`** 를 더블클릭합니다.

처음 한 번은 아래를 저절로 합니다(인터넷 속도에 따라 5~10분).

| 순서 | 하는 일 |
|---|---|
| 1 | 앱 패키지 설치 (`npm install`) |
| 2 | 데스크톱 창(Electron) 설치 |
| 3 | 실습 튜터(OpenCode) 설치 |
| 4 | 창이 뜨고, 화면을 한 번 빌드 (1분쯤) |

그다음부터는 10초 안팎으로 켜집니다. 코드를 고쳤으면 다음에 켤 때 저절로 다시 빌드합니다.

### 4. 로그인

창이 뜨면 화면 위 **[ChatGPT 로그인]** 을 누릅니다. 로그인은 평소 쓰는 브라우저에서 열리고, 끝나면 창으로 돌아와 새로 고침(Ctrl+R)합니다.

### 끄기

창을 닫으면 확인한 뒤 앱 서버 · 실습 서버를 모두 끕니다.

### 안 켜질 때

| 보이는 것 | 할 것 |
|---|---|
| "Node.js가 없어요" | Node.js 24를 깔고 다시 켜기 (깐 뒤 창을 새로 열어야 인식됩니다) |
| "설치하지 못했어요" | 인터넷 확인 후 다시 켜기. 계속되면 `node_modules` 폴더를 지우고 다시 |
| "앱 서버가 꺼졌어요 … 포트" | 다른 프로그램이 3000 · 4100을 쓰는 중. 그 프로그램을 끄거나, `RECALLER_PORT` · `PROJECT_COURSE_URL` 환경 변수로 다른 포트 |
| 알고리즘 채점이 안 됨 | Python이 PATH에 있는지 (`python --version`) |

## 데이터

- 처음 켜면 **예시가 하나씩** 들어 있습니다: 자료(직접 만든 "그래프 탐색 BFS·DFS" 강의 노트 9쪽의 자료 지도 · 기억 카드), 알고리즘(내장 문제 「소문이 퍼진 사람 수」를 두 번 틀렸다 맞힌 기록 · 총정리 · 상황 재현 장면 2개). 예시는 `seed/data`에 있습니다.
- 공부 기록 · 넣은 PDF · 로그인 정보는 **이 폴더의 `data/`에만** 저장됩니다. 어디로도 올리지 않습니다(창 메뉴 → 데이터 폴더 열기).
- 로그인 토큰은 암호화해 두고, 열쇠는 사용자 폴더(`~/.study-forge`)에 따로 둡니다.
- 처음부터 다시: 앱을 끄고 `data/` 폴더 이름을 바꾸면 빈 상태로 켜집니다.
- 다른 폴더에 두려면 `STUDY_FORGE_DATA_DIR` 환경 변수.

## 용량

GitHub에 올라가는 것은 코드뿐입니다(약 7MB). 나머지는 켤 때 내 PC에 설치됩니다.

| 무엇 | 크기 | 어디 |
|---|---|---|
| 코드 · 문서 | 약 7MB | 저장소 |
| 앱 패키지 | 약 0.5GB | `node_modules` |
| 실습 튜터 (OpenCode) | 약 0.4GB | `experiments/project-course/node_modules` |
| 데스크톱 창 (Electron) | 약 0.27GB | `desktop/node_modules` |
| 빌드한 화면 | 약 30MB | `.next` |
| (Node가 22·23일 때만) 실습용 Node 24 | 약 0.18GB | `experiments/project-course/.node24` |

합쳐서 **약 1.2GB**, 공부 기록은 `data/`에 따로 쌓입니다. 지울 때는 폴더를 통째로 지우면 됩니다(+ `~/.study-forge`).

### AI 사용량

AI 호출은 로그인한 ChatGPT 계정의 사용량을 씁니다. PDF 50쪽 하나로 기억을 만들면 호출 16번쯤입니다.

## 시험

```bash
npm test                 # 253개 (파이썬을 실제로 돌리는 채점 시험 포함, AI 없음)
npx tsc --noEmit -p .    # 타입 검사
```

## 폴더

| 폴더 | 무엇 |
|---|---|
| `src/` | 앱. 화면 `src/app/study`, API `src/app/api`, 기능 `src/lib` |
| `desktop/` | 데스크톱 창(Electron): 빌드 · 서버 켜고 끄기 |
| `experiments/project-course/` | 실습 코스 서버와 VS Code 연결 확장 |
| `docs/` | 설계 · 동작 설명 · 측정 결과 · 구조도 |

## 브랜치

| 브랜치 | 무엇 |
|---|---|
| `recaller/v3-release` (이 브랜치) | 최종 제출판(11/20). 상황 재현 · 유튜브 요약 · 실습 복습 자료 포함 |
| `release` | 11/13 배포판(1번 판을 줄인 것) |
| `recaller/v3-scene` | 3번 판 개발 브랜치(제출 뒤 작업: Java 채점, 튜터 방식 고르기 등) |

## 라이선스 · 출처

- 글꼴 Pretendard: SIL Open Font License (`experiments/project-course/web/Pretendard-LICENSE.txt`)
- 알고리즘 문제 목록은 문제 번호 · 제목만 담고, 문제 원문은 담지 않습니다.

---

화면과 영상은 실제 실행 화면입니다. 공개 저장소라 문제 원문과 강의 자료가 보이는 부분은 흐리게 처리했습니다.
