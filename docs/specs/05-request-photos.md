# 05. 사진 등록 — Supabase Storage 연동과 구매요청 사진 첨부

> 커리큘럼 5단계 스펙 문서
> 상태: **초안 · 사람 검토 대기** (구현·커밋 전) · 작성일: 2026-12-16
> 선행: 3단계(`03-buy-requests.md`) 완료본(master `761f2d5`). 4단계(판매자 지원)와 **독립적으로 병합 가능**하도록 설계한다(10절).

## 1. 목표와 범위

로그인한 구매자가 구매요청을 등록할 때 **사진을 0~5장 선택적으로 첨부**하고, 누구나 목록 카드와 상세 화면에서 그 사진을 볼 수 있게 한다. 사진 파일은 **Supabase Storage**에 저장하고, PostgreSQL에는 파일 경로·소유자·첨부 상태만 저장한다. 사진 바이트는 **Vercel 함수(FastAPI)를 거치지 않고** 브라우저가 Storage로 직접 올린다(서명된 업로드 URL 방식, 3절).

### 1.1 포함

- `request_photos` 테이블과 Alembic 마이그레이션(`20261216_s5_request_photos`, 4단계 `20261216_s4_applications`와 겹치지 않는 ID)
- 백엔드 Storage 어댑터(`SupabaseStorage`)와 테스트용 가짜 구현
- 업로드 티켓 API `POST /api/request-photos` (서명된 업로드 URL 발급)
- 등록 API `POST /api/requests`에 선택 필드 `photoIds` 추가, 첨부 검증(소유자·만료·Storage 실재·크기·형식·매직 바이트)
- 목록·상세 응답에 `imageUrl`(대표 사진)·`photos` 추가 — **사진 없는 요청의 응답은 3단계와 키 집합이 같음**
- 등록 폼 사진 선택·미리보기·업로드 상태·재시도·삭제, 클라이언트 리사이즈(EXIF 제거)
- 카드 대표 사진, 상세 사진 갤러리, 이미지 로드 실패 시 카테고리 아이콘 대체
- 첨부되지 않은(고아) 사진 정리 명령(수동 실행)
- Supabase 버킷·환경변수·Vercel 배포 절차, 백엔드·프론트·브라우저 테스트 기준(RED 목록)

### 1.2 제외

| 항목 | 단계·사유 |
| --- | --- |
| 등록 후 사진 추가·교체·삭제, 순서 변경(드래그) | 구매요청 수정 기능 자체가 범위 밖 |
| 업로드 중 진행률(%) 표시 | `fetch`는 업로드 진행률을 주지 않음. 상태 문구만 표시 |
| 서버 측 이미지 변환·썸네일 생성, Supabase Image Transformation | 유료 플랜 기능·비용. 클라이언트 리사이즈로 대체 |
| 고아 사진 정리의 자동 스케줄(Vercel Schedules 등) | 운영 확장 항목. 이번 단계는 수동 명령만(9절 결정 D7) |
| HEIC/HEIF, GIF, SVG 업로드 | 브라우저 디코딩 불가·애니메이션·XSS 위험. 허용 안 함 |
| 판매자 지원 사진, 채팅 사진 | 4·6단계 범위 밖 |
| 사진 신고·검수(유해 이미지 필터링) | 운영 확장 항목 |

## 2. 저장소 현황 조사 결과

| 위치 | 현재 상태 | 5단계 대응 |
| --- | --- | --- |
| `frontend/src/features/requests/RequestForm.tsx:356` | `photo-placeholder` 비활성 버튼 "사진 · 5단계에서 지원 예정" | `PhotoPicker`로 교체 |
| `frontend/src/features/requests/RequestVisual.tsx` | `request.imageUrl`이 있으면 `next/image` `fill`로 표시. **`next.config.ts`에 `images.remotePatterns`가 없어** 원격 URL이면 런타임 오류 | `unoptimized`로 표시(Vercel 이미지 최적화 미사용, 6.5절), `onError` 시 아이콘 대체 |
| `frontend/src/lib/api/requests.ts` `parsePurchaseRequest` | `imageUrl`은 `undefined` 또는 문자열만 허용. **`null`이면 응답 전체를 `NETWORK_ERROR`로 처리** | 서버는 사진이 없을 때 `imageUrl`·`photos` 키를 **생략**한다(4.1절). 새 파서는 누락·`null`을 모두 "사진 없음"으로 관대하게 처리 |
| `frontend/src/lib/api/client.ts` `request()` | 모든 호출에 API base URL·`credentials: "include"`·JSON 본문 | Storage 업로드는 이 함수를 **쓰지 않는다**(쿠키를 외부로 보내지 않음). 티켓·등록 API는 그대로 사용 |
| `frontend/src/lib/api/client.ts` `KNOWN_CODES`, `src/types/auth.ts` `ApiErrorCode` | `RATE_LIMITED` 포함, `STORAGE_UNAVAILABLE` 없음 | `STORAGE_UNAVAILABLE` 추가 |
| `frontend/src/types/index.ts` | `PurchaseRequest.imageUrl?: string`, `CreatePurchaseRequestInput` 7개 필드 | `RequestPhoto`, `photos?: RequestPhoto[]`(선택 필드로 추가해 기존 fixture·4단계 테스트 컴파일 유지), `photoIds?: string[]` |
| `backend/app/api/requests.py` `_body_fields` | 허용 키 7개 외에는 `_form`으로 매핑 | `photoIds`, `photoIds.<index>` 키 허용 |
| `backend/app/schemas/requests.py` | `PurchaseRequestCreate`는 `extra="forbid"`, strict. `PurchaseRequestOut`에 이미지 필드 없음 | `photo_ids`(alias `photoIds`) 선택 필드, `PurchaseRequestOut`에 `image_url`·`photos` 선택 필드 + 없으면 직렬화 생략 |
| `backend/app/services/purchase_requests.py` `_out`, `create` | 단건 변환, 단일 트랜잭션 insert | 사진 조회(N+1 없이 `IN` 1회), 생성 시 사진 검증·첨부를 같은 트랜잭션에서 수행 |
| `backend/app/main.py` | CORS `GET/POST/OPTIONS`, 헤더 `Content-Type`만, 8 KiB 본문 제한(`json_body.py`) | 새 라우터 포함. CORS 변경 없음(새 메서드·헤더 불필요) |
| `backend/app/core/config.py` | `database_url`, `frontend_origins`, `app_env`, `session_ttl_seconds` | `supabase_url`, `supabase_secret_key`(SecretStr), `photo_bucket` 추가. 미설정이면 사진 기능만 비활성 |
| `backend/pyproject.toml` | `httpx`는 dev 의존성만 | `httpx`를 런타임 의존성으로 이동(Storage REST 호출) |
| `backend/tests/test_purchase_requests_api.py:92` | 등록 응답을 **dict 전체 일치**로 검증 | 사진 없는 응답 키 집합을 바꾸지 않으므로 수정 불필요 |
| `backend/tests/test_purchase_requests_api.py:64` | `test_migration_round_trip`가 head를 **`"20261214_0002"`로 하드코딩** | 새 마이그레이션이 추가되면 실패 → head를 스크립트 디렉토리에서 계산하도록 수정(4단계도 같은 줄을 고칠 가능성이 높음, 10.3절) |
| `backend/tests/conftest.py` | 테스트마다 고유 스키마 + `alembic upgrade head` | 그대로. 가짜 Storage fixture는 **새 테스트 파일 안에** 둔다(4단계와 conftest 충돌 회피) |
| `compose.yaml` | Postgres 1개(`127.0.0.1:5432`, 볼륨 `postgres_data`). **모든 워크트리가 같은 DB를 공유** | 병렬 검증 시 마이그레이션 충돌 주의(7.1·10.4절) |
| `vercel.json` | Services: `/api/(.*)` → backend, 나머지 → frontend, `icn1` | 변경 없음. 사진 바이트는 Vercel을 거치지 않음 |
| `docs/specs/02-*.md` | preview 환경에 환경변수 없음, vercel.app 도메인 SSO 보호 | 새 환경변수도 Production만 우선 등록, preview는 사진 비활성으로 동작(7.3절) |

