# ScoreBridge — 오선보 ↔ 숫자보(간보) 양방향 변환 앱 (Web · macOS · Windows)

**API 토큰을 전혀 쓰지 않는** 웹앱 / macOS / Windows 악보 변환기입니다. 악보 처리는 내 컴퓨터에서 하며, 숫자보 이미지 글자 인식처럼 일부 기능은 처음 쓸 때 무료 파일을 인터넷에서 내려받습니다.

## 주요 기능
- **지원 입력 파일**: PDF (`.pdf`), MusicXML (`.musicxml`, `.xml`, `.mxl`), 이미지 (`.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`), 간보 텍스트 (`.txt`, `.jianpu`)
- **양방향 변환**:
  - 일반 악보(오선보) ↔ 숫자보(간보 / Jianpu) 자동 감지 및 변환
  - 이명동음 오류 없는 정확한 음이름/계이름 표기 (`Dm` = 레·파·라, `Cmaj7` = 도·미·솔·시)
- **코드 입력 및 동시 표시 (12종)**:
  - `Major`, `m`, `maj7`, `m7`, `7`, `sus4`, `dim`, `aug`, `m7b5`, `dim7`, `add9`, `b5`
  - 한 마디당 1코드 입력으로 일반 마디선(`|`) 기반 코드 악보 생성 또는 기존 멜로디 위 코드 오버레이 (숫자보·오선보 동시 표시 + 화음 미리듣기)
- **다국어 UI 지원**: 한국어 (`한국어`), 중국어 간체 (`简体中文`), 영어 (`English`)
- **내보내기**: PDF, MusicXML (`.musicxml`), PNG, SVG, 간보 텍스트 (`.txt`)

## 실행 및 빌드

```bash
# 의존성 설치
npm install

# 웹앱 실행 (http://localhost:5173)
npm run dev

# 데스크톱 앱 실행 (macOS / Windows)
npm start

# macOS 설치 파일 (.dmg arm64 & x64) 빌드 -> release/
npm run dist:mac

# Windows 설치 파일 (.exe NSIS & 포터블) 빌드 -> release/
npm run dist:win

# macOS + Windows 동시 빌드
npm run dist:all
```

> Claude Code 또는 OpenAI Codex에서 이어서 개발하려면 [`HANDOFF.md`](./HANDOFF.md) (및 `CLAUDE.md`, `AGENTS.md`)를 참고하세요.
