# 02. 배포 환경 회원가입·로그인 점검 및 수정

## 점검 결과 (2026-12-14)

| 대상 | 결과 |
| --- | --- |
| `https://gamja-market-pearl.vercel.app` (production 별칭, 보호 없음) | 가입 201 → `/me` 200 → 로그아웃 204 → 로그인 200 정상. 검증 워커가 브라우저로 재확인. |
| `https://gamja-market-solja1.vercel.app`, `*-git-develop-*` 등 그 밖의 vercel.app 도메인 | Vercel SSO 보호(all_except_custom_domains)로 302 → vercel.com 로그인. 보호를 통과해도 API가 `403 ORIGIN_NOT_ALLOWED`. |
| 최신 배포 `dpl_35g7DcM2Dcheyv2RG27rbvBskxfb` (develop, preview) | develop 브랜치에 master의 배포 수정 커밋(0f9a1a8, e5e7e9a)이 없어 프론트가 `http://localhost:8000`으로 API를 호출. 또한 환경변수가 production 대상으로만 등록되어 preview 백엔드는 DB/설정이 없음. |
| Supabase `gamja-market` | `users`, `sessions`, `alembic_version` 테이블 존재(마이그레이션 적용됨). |

## 원인

1. **허용 출처가 고정 목록뿐**: `require_allowed_origin`이 `FRONTEND_ORIGINS`(pearl 도메인만 등록)에 없는 Origin을 모두 거부한다.
   Vercel Services로 프론트·API가 같은 도메인에서 서비스되므로 다른 별칭/배포 URL로 접속하면 동일 출처 요청인데도 403이 난다.
2. **브랜치 불일치**: same-origin API 호출(`NEXT_PUBLIC_API_BASE_URL` 미설정 시 production에서 `""`)과
   Supabase 트랜잭션 풀링 대응(`prepare_threshold=None`, `postgres://` 스킴 보정)이 master에만 있고 develop에는 없다.
3. **preview 환경변수 없음**: `DATABASE_URL`, `FRONTEND_ORIGINS`, `APP_ENV`가 production 대상으로만 등록되어 있다(설정 사항, 코드 수정 아님).

## 수정

- `feature/login-register-fix`에 `origin/master`를 병합해 배포 수정 커밋을 반영.
- `backend/app/api/dependencies.py`: `FRONTEND_ORIGINS`에 있거나, 요청이 도착한 공개 출처
  (`X-Forwarded-Proto`/`X-Forwarded-Host`, 없으면 `Host`)와 Origin이 정확히 같으면 허용.
  Origin이 없거나 다른 출처·다른 스킴이면 계속 403. 브라우저는 Origin/Host를 위조할 수 없으므로 CSRF 방어 수준은 유지된다.
- `backend/tests/test_origin_policy.py`: 허용/거부 단위 테스트 6건.

## 남은 작업 (외부 영향, 승인 필요)

- 이 브랜치를 develop/master에 반영해 재배포.
- preview 배포에서도 동작시키려면 Vercel 환경변수를 preview 대상에도 등록(또는 preview 전용 DB 사용).
- 다른 vercel.app 도메인을 공개하려면 Deployment Protection 설정 조정 필요.