## 3. 아키텍처 결정: 서명된 업로드 URL로 브라우저 직접 업로드

### 3.1 선택지 비교

| 방식 | 장점 | 문제 |
| --- | --- | --- |
| A. 브라우저 → FastAPI multipart → Storage | 구현 단순, 서버가 바이트를 직접 검사·변환 | **Vercel 함수 요청 본문 4.5 MB 한도**에 사진 여러 장이 걸림. 함수 실행시간·대역폭 비용, `python-multipart` 추가, 8 KiB 본문 제한 정책과 충돌 |
| B. 브라우저 → Supabase Storage 직접 (anon key + RLS) | 서버 부하 없음 | 인증이 FastAPI 세션 쿠키라 **Supabase Auth 사용자가 없음** → RLS로 회원별 권한 표현 불가. 커리큘럼 원칙(Supabase Auth 미사용)과 충돌 |
| **C. FastAPI가 서명된 업로드 URL 발급 → 브라우저가 그 URL로 PUT** (채택) | 바이트가 Vercel을 거치지 않음, 권한 판단은 기존 세션 인증, Storage 비밀 키는 서버에만 | 업로드 완료 후 첨부 시점 검증, 고아 파일 정리 필요 |

### 3.2 전체 흐름

```
[브라우저]                          [FastAPI on Vercel]                 [Supabase]
1. 파일 선택 → 클라이언트 검증·리사이즈(WebP/JPEG, EXIF 제거)
2. POST /api/request-photos ───────▶ Origin·세션 확인, 한도 확인
   {contentType, size}                request_photos 행(PENDING) INSERT·COMMIT
                                      서명 URL 요청 ───────────────────▶ POST /storage/v1/object/upload/sign/...
   ◀─────────────── 201 {photo:{id, uploadUrl, headers, expiresAt}}
3. PUT uploadUrl (파일 바이트, 쿠키 없음) ─────────────────────────────▶ 버킷 저장(크기·MIME 버킷 제한)
4. (다른 입력 작성 후) POST /api/requests {..., photoIds:[...]}
                                  ───▶ 검증 → 사진 행 확인(소유자·PENDING·미만료)
                                      Storage 실재·크기·MIME·매직 바이트 확인 ─▶ HEAD/Range GET
                                      트랜잭션: 요청 INSERT + 사진 ATTACHED 전환 → COMMIT
   ◀─────────────── 201 {request:{..., imageUrl, photos}}
5. 화면은 공개 URL(<SUPABASE_URL>/storage/v1/object/public/<bucket>/<path>)로 이미지 로드
```

- 업로드는 **사진 선택 즉시** 시작한다(사용자가 나머지 입력을 쓰는 동안 끝나도록). 제출 시점에는 업로드가 끝난 사진 ID만 보낸다.
- 구매요청은 **사진과 함께 한 번에** 생긴다. "요청은 생겼는데 사진 첨부는 실패"하는 중간 상태를 만들지 않기 위해, 사진을 먼저 올리고 등록 트랜잭션에서 첨부한다.

## 4. 데이터 모델

### 4.1 `request_photos` 테이블

| 컬럼 | 타입·제약 | 설명 |
| --- | --- | --- |
| `id` | UUID PK, 서버 생성(uuid4) | 사진 ID. 클라이언트가 `photoIds`로 참조 |
| `uploader_id` | UUID NOT NULL, FK → `users.id` ON DELETE CASCADE | 티켓을 받은 회원. 세션에서만 결정 |
| `request_id` | UUID NULL, FK → `purchase_requests.id` ON DELETE CASCADE | 첨부된 요청. PENDING이면 NULL |
| `storage_path` | varchar(100) NOT NULL, UNIQUE `uq_request_photos_storage_path` | 버킷 내 경로 `requests/{id}.{ext}`. **회원 ID를 경로에 넣지 않는다**(공개 URL로 `buyer_id` 노출 방지) |
| `content_type` | varchar(20) NOT NULL, CHECK `ck_request_photos_content_type` (`image/jpeg`,`image/png`,`image/webp`) | 티켓 발급 시 선언값 |
| `size_bytes` | integer NOT NULL, CHECK `ck_request_photos_size` (`size_bytes BETWEEN 1 AND 5242880`) | 선언 크기(5 MiB 이하). 첨부 시 실제 크기와 비교 |
| `status` | varchar(10) NOT NULL DEFAULT `'PENDING'`, CHECK (`PENDING`,`ATTACHED`) | |
| `position` | smallint NULL, CHECK `position BETWEEN 0 AND 4` | 요청 안 순서. 0이 대표 사진 |
| `created_at` | timestamptz NOT NULL DEFAULT `CURRENT_TIMESTAMP` | |
| `expires_at` | timestamptz NOT NULL | 첨부 가능 기한 = 생성 + 24시간 |
| `attached_at` | timestamptz NULL | |

- 상태 일관성 CHECK `ck_request_photos_state`:
  `(status='PENDING' AND request_id IS NULL AND position IS NULL AND attached_at IS NULL) OR (status='ATTACHED' AND request_id IS NOT NULL AND position IS NOT NULL AND attached_at IS NOT NULL)`
- UNIQUE `uq_request_photos_request_position (request_id, position)` — position 0~4 CHECK와 합쳐 **요청당 최대 5장을 DB가 보장**한다(PENDING 행은 NULL이라 제약 대상 아님).
- 인덱스: `ix_request_photos_uploader_created_at (uploader_id, created_at DESC)`(발급 한도 계산), `ix_request_photos_status_expires_at (status, expires_at)`(정리), `ix_request_photos_request_id (request_id)`(조회).
- `purchase_requests` 테이블은 **변경하지 않는다**(4단계와의 충돌 최소화, `imageUrl` 컬럼을 두지 않고 position 0에서 파생).
- 요청이 삭제되면 행은 CASCADE로 지워지지만 Storage 객체는 남는다. 요청 삭제 기능이 없으므로 테스트에서만 발생하며, 정리 명령 대상은 아니다(9절 D8).

### 4.2 SQLAlchemy 모델·마이그레이션

- `backend/app/db/models.py` 끝에 `RequestPhoto` 모델 추가. `PurchaseRequest`에 관계를 추가하지 않고 저장소 함수로 조회한다(4단계가 같은 클래스를 수정해도 충돌 줄이기).
- 마이그레이션 파일 `backend/migrations/versions/20261216_s5_request_photos.py`
  - `revision = "20261216_s5_request_photos"`, `down_revision = "20261214_0002"`
  - 명명은 4단계 초안의 `20261216_s4_applications`와 같은 규칙(`날짜_s<단계>_<주제>`)을 따른다. 단계 번호가 ID에 들어가 병렬 브랜치끼리 겹치지 않는다. Alembic 기본 `alembic_version.version_num`은 `varchar(32)`이므로 ID는 32자 이하(이 ID는 26자)로 유지한다.
  - `upgrade()`: 테이블·CHECK·FK·UNIQUE·인덱스 생성. `downgrade()`: 인덱스·테이블 삭제.
  - **한번 어떤 DB(개발 공유 DB 포함)에든 적용된 뒤에는 `revision`·`down_revision`을 바꾸지 않는다.** 4단계와의 통합은 merge 마이그레이션으로 한다(10.2절).

## 5. API 계약

### 5.1 응답 객체 `PurchaseRequest` 확장

사진이 있는 경우:

```json
{
  "id": "6f1c2e7a-8d43-4b8f-9a51-2c0e5d7b1a90",
  "title": "아이폰 15 프로 256GB 구해요",
  "...": "3단계 필드 그대로",
  "imageUrl": "https://<project>.supabase.co/storage/v1/object/public/request-photos/requests/0b9e...a1.webp",
  "photos": [
    { "id": "0b9e...a1", "url": "https://<project>.supabase.co/storage/v1/object/public/request-photos/requests/0b9e...a1.webp" },
    { "id": "77c2...f0", "url": "https://.../requests/77c2...f0.jpg" }
  ]
}
```

