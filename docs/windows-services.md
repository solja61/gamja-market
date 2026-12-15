# Windows 개발 서버

Git, Windows PowerShell 5.1, Node.js 22 LTS 이상(npm 포함), uv와 Python 3.12 이상이 필요하다. 저장소 루트에서 실행한다.

명령 프롬프트(CMD)에서는 아래 명령 중 하나를 선택한다. `start`는 CMD 내장 명령이므로 `.cmd` 확장자를 포함한다.

```bat
start.cmd
restart.cmd
stop.cmd
```

PowerShell에서는 다음 명령을 사용한다.

```powershell
.\start.ps1
.\restart.ps1
.\stop.ps1
```

각 명령은 독립적으로 사용한다. 실행 정책으로 차단되면 신뢰하는 체크아웃에서 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1`처럼 해당 실행에만 정책을 지정한다.

- **start**는 현재 워크트리의 Next.js와 FastAPI를 백그라운드에서 시작한다. 이미 관리 중인 서버가 있으면 그대로 두고 오류를 반환한다.
- **restart**는 같은 Git 저장소에 연결된 워크트리의 관리 서버를 종료하고 현재 워크트리에서 시작한다. 기존 서버가 없어도 된다. 종료 후 설치나 기동에 실패하면 이전 서버는 자동 복원되지 않는다.
- **stop**은 어느 연결 워크트리에서든 관리 중인 두 서버와 자식 프로세스를 강제 종료한다. 처리 중인 요청은 끊길 수 있다. 이미 중지된 경우에도 성공한다.

첫 실행 시 frontend/node_modules가 없으면 npm ci를 실행하며, 기동마다 backend/.venv에 uv sync --locked --inexact를 실행한다. 프론트 의존성이 변경되면 직접 frontend에서 npm ci를 실행한다. 기존 환경 파일을 덮어쓰지 않는다. FastAPI 코드 변경 후에는 restart를 실행한다.

브라우저에서 [홈](http://localhost:3000)과 [API 문서](http://localhost:8000/docs)를 연다. 두 서버는 127.0.0.1에만 바인딩한다. 쿠키와 CORS를 위해 브라우저 주소는 localhost로 통일한다.

## 인증과 데이터베이스

서비스 기동과 재기동에는 DB 마이그레이션이 필요하지 않다. `MIGRATION_DATABASE_URL`이 Supabase를 가리키면 로컬에서 실행한 마이그레이션도 원격 DB에 적용되므로 서비스 기동 절차에서는 실행하지 않는다.

기동 검사는 3000의 홈 HTML과 8000의 OpenAPI 제목을 확인한다. 회원가입과 로그인은 스키마가 준비된 개발 DB에 연결해 별도로 검증한다.

## 충돌 및 장애 확인

Git 공통 디렉터리의 gamja-services.lock을 배타적으로 열어 동시 명령을 차단한다. 파일이 남아 있어도 명령 종료 시 잠금은 해제된다. gamja-services.id가 가리키는 Windows Job Object만 종료한다. 이 파일을 실행 중에 지우거나 수정하지 않는다. 별도 clone, 수동 실행, 구버전 워커 등 관리 밖의 프로세스가 포트를 사용하면 직접 소유자를 확인하고 해당 서버를 실행한 터미널에서 중지한다.

기동 시 출력된 gamja-logs 하위 실행별 폴더에서 host.err, api.err, web.err와 각 서버의 .log를 확인한다. 로그는 자동 삭제되지 않는다. 설치 이후 약 120초 내에 준비되지 않거나 한 서버가 종료되면 같은 그룹도 정리한다. 실행 중인 터미널 환경에서 중첩 Job Object 할당을 제한하면 일반 Windows PowerShell에서 실행한다.