**호환 규칙**

1. 사진이 없으면 `imageUrl`·`photos` 키를 **둘 다 생략**한다(`null`·`[]` 아님). 사진 없는 요청의 JSON은 3단계와 키 집합이 같다.
   - 이유: 배포 직후 브라우저에 남아 있는 3단계 번들의 파서는 `imageUrl: null`을 거부하고, 3단계·4단계 테스트는 응답 dict 전체를 비교한다.
2. 사진이 있으면 `imageUrl == photos[0].url`이고 `photos`는 `position` 오름차순, 1~5개다. 3단계 번들은 `imageUrl` 문자열을 허용하고 `photos`는 무시하므로 깨지지 않는다(단, 3단계 번들의 `RequestVisual`은 `remotePatterns` 문제로 이미지 표시에 실패할 수 있음 — 같은 배포에서 프론트가 함께 바뀌므로 새로고침 시 해소).
3. URL은 DB에 저장하지 않고 `supabase_url` + 버킷 + `storage_path`로 응답 시 만든다(도메인 변경에 강함).
4. 목록·상세·등록 응답 모두 같은 형태다. 목록은 페이지 항목의 사진을 **쿼리 1회**(`WHERE request_id = ANY(:ids) AND status='ATTACHED' ORDER BY request_id, position`)로 가져온다(N+1 금지).
5. Storage 설정이 없는 환경(preview 등)에서 사진이 있는 요청을 조회하면 URL을 만들 수 없으므로 해당 요청은 사진 없는 형태로 응답한다(오류 아님).

### 5.2 엔드포인트

| 메서드·경로 | 인증 | 요청 | 성공 응답 |
| --- | --- | --- | --- |
| POST `/api/request-photos` **(신규)** | 세션 쿠키 필수 + Origin | `{"contentType":"image/webp","size":482113}` | 201 `{"photo":{"id","uploadUrl","uploadHeaders":{"Content-Type":"image/webp","x-upsert":"false"},"expiresAt"}}` |
| POST `/api/requests` (변경) | 기존과 동일 | 3단계 본문 + 선택 `photoIds` | 201, 5.1 형태 |
| GET `/api/requests`, `/api/requests/{id}` (변경) | 불필요 | 기존과 동일 | 5.1 형태 |

- 경로를 `/api/requests/photos`가 아닌 `/api/request-photos`로 분리한다. `GET /api/requests/{id}` 경로와 혼동을 피하고, 4단계가 `/api/requests/{id}/applications` 등을 추가해도 라우트 순서 충돌이 없다.
- 업로드 URL 발급은 **한 장에 한 번** 호출한다(사진별 독립 재시도).
- 삭제 API는 두지 않는다. 폼에서 지운 사진은 PENDING으로 남았다가 정리 명령으로 지워진다(CORS에 DELETE 추가 불필요).

### 5.3 `POST /api/request-photos` 규칙

**처리 순서**: Origin(403) → 세션 인증(401, 쿠키 만료 헤더) → Content-Type(415) → 본문 크기 8 KiB(413) → JSON(400) → 검증(422) → Storage 설정 확인(503 `STORAGE_UNAVAILABLE`) → 발급 한도(429) → 행 INSERT·COMMIT → 서명 URL 요청 → 201.

| 필드 | 규칙 |
| --- | --- |
| `contentType` | `image/jpeg`, `image/png`, `image/webp` 중 하나(정확히 일치, 소문자). 그 밖(`image/gif`, `image/svg+xml`, `image/heic` 등)은 422 `fields.contentType` "JPG, PNG, WEBP 사진만 올릴 수 있어요." |
| `size` | JSON 정수, 1 ~ 5,242,880(5 MiB). 위반 시 422 `fields.size` "사진은 한 장에 5MB 이하만 올릴 수 있어요." |
| 그 밖의 필드, `null` | 422 (`extra="forbid"`, strict) |

- **발급 한도**: 회원당 최근 24시간 동안 발급한 티켓이 30개 이상이면 429 `RATE_LIMITED`, `Retry-After`(초) 헤더, "사진을 너무 많이 올렸어요. 잠시 후 다시 시도해 주세요." (프론트 `parseRetryAfter`가 이미 지원.) 같은 회원의 동시 요청으로 1~2개 초과될 수 있음을 허용한다(행 잠금 없음).
- **저장 경로**: `requests/{photo_id}.{ext}` (`jpeg→jpg`, `png`, `webp`).
- **순서와 실패**: 행을 먼저 COMMIT한 뒤 서명 URL을 요청한다. 서명 요청이 실패·타임아웃이면 그 행을 삭제(별도 트랜잭션)하고 503 `STORAGE_UNAVAILABLE`. 행 삭제마저 실패해도 PENDING 행이므로 정리 명령이 처리한다. 서명 요청은 객체를 만들지 않으므로 Storage에 고아가 생기지 않는다.
- **서명 URL**: Supabase Storage REST `POST {SUPABASE_URL}/storage/v1/object/upload/sign/{bucket}/{path}` (헤더 `Authorization: Bearer <secret>`, `apikey: <secret>`, `x-upsert: false`). 응답의 상대 URL(`/object/upload/sign/...?token=...`)을 `{SUPABASE_URL}/storage/v1` 기준 절대 URL로 바꿔 `uploadUrl`로 반환한다. 토큰 유효기간은 Supabase 고정값(2시간)이며 `expiresAt`은 `min(행 expires_at, 발급+2h)`로 보고한다.
- `uploadUrl`의 `token`은 해당 경로 1개에 대한 쓰기 권한이다. **응답 외에는 어디에도(로그·오류 메시지·DB) 남기지 않는다.**
- 구현 전 확인(스파이크): 실제 Supabase 프로젝트에서 서명 응답 형식, 서명 URL로의 raw body `PUT` 허용 여부와 저장되는 `content-type`, `x-upsert: false` 동작을 한 번 확인하고 결과를 11절에 기록한다. 형식이 다르면 어댑터만 고치고 이 계약은 유지한다.

### 5.4 브라우저 → Storage 업로드 (FastAPI 밖)

- `fetch(uploadUrl, { method: "PUT", headers: uploadHeaders, body: blob, credentials: "omit", signal })`.
- 쿠키·세션을 보내지 않는다. `getApiBaseUrl()`·`request()`를 쓰지 않는다.
- 성공: 2xx. 실패: 4xx(토큰 만료·크기 초과·MIME 거부·이미 존재) / 5xx / 네트워크 → 그 사진만 "실패" 상태(6.3절). 재시도 시 **새 티켓부터 다시 발급**한다(기존 ID는 버림 → 정리 대상).
- 버킷 수준 방어: `file_size_limit = 5MB`, `allowed_mime_types = [image/jpeg, image/png, image/webp]`(7.2절).

### 5.5 `POST /api/requests`의 `photoIds`

| 필드 | 필수 | 규칙 |
| --- | --- | --- |
| `photoIds` | 아니오 | 문자열 배열 0~5개. 각 항목은 UUID 문자열, 중복 금지. **배열 순서 = 표시 순서**, 첫 항목이 대표 사진. 빈 배열과 생략은 같음. `null`은 422 |

**처리 순서** (3단계 순서 뒤에 추가): Origin(403) → 세션(401) → 415 → 413 → 400 → 형식 검증(422, `fields.photoIds`) → **사진 행 확인**(422, `fields["photoIds.<i>"]`) → **Storage 확인**(422 또는 503) → 트랜잭션(요청 INSERT + 사진 첨부) → 201.

사진 행 확인 (잠금 없이 1회 조회):

| 상황 | 결과 (`i`는 `photoIds` 배열 인덱스) |
| --- | --- |
| 행이 없음 / 다른 회원의 사진 / `expires_at` 지남 | 422 `fields["photoIds.i"]` "사진을 찾을 수 없어요. 다시 올려 주세요." (다른 회원 사진의 존재 여부를 구분해 노출하지 않음) |
| 이미 ATTACHED | 422 `fields["photoIds.i"]` "이미 등록에 사용된 사진이에요. 다시 올려 주세요." |

Storage 확인 (사진마다, 트랜잭션 **밖**에서, 각 호출 타임아웃 5초):

| 확인 | 실패 시 |
| --- | --- |
| 객체 존재(HEAD 또는 info) | 422 `photoIds.i` "사진 업로드가 끝나지 않았어요. 다시 올려 주세요." |
| 실제 크기 ≤ 5 MiB, 저장된 `content-type` == 선언값 | 422 `photoIds.i` "사진 파일을 확인할 수 없어요. 다시 올려 주세요." |
| 앞 16바이트(Range GET) 매직 바이트가 선언 형식과 일치 (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`) | 위와 같음 |
| Storage 미설정, 연결 실패, 타임아웃, 5xx | 503 `STORAGE_UNAVAILABLE` "사진을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." — DB 변경 없음 |

- 여러 사진이 실패하면 실패한 인덱스를 모두 `fields`에 담는다(Storage 확인은 행 확인을 통과한 사진만).
- 트랜잭션: `purchase_requests` INSERT → `UPDATE request_photos SET status='ATTACHED', request_id=:rid, position=:i, attached_at=now() WHERE id=:pid AND uploader_id=:buyer AND status='PENDING' AND request_id IS NULL` (사진별, 영향 행 수 확인). 하나라도 0행이면(동시 이중 제출) 전체 롤백 후 422 `photoIds.i` "이미 등록에 사용된 사진이에요…". UNIQUE 위반(`uq_request_photos_request_position`)도 같은 처리.
- COMMIT 실패·그 밖의 `SQLAlchemyError` → 롤백, 503 `SERVICE_UNAVAILABLE`. 사진은 PENDING으로 남으므로 **같은 `photoIds`로 재시도하면 성공**한다(만료 전까지).
- 사진이 없거나 `photoIds: []`이면 Storage를 호출하지 않으며 **Storage가 미설정·장애여도 3단계와 똑같이 등록된다.**
- 본문 크기: 3단계 최대 입력 + UUID 5개(약 200바이트)도 8 KiB 안에 들어가야 한다(테스트로 확인).

### 5.6 오류 코드

3단계 표에 다음을 추가한다. 형식 `{"error":{"code","message","fields"}}`는 그대로다.

| HTTP | code | 상황 | 프론트 처리 |
| --- | --- | --- | --- |
| 422 | `VALIDATION_ERROR` | `contentType`/`size`/`photoIds` 형식, `photoIds.<i>` 개별 사진 문제 | 해당 사진 항목을 "다시 올려 주세요" 실패 상태로, 사진 영역 포커스 |
| 429 | `RATE_LIMITED` | 24시간 티켓 30개 초과 | 해당 사진 실패 상태 + 한도 안내 |
| 503 | `STORAGE_UNAVAILABLE` **(신규)** | Storage 미설정·장애(티켓 발급 또는 등록 시 확인) | 티켓: 사진 실패 + "지금은 사진을 올릴 수 없어요. 사진 없이 등록할 수 있어요." / 등록: 폼 오류, 입력·사진 유지 |

응답·로그에 서명 URL·토큰·비밀 키·Storage 원본 응답 본문을 넣지 않는다. 로그에는 사진 ID, 단계, HTTP 상태만 남긴다.

## 6. 프론트엔드 설계

### 6.1 API 계층

| 파일 | 내용 |
| --- | --- |
| `src/lib/api/photos.ts` (신규) | `createPhotoUpload({contentType, size}, signal)` → `{id, uploadUrl, uploadHeaders, expiresAt}` (응답 런타임 검증, `uploadUrl`은 `https:` 또는 개발 시 `http:`만), `uploadToStorage(ticket, blob, signal)` (5.4절, 실패 시 `ApiError(status, "NETWORK_ERROR", …)` 대신 전용 `PhotoUploadError`) |
| `src/lib/api/requests.ts` | `parsePurchaseRequest`: `imageUrl`이 `undefined`/`null`이면 없음으로 정규화, `photos`가 없으면 `[]`가 아닌 **필드 없음**으로 두고 사용처에서 `request.photos ?? []`. `photos` 항목은 `{id: string, url: http(s) 문자열}`만 허용, 그 밖은 `NETWORK_ERROR`. `createRequest`: `photoIds`가 비어 있으면 **키를 생략**(3단계 "정확히 7개 키" 테스트 유지), 있으면 8개 키 |
| `src/lib/api/client.ts` | `KNOWN_CODES`에 `STORAGE_UNAVAILABLE` 추가 |
| `src/types/index.ts` | `export interface RequestPhoto { id: string; url: string }`, `PurchaseRequest.photos?: RequestPhoto[]`, `CreatePurchaseRequestInput.photoIds?: string[]` |
| `src/types/auth.ts` | `ApiErrorCode`에 `STORAGE_UNAVAILABLE` |
| `src/lib/data.ts` | `createRequest` 시그니처 그대로(입력 타입 확장만) |

### 6.2 사진 준비 `features/requests/photos/preparePhoto.ts` (신규)

1. 선택 파일 형식 확인: `file.type`이 3종이 아니면 거부 "JPG, PNG, WEBP 사진만 올릴 수 있어요."(HEIC 포함).
2. 원본 크기 20 MB 초과면 디코딩 전에 거부 "사진이 너무 커요."(메모리 보호).
3. `createImageBitmap(file, { imageOrientation: "from-image" })`로 디코딩(실패 시 "사진을 읽을 수 없어요.").
4. 긴 변 1600px 초과면 비율 유지 축소. 캔버스에 그려 `toBlob("image/webp", 0.85)`; WebP 인코딩 미지원(결과 type이 다름)이면 `image/jpeg` 0.85로 재시도. **재인코딩으로 EXIF(GPS 등) 메타데이터가 제거된다.**
5. 결과가 5 MiB 초과면 거부 "사진은 한 장에 5MB 이하만 올릴 수 있어요."
6. 결과 `{ blob, contentType, previewUrl }` (`URL.createObjectURL`, 항목 삭제·언마운트 시 `revokeObjectURL`).

테스트는 jsdom이므로 `createImageBitmap`·캔버스를 스텁하고 분기만 검증한다. 실제 인코딩은 브라우저 시나리오(8.3)로 확인한다.

### 6.3 사진 업로드 상태 `usePhotoUploads` (신규 훅) 와 `PhotoPicker` (신규 컴포넌트)

항목 상태 머신(사진마다 독립):

| 상태 | 표시 | 가능한 동작 |
| --- | --- | --- |
| `preparing` | 미리보기 흐림 + "준비 중…" | 삭제 |
| `uploading` | 미리보기 + 스피너 "올리는 중…" (`aria-busy`) | 삭제(진행 중 요청 abort) |
| `uploaded` | 미리보기 + 완료 표시, 첫 항목에 "대표" 배지 | 삭제 |
| `failed` | 미리보기(있으면) + `role="alert"` 사유 문구 | "다시 시도"(새 티켓부터), 삭제 |
| `rejected` | 선택 직후 클라이언트 검증 실패 — 목록에 넣지 않고 사진 영역 아래 오류 문구만 | — |

- 업로드 동시성 2개. 같은 항목의 중복 업로드 금지.
- 업로드 실패 시 **자동 재시도 없음**(3단계 정책과 동일). "다시 시도"는 해당 항목만.
- 업로드 완료 후 받은 사진 ID는 메모리 상태에만 둔다(localStorage 저장 안 함, 새로고침 시 사라지고 정리 대상이 됨).

`PhotoPicker` UI:

- 기존 `photo-placeholder` 버튼 자리에 `<label>` 버튼 "사진 추가 (n/5)" + 시각적으로 숨긴 `<input type="file" accept="image/jpeg,image/png,image/webp" multiple>`. 5장이면 버튼 비활성 "사진은 최대 5장까지 올릴 수 있어요."
- 한 번에 5장 넘게 고르면 앞에서부터 남은 자리만큼만 추가하고 안내.
- 섬네일 그리드: 각 항목 `<img alt="첨부 사진 n">`, 삭제 버튼 `aria-label="사진 n 삭제"`, 실패 시 "다시 시도" 버튼. 키보드만으로 추가·삭제·재시도 가능.
- 보조 문구: "선택 사항 · 최대 5장, JPG/PNG/WEBP · 첫 사진이 대표 사진이에요."
- 사진 영역 id `photos`(첫 오류 포커스 대상).

### 6.4 `RequestForm` 변경

- `FIELD_ORDER`에 `photos`를 `description` 뒤에 추가, `FOCUS_ID.photos = "photo-add"`.
- 제출 조건: `preparing`/`uploading` 항목이 있으면 제출 버튼 비활성 + "사진을 올리는 중이에요." 안내. `failed` 항목이 있으면 제출 시 클라이언트 오류 "올리지 못한 사진을 다시 시도하거나 삭제해 주세요."로 막고 사진 영역 포커스(요청 0건).
- `createRequest`에 `photoIds = uploaded 항목 ID(화면 순서)`.
- 서버 응답 처리 추가:
  - 422 `fields["photoIds.i"]` → i번째로 보낸 항목을 `failed`(메시지 = 서버 메시지)로 바꾸고 ID 폐기, 사진 영역 포커스. 다른 필드 오류는 3단계대로 함께 표시.
  - 422 `fields.photoIds` → 사진 영역 오류.
  - 503 `STORAGE_UNAVAILABLE` → 폼 오류 "사진을 확인하지 못했어요. 잠시 후 다시 시도하거나 사진을 빼고 등록해 주세요." 입력·사진 상태 유지(같은 ID로 재제출 가능).
  - 401 → 3단계 정책(입력 유지, 로그인 안내). 사진 상태도 유지하되, 재로그인 후 다른 회원이면 422가 나므로 그때 다시 올리게 됨.
  - 그 밖은 3단계와 같음.
- 성공 시 미리보기 object URL을 모두 해제하고 3단계처럼 상세로 이동.
- 티켓 발급 중 401이면 폼 전체 만료 안내(3단계 문구)와 함께 해당 항목 `failed`.

### 6.5 표시

- `RequestVisual`: `request.imageUrl`이 있으면 `next/image`에 **`unoptimized`**를 지정한다(원격 도메인 `remotePatterns` 불필요, Vercel Image Optimization 사용량 없음, Supabase CDN에서 직접 로드). `loading="lazy"`(카드), `alt={request.title}`. `onError` 시 카테고리 아이콘으로 대체(상태 보관). `next.config.ts`는 변경하지 않는다.
- 상세 `RequestDetailView`: 사진이 2장 이상이면 `RequestPhotoGallery`(신규) — 큰 사진 1장 + 섬네일 버튼 목록(`aria-pressed`, `aria-label="사진 n/총"`), 큰 사진 `alt="{제목} 사진 n/총"`. 1장이면 `RequestVisual`과 같은 표시, 0장이면 기존 아이콘.
- 카드·상세 이미지 영역 크기는 CSS `aspect-ratio` 고정 + `object-fit: cover`(레이아웃 이동 방지). 기존 `.request-visual img` 규칙 재사용, 갤러리 스타일만 `globals.css`에 추가.

## 7. 설정·배포·DB 적용

### 7.1 개발 환경

1. DB: 3단계와 같은 Docker Postgres. `docker compose ps`로 healthy 확인(볼륨 삭제 금지).
2. **공유 DB 주의**: 이 DB는 4단계 워크트리와 함께 쓴다. `uv run alembic current`를 먼저 확인한다.
   - `20261214_0002`면 `uv run alembic upgrade head` → `20261216_s5_request_photos (head)`.
   - 이 브랜치가 모르는 revision(예: 4단계 `20261216_s4_applications`)이 이미 적용돼 있으면 **`stamp`·`downgrade`로 되돌리지 않는다.** 4단계 병합 후 develop을 받아 merge 마이그레이션(10.2절)과 함께 적용하거나, 사람에게 순서를 확인한다. (`pytest`는 고유 스키마를 쓰므로 이 상황에서도 실행 가능.)
   - **개발 DB와 서버 포트(3000/8000)는 워크트리 간 공유**되므로 4·5단계 브라우저 검증은 **순차로** 진행한다(코디네이터 합의). 5단계 검증 차례에는 4단계 서버를 내리고 이 워크트리의 서버만 띄운다. 4단계가 먼저 검증·적용한 경우 위 규칙대로 develop 통합 후 검증한다.
3. Storage: 9절 결정 D5에 따른다. 기본안은 **같은 Supabase 프로젝트의 개발 전용 버킷 `request-photos-dev`**. 사람이 `backend/.env`(gitignore 대상)에 다음을 넣는다.
   ```
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_SECRET_KEY=<secret 또는 service_role 키 — 커밋·로그 금지>
   PHOTO_BUCKET=request-photos-dev
   ```
   값이 없으면 사진 기능만 503으로 비활성이고 나머지는 동작한다. `backend/.env.example`에는 키 이름과 빈 값만 추가한다.
4. 프론트 환경변수 추가 없음(업로드 URL·이미지 URL 모두 API가 절대 URL로 준다). Supabase 키를 `NEXT_PUBLIC_*`로 만들지 않는다.

### 7.2 Supabase 버킷 생성 — **사람 수행**

| 항목 | 값 |
| --- | --- |
| 버킷 ID | `request-photos`(운영), `request-photos-dev`(개발) |
| Public | **true** (읽기 공개. 구매요청 자체가 공개 정보) |
| File size limit | 5 MB |
| Allowed MIME types | `image/jpeg`, `image/png`, `image/webp` |
| `storage.objects` RLS 정책 | **anon/authenticated용 INSERT·UPDATE·DELETE 정책을 만들지 않는다.** 쓰기는 서명 URL과 서버 secret key로만 |

대시보드 또는 Storage REST(`POST /storage/v1/bucket`)로 만든다. 버킷 생성은 코드·마이그레이션에 넣지 않는다(외부 자원, 사람 승인).

### 7.3 Vercel

- 백엔드 런타임 환경변수 추가: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`(**Sensitive**), `PHOTO_BUCKET=request-photos`. 대상은 **Production**. Preview는 02 문서대로 DB 변수도 없으므로 등록하지 않으며, 그 경우 사진 기능은 503으로 비활성이다(D6).
- 한 프로젝트의 Services가 환경변수를 공유하더라도 `NEXT_PUBLIC_` 접두사가 없으므로 브라우저 번들에 들어가지 않는다. 프론트 코드에서 이 변수를 읽지 않는다(정적 검사 8.2).
- 한도 점검:
  | Vercel 제약 | 이 설계에서 |
  | --- | --- |
  | 함수 요청·응답 본문 4.5 MB | 사진 바이트가 함수를 지나지 않음. API 본문은 기존 8 KiB 제한 |
  | 함수 실행시간(기본 300초) | 등록 시 Storage 확인 최대 5장 × (HEAD + Range GET), 호출당 5초 타임아웃 → 최악 50초 미만. 병렬 확인(최대 5 동시)으로 일반적으로 1초 이내 |
  | Image Optimization 사용량 | `unoptimized`로 사용 안 함 |
  | 대역폭 | 이미지는 Supabase CDN에서 직접 서빙 |
- `vercel.json`, `next.config.ts`, CORS 설정은 변경하지 않는다. 향후 CSP를 도입하면 `img-src`·`connect-src`에 Supabase 도메인이 필요하다(현재 CSP 없음).
- 리전: Vercel 함수 `icn1`. Supabase 프로젝트 리전이 멀면 등록 시 확인 지연이 늘 수 있다(측정만, 변경 없음).

### 7.4 운영 적용 순서 — **사람 승인 필요**

1. 버킷 `request-photos` 생성(7.2).
2. 운영 DB에 마이그레이션 적용(직접 연결 또는 세션 풀러 5432, 일회성 환경변수). 추가(additive) 변경이므로 배포 전 적용해도 기존 코드에 영향 없음. 적용 후 `alembic_version`이 이 단계의 head(4단계와 통합된 경우 merge revision)인지 확인.
3. Vercel Production 환경변수 등록(7.3).
4. 배포.
5. 운영 확인: 사진 없이 등록(회귀), 사진 1장 등록 → 카드·상세 표시, Storage 대시보드에서 객체 확인.
- 롤백: 코드만 이전 배포로 되돌린다. 3단계 코드는 `request_photos`를 읽지 않으므로 사진만 안 보인다. 운영 downgrade 금지(데이터 삭제).

### 7.5 고아 사진 정리

- 명령: `uv run python -m app.cli.cleanup_request_photos [--dry-run] [--limit 500]` (신규 `app/cli/` 패키지).
- 대상: `status='PENDING' AND expires_at < now() - interval '1 hour'`.
- 순서: 대상 조회 → Storage 일괄 삭제(`DELETE /storage/v1/object/{bucket}` `{"prefixes":[...]}`, 없는 객체는 성공으로 간주) → 성공한 경로의 행만 DB 삭제. Storage 실패 시 행을 남겨 다음 실행에서 재시도. 출력은 건수만.
- 실행 주기: 수동(사람). 자동 스케줄은 D7.

## 8. 테스트 기준 (RED 목록)

구현 전에 아래 테스트를 먼저 작성해 **실패(RED)를 확인**한 뒤 구현한다. 실제 Supabase는 자동 테스트에서 호출하지 않는다.

### 8.1 백엔드

**가짜 Storage**: `tests/test_request_photos_api.py` 안의 fixture가 `app.dependency_overrides[get_storage]`로 `FakeStorage`를 주입한다(메모리 dict: 경로 → `(bytes, content_type)`, 장애 주입 플래그, 호출 기록). conftest는 수정하지 않는다.

`backend/tests/test_request_photos_api.py` (실제 PostgreSQL):

| # | 검증 | 합격 기준 |
| --- | --- | --- |
| B1 | 마이그레이션 | 빈 스키마 `upgrade head` 후 `request_photos` 존재, `downgrade 20261214_0002` 후 없음·`purchase_requests` 유지, 재 `upgrade` 성공 |
| B2 | 단일 head | `ScriptDirectory.get_heads()` 길이 1 (4단계와 통합 후 merge 누락을 잡는 안전망) |
| B3 | 티켓 발급 성공 | 201, `photo.id` UUID v4, `uploadUrl`이 설정된 Supabase URL로 시작, `uploadHeaders`, DB 행 PENDING·`uploader_id`=세션 회원·`storage_path` = `requests/{id}.webp`, 경로에 회원 ID 없음 |
| B4 | 티켓 인증·Origin | 쿠키 없음/만료 → 401 + 쿠키 만료 헤더, Origin 불일치 → 403, 모두 DB 행 0·Storage 호출 0 |
| B5 | 티켓 검증 경계 | `size` 0/1/5242880/5242881, 실수·문자열·불리언, `contentType` gif/svg/heic/대문자/누락, 추가 필드, `null` → 422 해당 `fields`, 행 0 |
| B6 | 티켓 입력 형식 | 깨진 JSON 400, 비 JSON 415, 8 KiB 초과 413 |
| B7 | 발급 한도 | 24시간 내 30개 후 31번째 429 `RATE_LIMITED` + `Retry-After` 정수 헤더, 다른 회원은 영향 없음, 24시간 지난 행은 계산 제외 |
| B8 | Storage 미설정 | 설정 없음 → 티켓 503 `STORAGE_UNAVAILABLE`, 행 0. **사진 없는 등록은 201** |
| B9 | 서명 실패 | 서명 단계 장애 주입 → 503, 행 0(보상 삭제), 응답·로그에 토큰·키 없음 |
| B10 | 등록 + 사진 성공 | 사진 2장 업로드(가짜 Storage에 유효 바이트) 후 `photoIds` 등록 → 201, `imageUrl == photos[0].url`, `photos` 순서 = `photoIds` 순서, DB ATTACHED·position 0/1·`attached_at` 설정, 상세·목록 응답 동일 |
| B11 | 사진 없는 응답 호환 | `photoIds` 생략/`[]` → 응답 키 집합이 3단계와 정확히 같음(`imageUrl`·`photos` 키 없음), Storage 호출 0 |
| B12 | `photoIds` 형식 | 6개, 중복, UUID 아님, 문자열 아님, `null` → 422 `fields.photoIds`, 요청 행 0 |
| B13 | 사진 소유·상태 | 다른 회원 사진, 없는 ID, 만료 사진 → 422 `photoIds.i`(같은 메시지), 이미 ATTACHED → 422 `photoIds.i`, 요청 행 0, 사진 상태 불변 |
| B14 | Storage 확인 실패 | 객체 없음, 크기 초과, content-type 불일치, 매직 바이트 불일치(PNG 선언·JPEG 바이트, 텍스트 파일) → 422 해당 인덱스만, 요청 행 0, 사진 PENDING 유지 |
| B15 | Storage 장애 | 확인 단계 장애·타임아웃 주입 → 503 `STORAGE_UNAVAILABLE`, 요청 행 0, 사진 PENDING, **같은 `photoIds` 재시도 → 201** |
| B16 | DB 실패와 재시도 | 커밋 단계 `SQLAlchemyError` 주입 → 503 `SERVICE_UNAVAILABLE`, 요청 행 0, 사진 PENDING, 재시도 201 |
| B17 | 이중 제출 | 같은 `photoIds`로 두 번째 등록 → 422 `photoIds.0`, 요청 1건만 존재 |
| B18 | 목록 N+1 없음 | 사진 있는 요청 20건 목록 조회 시 SQL 실행 수가 사진 수와 무관(이벤트 리스너로 카운트, 사진 조회 1회) |
| B19 | Storage 미설정 시 조회 | 사진이 첨부된 요청을 Storage 설정 없이 조회 → 200, 사진 없는 형태 |
| B20 | 본문 크기 | 3단계 최대 길이 입력 + `photoIds` 5개 → 413이 아님(201) |
| B21 | 정리 명령 | 만료 PENDING만 삭제(ATTACHED·미만료 유지), Storage 삭제 실패 시 행 유지, `--dry-run`은 변경 0 |
| B22 | 회귀 | 기존 `test_auth_integration.py`, `test_origin_policy.py`, `test_purchase_requests_api.py` 전부 통과 (`test_migration_round_trip`의 head 하드코딩만 B2와 같은 계산 방식으로 수정) |

`backend/tests/test_supabase_storage.py` (`httpx.MockTransport`, 네트워크 없음):

| # | 검증 |
| --- | --- |
| S1 | 서명 요청 URL·메서드·`Authorization`/`apikey`/`x-upsert: false` 헤더, 상대 URL → 절대 `uploadUrl` 변환 |
| S2 | stat: 존재 → `(size, content_type)`, 404 → `None`, 5xx·타임아웃 → `StorageUnavailable` |
| S3 | Range GET 앞 16바이트 요청 헤더 |
| S4 | 일괄 삭제 본문 `{"prefixes":[...]}` |
| S5 | 공개 URL 조합(`/storage/v1/object/public/{bucket}/{path}`, 끝 슬래시 정규화) |
| S6 | 예외 메시지·`repr`에 비밀 키·토큰이 포함되지 않음 |

### 8.2 프론트 (Vitest)

| # | 대상 | 검증 |
| --- | --- | --- |
| F1 | `lib/api/photos.ts` | 티켓 요청 본문·`credentials: "include"`, 응답 검증(형식 불일치 → `NETWORK_ERROR`, `javascript:` URL 거부), 업로드 PUT은 `credentials: "omit"`·`uploadHeaders` 사용·API base URL 미사용, 4xx/5xx/네트워크 → `PhotoUploadError`, abort 전파 |
| F2 | `lib/api/requests.ts` 파서 | `imageUrl`·`photos` 없음 → 정상, `imageUrl: null` → 정상(없음 처리), `photos` 2개 → 순서 유지, 잘못된 `photos` 항목 → `NETWORK_ERROR` |
| F3 | `createRequest` | 사진 없으면 본문 정확히 7개 키(3단계 테스트 유지), 있으면 `photoIds` 포함 8개 키 |
| F4 | `preparePhoto` | gif/heic/svg 거부, 20 MB 초과 원본 거부(디코딩 호출 0), 긴 변 > 1600 축소 비율, WebP 미지원 시 JPEG 폴백, 결과 5 MiB 초과 거부, 디코딩 실패 메시지 |
| F5 | `usePhotoUploads` | 상태 전이 preparing→uploading→uploaded, 티켓 503/429/401·PUT 실패 → failed + 문구, "다시 시도"가 새 티켓 발급, 삭제 시 abort·`revokeObjectURL`, 동시 업로드 최대 2 |
| F6 | `PhotoPicker` | "사진 추가 (n/5)", 5장이면 비활성, 6장 선택 시 5장만 추가 + 안내, 대표 배지, 삭제·재시도 버튼 접근성 이름, 키보드 조작 |
| F7 | `RequestForm` | 업로드 중 제출 비활성, failed 존재 시 제출 차단(POST 0건)·사진 영역 포커스, 성공 시 `photoIds` 순서 전송·상세 이동·object URL 해제, 422 `photoIds.1` → 2번째 사진 failed, 503 `STORAGE_UNAVAILABLE` → 폼 오류·사진 유지 후 재제출 시 같은 ID 전송, 사진 없이 등록 회귀, 비활성 placeholder 문구 없음 |
| F8 | `RequestVisual` | `imageUrl` 있으면 `img`(unoptimized, alt=제목), 없으면 아이콘, `error` 이벤트 시 아이콘 대체 |
| F9 | `RequestDetailView`·갤러리 | 사진 0/1/3장 분기, 섬네일 클릭·키보드로 큰 사진 전환, `aria-pressed`, alt 형식 |
| F10 | 정적 검사 | `src/` 아래 `SUPABASE_SECRET`·`service_role` 문자열 0건, `NEXT_PUBLIC_SUPABASE` 사용 0건 |
| F11 | 회귀 | 기존 테스트 전부(`RequestCard`, `RequestList`, `RequestForm`, `requests-api`, auth) 통과, `npm run lint`, `npm run build` |

### 8.3 통합·브라우저 (UI 테스터, orca 브라우저, 로컬)

전제: 개발 버킷과 키가 설정됨(D5). 미설정이면 2·9번만 수행하고 나머지는 "미검증"으로 보고. 비밀 값·서명 URL 토큰은 기록하지 않는다.

1. 로그인 → `/requests/new` → 사진 영역 "사진 추가 (0/5)"
2. 사진 없이 등록 → 201, 상세에 아이콘 표시(3단계 회귀)
3. JPG 1장(휴대폰 원본, GPS EXIF 포함) 선택 → 올리는 중 → 완료 → 등록 → 카드·상세에 사진 표시. Storage 객체를 내려받아 **EXIF 없음**, 긴 변 ≤ 1600px 확인
4. PNG·WEBP 섞어 5장 → 6번째 추가 불가, 순서·대표 배지 확인, 등록 후 상세 갤러리 순서 일치
5. GIF/HEIC 선택 → 즉시 거부 문구, 업로드 요청 0
6. 업로드 중 네트워크 차단(DevTools offline) → 해당 사진 failed → 복구 후 "다시 시도" → 완료
7. 사진 하나 삭제 후 등록 → 삭제한 사진 미포함
8. 등록 직전 백엔드의 Storage 키를 잘못된 값으로 바꿔 재시작 → 503 폼 오류, 입력·사진 유지 → 키 복구 후 재제출 성공
9. 홈 목록 21건 이상(사진 혼합) → 카드 대표 사진 lazy 로드, 레이아웃 이동 없음
10. 이미지 URL을 깨뜨린 데이터(Storage에서 객체 직접 삭제) → 카드·상세 아이콘 대체
11. 360/768/1280px, 키보드만으로 사진 추가·삭제·등록
12. `uv run python -m app.cli.cleanup_request_photos --dry-run` → 7번에서 삭제한 사진은 만료 후 대상에 잡힘(만료 시각을 기다리지 않으려면 결과 건수만 확인)

### 8.4 완료 조건

- [ ] 8.1·8.2 RED 확인 후 GREEN, `uv run pytest`, `npm run lint`, `npm test`, `npm run build` 통과
- [ ] 사진 없는 요청의 API 응답이 3단계와 동일(키 집합)
- [ ] Storage 미설정 환경에서 사진 외 기능 정상
- [ ] 8.3 시나리오 통과(또는 D5 미설정으로 미검증 항목 명시)
- [ ] 5.3 스파이크 결과를 11절에 기록
- [ ] 운영 버킷·마이그레이션·환경변수·배포는 사람 승인 후 별도 진행(미승인 시 "미적용"으로 보고)

## 9. 사람 검토가 필요한 설계 결정

| # | 결정 | 제안 기본값 | 대안·검토 이유 |
| --- | --- | --- | --- |
| D1 | 업로드 방식 | 서명 URL 직접 업로드(3절 C) | FastAPI 경유는 Vercel 4.5 MB 한도·비용. anon+RLS는 Supabase Auth 미사용 원칙과 충돌 |
| D2 | 사진 수·크기 | 요청당 0~5장, 장당 5 MiB, JPG/PNG/WEBP | 1장만 허용하면 `imageUrl` 하나로 끝나 더 단순(갤러리·순서 불필요) |
| D3 | 버킷 공개 여부 | Public 버킷 + 추측 불가 UUID 경로 | Private + 서명 읽기 URL은 만료·캐시·목록 성능 문제. 요청 자체가 공개 정보 |
| D4 | EXIF 제거 | 클라이언트 재인코딩(WebP, 1600px)으로 제거 | 서버 처리는 바이트가 서버를 지나야 해 D1과 충돌. 악의적 클라이언트는 우회 가능(한계 명시) |
| D5 | 개발 Storage | 같은 Supabase 프로젝트의 `request-photos-dev` 버킷(사람이 키 제공) | Supabase CLI 로컬 스택(Docker 추가, 무거움) / 개발 전용 가짜 Storage 엔드포인트(실제 연동 미검증) |
| D6 | Preview 환경 | 사진 비활성(503) | Preview에도 개발 버킷 연결 — 02 문서상 Preview는 DB 변수도 없어 우선순위 낮음 |
| D7 | 고아 정리 | 수동 CLI | Vercel Schedules로 매일 실행(새 스케줄·엔드포인트 보호 설계 필요) |
| D8 | 요청 삭제 시 객체 | 고려 안 함(삭제 기능 없음) | 삭제 기능 도입 단계에서 함께 설계 |
| D9 | 사진 없을 때 응답 | `imageUrl`·`photos` 키 생략 | 항상 `photos: []` 포함이 더 명시적이지만 3단계 번들·3/4단계 dict 비교 테스트를 깨뜨림 |
| D10 | 업로드 시작 시점 | 선택 즉시 | 제출 시 일괄 업로드는 고아가 줄지만 제출 대기 시간이 길고 실패 처리가 복잡 |
| D11 | 발급 한도 | 회원당 24시간 30개 | 한도 없음(학습 범위) — 버킷 용량 남용 위험 |

## 10. 4단계(판매자 지원)와의 독립 병합

5단계는 4단계 없이 master(3단계) 위에서 단독으로 병합·배포할 수 있어야 하고, 4단계가 먼저 병합돼도 충돌 해결만으로 통합되어야 한다.

### 10.1 독립성 원칙

- 새 기능은 **새 파일**에 둔다: `api/request_photos.py`, `schemas/request_photos.py`, `services/request_photos.py`, `repositories/request_photos.py`, `core/storage.py`, `cli/cleanup_request_photos.py`, 새 테스트 파일, 프론트 `lib/api/photos.ts`, `features/requests/photos/*`, `RequestPhotoGallery.tsx`.
- 공유 파일 수정은 최소 hook으로 제한: `models.py`(클래스 추가만, 파일 끝), `main.py`(`include_router` 1줄), `config.py`(필드 3개), `schemas/requests.py`(`photo_ids`, `image_url`, `photos` 필드), `services/purchase_requests.py`(`_out`에 `photos` 인자, `create`에서 사진 서비스 호출, `list_page`·`get`에서 사진 일괄 조회), `api/requests.py`(`_body_fields` 허용 키), `client.ts` `KNOWN_CODES` 1줄, `types/*`, `requests.ts` 파서, `RequestForm.tsx`, `RequestVisual.tsx`, `RequestDetailView.tsx`, `globals.css`(추가만).
- `purchase_requests` 테이블과 `applicationCount` 계산은 건드리지 않는다(4단계 영역).
- 공용 conftest·`compose.yaml`·`vercel.json`·`next.config.ts`는 수정하지 않는다.

### 10.2 마이그레이션 그래프

```
20261213_0001 ── 20261214_0002 ──┬── 20261216_s4_applications   (4단계)
                                 └── 20261216_s5_request_photos  (5단계) ──┐
                                      (4단계) ─────────────────────────────┴── <통합일>_merge_s4_s5
                                      merge: down_revision = ("20261216_s4_applications", "20261216_s5_request_photos")
```

- 두 브랜치 모두 `down_revision = "20261214_0002"`이므로 **둘 다 병합되면 head가 2개**가 되어 `alembic upgrade head`가 "Multiple head revisions" 오류로 실패한다.
- **두 번째로 병합되는 PR**이 merge 마이그레이션을 추가한다: `uv run alembic merge -m "merge seller applications and request photos" 20261216_s4_applications 20261216_s5_request_photos --rev-id <통합일>_merge_s4_s5`. 내용은 비어 있다(`upgrade/downgrade: pass`).
- **re-parent(`down_revision`을 다른 단계로 바꾸기)는 하지 않는다.** 공유 개발 DB에 이미 `20261216_s5_request_photos`가 적용됐을 수 있고, 부모를 바꾸면 Alembic이 4단계 테이블이 이미 있다고 오판한다. merge 방식은 어느 쪽이 먼저 적용된 DB에서도 안전하다.
- **develop 통합 절차 (단일 head 확보)**
  1. 먼저 병합되는 PR은 단독으로 head 1개다(B2 통과). 그대로 병합한다.
  2. 두 번째 PR은 병합 전에 develop을 자기 브랜치로 merge한다. 이 시점에 `uv run alembic heads`가 2개인 것을 확인한다(B2가 RED가 됨 — 의도된 안전망).
  3. `uv run alembic merge -m "merge seller applications and request photos" 20261216_s4_applications 20261216_s5_request_photos --rev-id <통합일>_merge_s4_s5`로 merge 파일을 만들고, 파일명·`revision`·`down_revision` 튜플을 확인한다.
  4. `test_migration_round_trip`의 head 기대값이 하드코딩이면 단일 head 계산으로 정리한다(10.3절).
  5. `uv run pytest` 전체(B2·10.4절 포함) 통과 후 PR을 갱신하고 `pr-merge` 스킬 검토를 받는다.
  6. 공유 개발 DB에는 통합 브랜치로 `uv run alembic upgrade head`를 한 번 적용한다(어느 단계가 먼저 적용돼 있어도 나머지와 merge만 적용됨).
- 4단계 revision이 `20261216_s4_applications`에서 바뀌면 이 문서의 그래프·명령만 고친다(5단계 ID는 유지).

### 10.3 통합 시 예상 충돌과 해결 기준

| 파일 | 예상 충돌 | 해결 기준 |
| --- | --- | --- |
| `backend/tests/test_purchase_requests_api.py` `test_migration_round_trip` | 두 단계 모두 head 하드코딩 줄 수정 | 하드코딩 대신 `ScriptDirectory`의 단일 head와 비교 |
| `backend/app/db/models.py` | 파일 끝 클래스 추가 위치 | 두 클래스 모두 유지 |
| `backend/app/main.py` | `include_router` 인접 줄 | 둘 다 유지 |
| `backend/app/services/purchase_requests.py` `_out`·`list_page` | 4단계 `application_count` 집계 + 5단계 사진 일괄 조회 | 둘 다 적용. 목록은 "지원 수 집계 1회 + 사진 조회 1회"로 유지(B18 재확인) |
| `backend/app/schemas/requests.py` `PurchaseRequestOut` | 필드 추가 위치 | 둘 다 유지, 사진 필드 생략 규칙(D9) 유지 |
| `frontend/src/lib/api/client.ts` `KNOWN_CODES`, `types/auth.ts` | 코드 추가 줄 | 합집합 |
| `frontend/src/types/index.ts` | 타입 추가 | 합집합 |
| `frontend/src/features/requests/RequestDetailView.tsx` | 4단계 지원 목록·지원 버튼 + 5단계 갤러리 | 둘 다 유지 |
| `frontend/tests/request-fixtures.ts` | fixture 필드 | `photos`는 선택 필드라 4단계 fixture 수정 불필요 |

### 10.4 통합 후 검증 (두 번째 병합 PR의 완료 조건)

- [ ] `uv run alembic heads` 결과 1개(merge revision), `alembic history`에 두 갈래와 merge 표시
- [ ] 빈 스키마 `upgrade head` 성공(pytest 전체)
- [ ] `20261214_0002`만 적용된 DB, `20261216_s4_applications`만 적용된 DB, `20261216_s5_request_photos`만 적용된 DB 각각에서 `upgrade head` 성공(테스트로 고유 스키마에서 재현)
- [ ] `downgrade 20261214_0002` 후 두 단계 테이블 모두 없음, 재 `upgrade head` 성공
- [ ] B18 목록 쿼리 수(지원 수 + 사진)와 4단계 동시성 테스트 모두 통과
- [ ] 공유 개발 DB: `alembic current`가 merge revision. 데이터 보존(downgrade·stamp 금지)
- [ ] 운영 적용은 merge revision까지 한 번에(7.4절), 사람 승인 후

## 11. 구현 메모 (구현 단계에서 채움)

- 5.3 스파이크 결과: _미기록_
- 4단계 revision ID: `20261216_s4_applications` (4단계 초안 기준, 코디네이터 통보 2026-12-16). 확정 시 재확인

## 12. 병렬 구현을 위한 파일 소유권

| 담당 | 파일 | 책임 |
| --- | --- | --- |
| 백엔드 | `backend/app/core/config.py`, `core/storage.py`(신규), `db/models.py`, `migrations/versions/20261216_s5_request_photos.py`(신규), `api/request_photos.py`(신규), `api/requests.py`, `schemas/request_photos.py`(신규), `schemas/requests.py`, `services/request_photos.py`(신규), `services/purchase_requests.py`, `repositories/request_photos.py`(신규), `cli/__init__.py`·`cli/cleanup_request_photos.py`(신규), `main.py`, `pyproject.toml`·`uv.lock`(httpx 이동), `.env.example`, `README.md`, `tests/test_request_photos_api.py`·`tests/test_supabase_storage.py`(신규), `tests/test_purchase_requests_api.py`(head 계산 1곳) | 4·5·7절, 8.1절 |
| 프론트 | `src/lib/api/photos.ts`(신규), `lib/api/requests.ts`, `lib/api/client.ts`, `types/index.ts`, `types/auth.ts`, `features/requests/photos/*`(신규), `features/requests/RequestForm.tsx`, `RequestVisual.tsx`, `RequestDetailView.tsx`, `RequestPhotoGallery.tsx`(신규), `app/globals.css`, `frontend/tests/*`(사진 관련 신규 + 기존 수정) | 6절, 8.2절 |
| UI 테스터 | 실행 기록만 | 8.3절 |
| 사람 | Supabase 버킷, 키 발급·`.env`/Vercel 등록, 운영 마이그레이션·배포 | 7.2~7.4절 |

프론트는 5절 JSON·상태 코드로 fetch stub을 만들어 백엔드 완료 전에 구현한다. 계약 변경이 필요하면 이 문서를 먼저 고치고 양쪽에 동시에 알린다.
