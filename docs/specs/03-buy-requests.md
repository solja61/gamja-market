# 03. 구매요청 등록 및 탐색 — 목업 제거와 PostgreSQL 연동

> 커리큘럼 3단계 스펙 문서
> 상태: 구현 및 로컬 브라우저 검증 완료 · 운영 DB 미적용 · 작성일: 2026-12-14

## 1. 목표와 범위

구매자가 원하는 물건과 희망 가격대를 **실제 PostgreSQL에 등록**하고, 누구나 **실제 데이터로 목록·상세를 탐색**할 수 있게 한다. 1단계에서 만든 화면과 도메인 타입은 유지하되, 앱 코드의 목업 데이터(`frontend/src/lib/mock/`)를 모두 제거하고 FastAPI 구매요청 API로 교체한다. 등록은 2단계에서 구현한 세션 쿠키 인증을 그대로 사용한다.

### 1.1 포함

- `purchase_requests` 테이블과 Alembic 마이그레이션(`20261214_0002`)
- FastAPI 구매요청 API 3종: 목록(검색·필터·정렬·페이지), 상세, 등록(로그인 필요)
- 프론트 `src/lib/data.ts` 내부를 API 호출로 교체, 목업 파일 삭제
- 홈 목록의 서버 측 검색·필터·정렬, "더 보기" 페이지 로딩
- 상세 화면의 실제 데이터 표시와 없는 요청 처리
- 등록 화면의 로그인 확인, 실제 저장, 서버 오류 표시, 성공 후 상세 이동
- 로딩·오류·빈 상태 화면
- 개발·운영 DB 적용 절차, 백엔드(실제 PostgreSQL)·프론트·브라우저 테스트 기준

### 1.2 제외 (이후 단계)

| 항목 | 단계 |
| --- | --- |
| 판매자 지원 API·테이블, 지원 목록 실제 데이터, 채팅방 생성 | 4 |
| 사진 첨부(Supabase Storage), `imageUrl` 저장 | 5 |
| 채팅 | 6 |
| 상태 변경(`MATCHED`/`CLOSED` 전환), 매칭 확정 | 7 |
| 거래완료·후기 | 8 |
| 구매요청 수정·삭제, "내 구매요청" 화면, 닉네임/프로필 | 커리큘럼 범위 밖(이번 단계 제외) |
| 검색 전문 인덱스(pg_trgm 등), 남용 제한 | 운영 확장 항목 |

## 2. 저장소 현황 조사 결과

| 위치 | 현재 상태 | 3단계 대응 |
| --- | --- | --- |
| `frontend/src/lib/data.ts` | `getRequests`, `getRequestById`, `getApplicationsByRequestId`가 `lib/mock`을 반환 | API 호출로 교체. `getApplicationsByRequestId` 삭제 |
| `frontend/src/lib/mock/requests.ts`, `applications.ts` | 요청 12건+·지원 목업, `mockNow`/`mockHoursAgo` | **두 파일 삭제**. 앱 코드에서 `lib/mock` import 0건 |
| `frontend/src/app/page.tsx` | 서버 컴포넌트가 `getRequests()` 전체를 받아 `RequestList`에 전달, `connection()`으로 `now` 계산 | 히어로만 서버에 두고 목록은 클라이언트가 API로 조회 |
| `frontend/src/features/requests/useRequestFilters.ts` | URL 쿼리 동기화 + `filterRequests`로 클라이언트 필터·정렬 | URL 동기화(`readFilters`, `update`, `reset`)는 유지, 필터·정렬은 서버로 이동하고 `filterRequests` 삭제 |
| `frontend/src/app/requests/[id]/page.tsx` | 서버 컴포넌트가 목업 조회, 없으면 `notFound()`, 지원 목록 목업 표시 | 클라이언트 조회 컴포넌트로 전환, 지원 목록은 빈 배열(4단계까지) |
| `frontend/src/features/requests/RequestForm.tsx` | 클라이언트 검증 후 "등록 기능은 준비 중입니다" 미리보기, 저장 없음 | 실제 등록 API 호출, 미리보기 제거 |
| `frontend/src/lib/api/auth.ts` | `ApiError`, 오류 정규화, `credentials: "include"` fetch, 401 리스너(`onUnauthenticated`), `getApiBaseUrl()` | 공통 부분을 `lib/api/client.ts`로 분리해 구매요청 API가 재사용 |
| `frontend/src/features/auth/AuthProvider.tsx` | `useAuth()`의 `status`/`user`, `showNotice` | 등록 화면 로그인 확인·성공 안내에 재사용 |
| `backend/app/services/auth.py` `authenticated_user` | 세션 쿠키 해시로 회원 조회, 만료 검사, 401/503 | 등록 API의 인증에 그대로 사용 |
| `backend/app/api/dependencies.py` `require_allowed_origin` | 허용 목록 또는 동일 출처만 허용 | 등록 POST에 동일 적용 |
| `backend/app/main.py` | `AuthError` 핸들러, 422 변환, 8 KiB 본문 제한, `Cache-Control: no-store`, CORS GET/POST/OPTIONS | 오류 클래스 일반화 후 핸들러 재사용, CORS 변경 불필요 |
| `backend/tests/conftest.py` | 테스트마다 고유 스키마 생성 + `alembic upgrade head` | 새 마이그레이션이 자동 포함됨. 그대로 사용 |
| `vercel.json` | `/api/(.*)` → backend 서비스, 나머지 → frontend (same-origin) | `/api/requests`도 추가 설정 없이 라우팅됨 |
| 프론트 테스트 | `data.test.ts`, `RequestCard.test.tsx`, `useRequestFilters.test.ts`가 목업 데이터에 의존 | 테스트 안의 fixture와 fetch stub으로 교체 |

### 2.1 데이터 조회 위치 결정: 클라이언트 조회

운영에서 `getApiBaseUrl()`은 `""`(same-origin 상대 경로)이다. Next.js **서버 컴포넌트**는 상대 URL로 fetch할 수 없고, 배포 도메인 절대 URL을 쓰면 Vercel 배포 보호(SSO 302)와 preview 환경 문제(02 문서 참고)에 걸린다. 따라서 **목록·상세·등록 모두 브라우저에서 API를 호출**한다. 2단계 인증 호출과 같은 경로·쿠키 정책을 쓰며 서버 간 호출 설정이 따로 필요 없다. 이로 인해 상세의 없는 요청은 HTTP 404 페이지가 아니라 화면 안의 "없는 요청" 상태로 표시한다(9절 검토 항목).

## 3. 데이터 모델

### 3.1 `purchase_requests` 테이블

| 컬럼 | 타입·제약 | 설명 |
| --- | --- | --- |
| `id` | UUID PK, 서버 생성(uuid4) | 요청 ID. URL `/requests/{id}`에 사용 |
| `buyer_id` | UUID NOT NULL, FK → `users.id` ON DELETE CASCADE, 인덱스 `ix_purchase_requests_buyer_id` | 등록한 회원. 세션에서만 결정 |
| `title` | varchar(50) NOT NULL | 앞뒤 공백 제거 후 2~50자 |
| `category` | varchar(20) NOT NULL, CHECK `ck_purchase_requests_category` (`DIGITAL`,`APPLIANCE`,`FURNITURE`,`FASHION`,`BOOK`,`SPORTS`,`ETC`) | |
| `description` | text NOT NULL DEFAULT `''`, CHECK `char_length(description) <= 1000` | 선택 입력. 없으면 빈 문자열 |
| `specs` | `text[]` NOT NULL DEFAULT `'{}'`, CHECK `cardinality(specs) <= 10` | 원하는 스펙 목록, 입력 순서 보존 |
| `price_min` | bigint NOT NULL, CHECK `price_min >= 0` | 원 단위 정수 |
| `price_max` | bigint NOT NULL, CHECK `price_max <= 1000000000 AND price_max >= price_min` (`ck_purchase_requests_price_range`) | 상한 10억 원 |
| `location` | varchar(50) NOT NULL | 1~50자 |
| `status` | varchar(10) NOT NULL DEFAULT `'OPEN'`, CHECK `ck_purchase_requests_status` (`OPEN`,`MATCHED`,`CLOSED`) | 3단계 등록은 항상 `OPEN` |
| `created_at` | timestamptz NOT NULL DEFAULT `CURRENT_TIMESTAMP` | 서버 시각 |

인덱스(최소): `ix_purchase_requests_created_at` (`created_at DESC, id DESC`), `ix_purchase_requests_status_created_at` (`status, created_at DESC`). 키워드 검색은 `ILIKE`로 충분한 규모로 보고 전문 인덱스는 두지 않는다.

- CHECK 제약은 서버 검증과 같은 규칙의 **최후 방어선**이다. 정상 API 흐름에서는 422가 먼저 나가야 하며 CHECK 위반이 500으로 새어 나가면 안 된다.
- 회원이 삭제되면 요청도 삭제된다(CASCADE). 회원 탈퇴 기능은 없으므로 실제로는 테스트에서만 발생한다.
- `updated_at`, 상태 전이 이력은 7단계에서 추가한다.

### 3.2 SQLAlchemy 모델·마이그레이션

- `backend/app/db/models.py`에 `PurchaseRequest` 모델 추가. `specs`는 `sqlalchemy.dialects.postgresql.ARRAY(Text)`.
- 마이그레이션 파일 `backend/migrations/versions/20261214_0002_purchase_requests.py`
  - `revision = "20261214_0002"`, `down_revision = "20261213_0001"`
  - `upgrade()`: 테이블·CHECK·FK·인덱스 생성. `downgrade()`: 인덱스·테이블 삭제.
- 앱 부팅 시 `create_all`을 쓰지 않는다(2단계 원칙 유지).

### 3.3 지원 수와 구매자 표시

- `applicationCount`: 지원 테이블이 4단계에 생기므로 3단계 응답은 **항상 `0`**이다. 필드는 유지해 4단계에서 집계로 바꾼다.
- `buyerNickname`: 회원에 닉네임이 없고 이메일은 공개하지 않는다. 서버가 `"감자-" + buyer_id 16진수 앞 6자 대문자`로 만든다(예: `감자-3F9A1C`). DB에 저장하지 않는 파생값이다(9절 검토 항목).
- 응답에 `buyer_id`, 이메일, 세션 정보는 포함하지 않는다.

## 4. API 계약

공통 경로 `/api/requests`. 개발은 `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`, 운영은 same-origin이다. JSON 필드는 **camelCase**로, 1단계 `src/types/index.ts`의 `PurchaseRequest` 필드명을 기준으로 삼는다(01 문서 11절). Pydantic 스키마는 alias로 camelCase를 입출력한다. 시각은 UTC RFC3339(`...Z`) 문자열이다.

### 4.1 응답 객체 `PurchaseRequest`

```json
{
  "id": "6f1c2e7a-8d43-4b8f-9a51-2c0e5d7b1a90",
  "title": "아이폰 15 프로 256GB 구해요",
  "category": "DIGITAL",
  "description": "사진 촬영용으로 쓸 아이폰을 구합니다.",
  "specs": ["256GB", "배터리 성능 85% 이상"],
  "priceMin": 500000,
  "priceMax": 600000,
  "location": "서울 마포구",
  "status": "OPEN",
  "buyerNickname": "감자-6F1C2E",
  "applicationCount": 0,
  "createdAt": "2026-12-14T03:00:00Z"
}
```

`imageUrl`은 3단계 응답에 포함하지 않는다(타입에서는 optional 유지, 5단계에서 추가).

### 4.2 엔드포인트

| 메서드·경로 | 인증 | 요청 | 성공 응답 |
| --- | --- | --- | --- |
| GET `/api/requests` | 불필요 | 쿼리 `q`, `category`, `status`, `sort`, `limit`, `offset` | 200 `{"items":[PurchaseRequest...],"total":37,"limit":20,"offset":0}` |
| GET `/api/requests/{id}` | 불필요 | 경로 `id` | 200 `{"request":PurchaseRequest}` |
| POST `/api/requests` | **세션 쿠키 필수** | JSON 본문(4.4) | 201 `{"request":PurchaseRequest}`, `Location: /api/requests/{id}` |

모든 응답은 기존 미들웨어에 따라 `Cache-Control: no-store`이다. 브라우저 호출은 2단계와 같이 `credentials: "include"`를 사용한다(공개 GET에도 무해하며 클라이언트를 하나로 유지).

### 4.3 목록 쿼리

| 파라미터 | 규칙 | 기본값 |
| --- | --- | --- |
| `q` | 앞뒤 공백 제거 후 0~50자. 빈 값이면 미적용. `title` 또는 `description`에 대소문자 무시 부분 일치(`ILIKE`). `%`, `_`, `\`는 이스케이프해 문자 그대로 검색 | 없음 |
| `category` | 7개 카테고리 중 하나 | 전체 |
| `status` | `OPEN`·`MATCHED`·`CLOSED` 중 하나 | 전체 |
| `sort` | `latest`, `price-desc`, `price-asc`, `applications` | `latest` |
| `limit` | 정수 1~50 | 20 |
| `offset` | 정수 0~10000 | 0 |

정렬 규칙(모두 동률 시 `created_at DESC, id DESC`로 결정적 순서 보장):

| sort | 기준 |
| --- | --- |
| `latest` | `created_at DESC` |
| `price-desc` | `price_max DESC` |
| `price-asc` | `price_max ASC` |
| `applications` | 지원 수 DESC. 3단계는 모두 0이므로 결과가 `latest`와 같다 |

`total`은 같은 필터 조건의 전체 건수다. 허용하지 않은 값(알 수 없는 카테고리·정렬, 범위 밖 limit/offset, 51자 이상 q)은 422 `VALIDATION_ERROR`이다. 프론트는 `readFilters`로 URL 값을 먼저 정제하므로 정상 화면에서는 422가 나지 않는다.

### 4.4 등록 요청 본문

```json
{
  "title": "아이폰 15 프로 256GB 구해요",
  "category": "DIGITAL",
  "specs": ["256GB", "배터리 성능 85% 이상"],
  "priceMin": 500000,
  "priceMax": 600000,
  "location": "서울 마포구",
  "description": "사진 촬영용으로 쓸 아이폰을 구합니다."
}
```

| 필드 | 필수 | 서버 규칙 (서버가 최종 판정) |
| --- | --- | --- |
| `title` | 예 | 문자열. 앞뒤 공백 제거 후 코드 포인트 2~50자. 제어문자 금지 |
| `category` | 예 | 7개 값 중 하나 |
| `specs` | 아니오(기본 `[]`) | 문자열 배열 0~10개. 각 항목 앞뒤 공백 제거 후 1~50자, 제어문자 금지, 정확히 같은 항목 중복 금지 |
| `priceMin` | 예 | JSON 정수(실수·문자열·불리언 거부). 0 이상 |
| `priceMax` | 예 | JSON 정수. 1,000,000,000 이하, `priceMin` 이상 |
| `location` | 예 | 앞뒤 공백 제거 후 1~50자, 제어문자 금지 |
| `description` | 아니오(기본 `""`) | 앞뒤 공백 제거 후 0~1000자. 줄바꿈·탭 허용, 그 밖의 제어문자 금지 |

- 객체 JSON만 허용. 위 필드 외 추가 필드(`status`, `buyerId`, `applicationCount`, `imageUrl` 등 포함)와 `null`은 422.
- `status`는 서버가 `OPEN`으로, `buyer_id`는 세션 회원으로 설정한다. 클라이언트 값으로 정하지 않는다.
- 본문 한도는 기존 8 KiB 그대로다(한글 최대 입력도 이 안에 들어감). 초과 시 413.
- 저장은 단일 트랜잭션이며 커밋 성공 후에만 201을 반환한다.

**POST 처리 순서**: Origin 검사(403) → 세션 인증(401) → Content-Type(415) → 본문 크기(413) → JSON 파싱(400) → 검증(422) → 저장(201). 비로그인 요청은 본문과 무관하게 401이고 DB에 행이 생기지 않는다.

### 4.5 오류

2단계의 오류 형식 `{"error":{"code","message","fields"}}`을 그대로 쓴다. `fields` 키는 요청 필드명(camelCase)이고, 특정 필드에 속하지 않는 오류는 `_form`이다.

| HTTP | code | 상황 | 프론트 처리 |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | 깨진 JSON | 폼 전체 오류 |
| 401 | `UNAUTHENTICATED` | 쿠키 없음·만료·삭제된 세션 (오래된 쿠키 만료 처리 포함) | 입력 유지, 로그인 필요 안내 + 로그인 링크 |
| 403 | `ORIGIN_NOT_ALLOWED` | POST의 Origin 누락·불일치 | 폼 전체 오류 |
| 404 | `REQUEST_NOT_FOUND` **(신규)** | 없는 ID, **UUID 형식이 아닌 ID 포함** | 상세의 "없는 요청" 상태 |
| 413 | `REQUEST_TOO_LARGE` | 본문 8 KiB 초과 | 폼 전체 오류 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON 이외 | 폼 전체 오류 |
| 422 | `VALIDATION_ERROR` | 필드·쿼리 검증 실패 | 필드별 오류 표시, 첫 오류 포커스 |
| 503 | `SERVICE_UNAVAILABLE` | DB 연결 실패 등 | 재시도 가능한 오류 상태 |
| 500 | `INTERNAL_ERROR` | 예상 밖 오류 | 재시도 가능한 오류 상태 |

메시지 예: 제목 "제목은 2~50자로 입력해 주세요.", 가격 "0원 이상 10억 원 이하의 정수로 입력해 주세요.", 상한 "상한은 하한 이상이어야 합니다.", 스펙 "스펙은 최대 10개, 각 50자 이하로 입력해 주세요.", 지역 "거래 희망 지역을 입력해 주세요.", 설명 "설명은 1000자 이하로 입력해 주세요.", 404 "찾으시는 구매요청이 없어요.". 응답·로그에 입력 원문, SQL, 스택을 넣지 않는다.

## 5. 백엔드 설계

| 파일 | 내용 |
| --- | --- |
| `app/core/errors.py` (신규) | 공통 `AppError(status_code, code, message, fields, clear_session_cookie)`. `services/auth.py`의 `AuthError`는 `AppError`를 상속하거나 별칭으로 유지해 기존 import·테스트를 깨지 않음 |
| `app/main.py` | 예외 핸들러를 `AppError` 기준으로 등록, `requests` 라우터 포함 |
| `app/api/json_body.py` (신규) 또는 기존 함수 일반화 | `parse_json_credentials`의 415/413/400/422 처리를 스키마 독립 함수 `parse_json_body(request, schema, field_names)`로 분리. 인증 라우터도 이를 사용하되 응답은 그대로 |
| `app/api/requests.py` (신규) | 라우터 `/api/requests`: 목록·상세·등록. 등록은 `require_allowed_origin` → `authenticated_user`(401 시 쿠키 만료) 순서 |
| `app/schemas/requests.py` (신규) | `PurchaseRequestCreate`(strict, extra forbid, camelCase alias), `PurchaseRequestOut`, `PurchaseRequestEnvelope`, `PurchaseRequestPage`, 목록 쿼리 모델 |
| `app/services/purchase_requests.py` (신규) | 생성 트랜잭션, 목록·상세 조회, `buyerNickname`·`applicationCount` 파생, `SQLAlchemyError` → 503 |
| `app/repositories/purchase_requests.py` (신규) | insert, get_by_id, list(필터·정렬·limit/offset), count |
| `app/db/models.py` | `PurchaseRequest` 모델 |
| `migrations/versions/20261214_0002_purchase_requests.py` (신규) | 3.2절 |
| `tests/test_purchase_requests_api.py` (신규) | 8.1절 |

- 상세 경로의 `id`는 문자열로 받아 UUID 파싱 실패 시 404로 처리한다(FastAPI 기본 422 아님).
- `ILIKE` 패턴은 바인드 파라미터로 전달하고 `ESCAPE '\'`를 지정한다. 문자열 결합 SQL 금지.
- 시각은 UTC로 변환해 직렬화한다.
- 기존 인증 엔드포인트의 상태 코드·메시지·쿠키 동작은 바꾸지 않는다(회귀 테스트 통과 필수).

## 6. 프론트엔드 설계

### 6.1 API 계층

| 파일 | 내용 |
| --- | --- |
| `src/lib/api/client.ts` (신규) | `getApiBaseUrl`, `ApiError`, 오류 정규화, `onUnauthenticated`, `credentials: "include"` + `cache: "no-store"` fetch를 `auth.ts`에서 이동. `KNOWN_CODES`에 `REQUEST_NOT_FOUND` 추가 |
| `src/lib/api/auth.ts` | `client.ts`를 사용하도록 정리. 기존 export(`ApiError`, `getApiBaseUrl`, `onUnauthenticated`, `NETWORK_ERROR_MESSAGE` 등)는 재export로 유지해 기존 테스트·import 호환 |
| `src/lib/api/requests.ts` (신규) | `listRequests(query, signal)`, `fetchRequest(id, signal)`, `createRequest(input)`. 응답 런타임 검증(형식이 다르면 `NETWORK_ERROR`). `createRequest`는 폼 상태를 직렬화하지 않고 4.4의 7개 필드만 명시적으로 구성 |
| `src/lib/data.ts` | 화면이 쓰는 단일 진입점 유지: `getRequests(filters, page)` → `{ items, total }`, `getRequestById(id)` → `PurchaseRequest \| null`(404만 null, 그 외 오류는 throw), `createRequest(input)`. `getApplicationsByRequestId`와 `lib/mock` import 삭제 |
| `src/types/index.ts` | `PurchaseRequest` 유지. `RequestListResponse`, `CreatePurchaseRequestInput` 추가. `SellerApplication`은 4단계를 위해 유지 |
| `src/lib/mock/` | **디렉토리 삭제** |

### 6.2 홈 `/` — 목록 탐색

- `app/page.tsx`: 히어로는 서버 컴포넌트로 유지, 목록은 `Suspense` 안의 클라이언트 `RequestList`. `getRequests()` 서버 호출과 `connection()`/`now` 전달을 제거한다.
- `RequestList`: `useRequestFilters()`가 URL에서 읽은 필터로 `getRequests`를 호출한다. 필터가 바뀌면 이전 요청을 `AbortController`로 취소하고 offset 0부터 다시 조회한다. 검색어 입력은 URL에 즉시 반영하되 API 호출은 300ms 디바운스한다. 상대 시간 기준 `now`는 응답을 받은 시점의 `Date.now()`로 한다.
- `useRequestFilters`: `readFilters`, `update`, `reset`, `sortLabels`, `defaultFilters`는 유지하고 `filterRequests`와 `results`를 제거한다. 필터 UI(`RequestFilters`)는 변경 없음.
- "더 보기": `items.length < total`이면 목록 아래 "더 보기" 버튼. 다음 `offset`으로 이어 붙이고 `id` 중복은 제거한다.
- 개수 표시 `총 {total}건`(`aria-live="polite"`).

| 상태 | 표시 |
| --- | --- |
| 최초 로딩 | `role="status"` "구매요청을 불러오는 중이에요." (필터 바는 표시) |
| 필터 변경 재조회 | 기존 카드 유지 + 목록 영역 `aria-busy="true"` |
| 조회 실패 | `role="alert"` "구매요청을 불러오지 못했어요." + "다시 시도" 버튼. 필터 유지, 자동 재시도 없음 |
| 데이터 0건 + 기본 필터 | "아직 등록된 구매요청이 없어요" + "첫 구매요청 등록하기"(`/requests/new`) 링크 |
| 데이터 0건 + 필터 적용 | 기존 "조건에 맞는 구매요청이 없어요" + "필터 초기화" |
| 더 보기 로딩/실패 | 버튼 "불러오는 중…" 비활성 / 버튼 아래 "더 불러오지 못했어요" + 다시 시도, 기존 카드 유지 |

`RequestCard` 표시 항목·링크(`/requests/{id}`)는 그대로이며 "지원 0명"이 표시된다.

### 6.3 상세 `/requests/[id]`

- 페이지는 `params`에서 `id`만 읽고 클라이언트 컴포넌트 `RequestDetailView`(신규, `features/requests/`)에 전달한다.
- 표시 내용은 1단계와 동일(이미지 영역은 카테고리 아이콘, 제목, 상태, 카테고리, 가격대, 지역, `buyerNickname`, 등록 시각, 설명, 스펙 체크리스트). 설명이 빈 문자열이면 "설명이 없어요."를 muted로 표시.
- 지원한 판매자: 실제 지원 기능 전이므로 `ApplicationList`에 빈 배열을 전달해 "아직 지원한 판매자가 없어요"를 보여 주고 제목 옆 개수는 `applicationCount`(0명).
- "판매자로 지원하기"는 비활성 + "지원 기능 준비 중" 유지.

| 상태 | 표시 |
| --- | --- |
| 로딩 | `role="status"` "구매요청을 불러오는 중이에요." |
| 404 (없는 ID, UUID 아님) | "찾으시는 구매요청이 없어요" + "구매요청 목록" 링크(`/`) |
| 그 밖의 실패 | `role="alert"` "구매요청을 불러오지 못했어요." + "다시 시도" |

### 6.4 등록 `/requests/new`

페이지(서버, `metadata` 유지)가 클라이언트 게이트 컴포넌트를 렌더링하고, 게이트가 `useAuth()` 상태로 분기한다.

| 인증 상태 | 표시 |
| --- | --- |
| `loading` | `role="status"` "로그인 상태를 확인하는 중이에요." |
| `anonymous` | "구매요청을 등록하려면 로그인이 필요해요." + 로그인(`/login`)·회원가입(`/signup`) 링크. 폼 미표시 |
| `error` | "로그인 상태를 확인하지 못했어요." + "다시 확인"(`retry`) |
| `authenticated` | `RequestForm` |

`RequestForm` 변경:

- 클라이언트 검증은 4.4 서버 규칙과 맞춘다: 제목·스펙·지역·설명 길이는 코드 포인트(`Array.from(value).length`)로 센다. 가격 입력은 `step="1"`, `inputMode="numeric"`, 정수만 허용, 상한 10억. 지역 `maxLength=50`, 스펙 입력 `maxLength=50`(기존 Enter 추가·IME 조합 처리·중복 무시·최대 10개 유지).
- 미리보기("등록 기능은 준비 중입니다") 블록을 제거한다.
- 제출 중 버튼 "등록 중…" 비활성, 중복 제출 방지. 입력값을 콘솔에 기록하지 않는다.
- 성공(201): `showNotice("구매요청을 등록했어요.")` 후 `router.push("/requests/" + id)`.
- 422: `fields`를 해당 필드 오류로 표시(`specs`는 스펙 입력 아래, `_form`과 알 수 없는 키는 폼 전체 오류), 첫 오류 필드 포커스.
- 401: 입력을 **유지**하고 폼 전체 `role="alert"` "로그인이 만료됐어요. 다시 로그인한 뒤 등록해 주세요." + 로그인 링크. (`onUnauthenticated`로 헤더 상태는 비회원으로 바뀌지만, 제출 결과 처리 중에는 게이트가 폼을 언마운트하지 않도록 한다.)
- 400/403/413/415/500/503/네트워크: 폼 전체 오류 "등록하지 못했어요. 잠시 후 다시 시도해 주세요."(네트워크는 기존 `NETWORK_ERROR_MESSAGE`). 자동 재전송 없음, 입력 유지.
- 사진 영역은 "사진 · 5단계에서 지원 예정" 비활성 유지.

헤더의 "구매요청 등록" 버튼과 히어로 버튼은 로그인 여부와 무관하게 `/requests/new`로 이동한다(게이트가 안내). 로그인 후 원래 페이지 복귀(`next`)는 2단계 정책대로 지원하지 않는다.

## 7. DB 적용 방법

### 7.1 개발 (Docker PostgreSQL)

1. 저장소 루트: `docker compose up -d postgres` → `docker compose ps`로 healthy 확인. 볼륨 삭제 금지.
2. `backend/.env`는 2단계 그대로(`DATABASE_URL=postgresql+psycopg://...@127.0.0.1:5432/gamja_market`).
3. `cd backend` → `uv sync` → `uv run alembic upgrade head`.
4. 확인: `uv run alembic current`가 `20261214_0002 (head)`, `docker compose exec postgres psql -U gamja -d gamja_market -c "\d purchase_requests"`로 컬럼·CHECK·인덱스 확인.
5. 되돌리기(개발 전용, 데이터 삭제됨): `uv run alembic downgrade 20261213_0001`.
6. 초기 데이터 시드는 두지 않는다. 빈 DB에서 "아직 등록된 구매요청이 없어요" 상태가 정상이며, 화면이나 API로 직접 등록해 확인한다.

### 7.2 테스트 DB

`uv run pytest`는 테스트마다 고유 스키마를 만들고 `alembic upgrade head`를 적용하므로 새 마이그레이션이 자동 적용된다. 별도 작업 없음(스키마 생성 권한 필요).

### 7.3 운영 (Supabase PostgreSQL) — **사람 승인 필요**

- 마이그레이션은 추가(additive)만 하므로 **백엔드 배포 전에** 적용해도 기존 기능에 영향이 없다. 순서: 마이그레이션 적용 → 배포.
- 적용 방법: 운영 DB 연결 문자열을 로컬 일회성 환경변수로만 지정하고 `uv run alembic upgrade head`. DDL은 트랜잭션 풀러(6543)가 아닌 **직접 연결 또는 세션 풀러(5432)** 주소로 실행한다. 비밀 값은 파일·커밋·로그에 남기지 않는다.
- 적용 후 `alembic_version`이 `20261214_0002`이고 `purchase_requests`가 존재하는지 확인한다.
- 운영 downgrade는 데이터 삭제이므로 금지. 문제 시 새 마이그레이션으로 전진 수정한다.
- 운영 적용·배포는 외부 영향 작업이므로 구현 워커가 임의로 수행하지 않고 사람 승인 후 진행한다.

## 8. 테스트 기준

목업 제거 후에도 테스트용 fixture(테스트 파일 안의 객체, fetch stub)는 허용한다. 앱 코드(`src/`)에는 목업 데이터가 남지 않아야 한다.

### 8.1 백엔드 (`backend/tests/test_purchase_requests_api.py`, 실제 PostgreSQL)

| 검증 | 합격 기준 |
| --- | --- |
| 마이그레이션 | 빈 스키마에 `upgrade head` 성공, `downgrade 20261213_0001` 후 테이블 없음, 재 `upgrade` 성공 |
| 등록 성공 | 로그인 쿠키 + 허용 Origin으로 201, `Location` 헤더, 응답 필드가 4.1과 일치(`status=OPEN`, `applicationCount=0`, `buyerNickname` 형식), DB 1행·`buyer_id`=세션 회원 |
| 정규화 | 제목·지역·스펙·설명 앞뒤 공백 제거, 스펙 순서 보존, 설명·스펙 생략 시 `""`·`[]` |
| 인증 | 쿠키 없음·변조·만료·로그아웃 후 토큰 → 401 `UNAUTHENTICATED`, 쿠키 만료 헤더, DB 행 0 |
| Origin | 누락·불일치 Origin → 403, DB 행 0 (인증보다 먼저 검사) |
| 입력 형식 | 깨진 JSON 400, 비 JSON 415, 8 KiB 초과 413, 배열/문자열 본문 422 |
| 검증 경계 | 제목 1/2/50/51자(코드 포인트), 가격 -1/0/10억/10억+1, 하한>상한, 실수·문자열·불리언 가격, 스펙 10/11개·51자·빈 문자열·중복, 지역 공백만, 설명 1000/1001자, 제어문자, 알 수 없는 카테고리, 추가 필드(`status` 등), `null` → 모두 422와 해당 `fields` 키, DB 행 0 |
| 클라이언트 값 무시 | 본문으로 `status`/`buyerId`를 보낼 수 없음(422) |
| 상세 | 존재 200, 없는 UUID 404 `REQUEST_NOT_FOUND`, UUID 아닌 문자열 404 |
| 목록 기본 | 빈 DB `{"items":[],"total":0,"limit":20,"offset":0}`, 최신순 |
| 필터 | `q` 제목·설명 부분 일치, 대소문자 무시, `%`·`_` 문자 그대로 검색, 카테고리·상태·조합, `total`이 필터 기준 |
| 정렬 | `price-desc`/`price-asc`는 `priceMax` 기준, 동률은 최신순, `applications`는 최신순과 동일 |
| 페이지 | limit/offset 경계(1, 50, 51→422, offset 음수→422), 페이지 간 중복·누락 없음 |
| 쿼리 검증 | 알 수 없는 category/status/sort, 51자 q → 422 |
| 장애 | DB 오류 주입 시 503, 응답에 SQL·스택 없음 |
| 공개 범위 | 응답에 이메일·`buyer_id`·세션 정보 없음, GET은 비로그인 200 |
| 회귀 | 기존 `test_auth_integration.py`, `test_origin_policy.py` 전부 통과 |

### 8.2 프론트 (Vitest, fetch stub)

| 대상 | 검증 |
| --- | --- |
| `lib/api/requests.ts` | 쿼리 문자열 구성(기본값 생략), `credentials: "include"`, 등록 본문이 정확히 7개 키, 401/404/422/네트워크 오류 정규화, 형식이 다른 응답은 `NETWORK_ERROR` |
| `lib/data.ts` | `getRequestById` 404 → `null`, 그 외 실패 throw, mock import 없음 |
| `RequestList` | 로딩 → 카드 렌더링, 총 건수, 필터 변경 시 재조회(이전 요청 취소), 검색 디바운스, 기본 필터 0건 빈 상태 + 등록 링크, 필터 0건 빈 상태 + 초기화, 실패 시 오류·다시 시도, 더 보기 이어 붙이기·중복 제거 |
| `useRequestFilters` | URL 읽기·쓰기·초기화(기존 테스트 중 URL 관련 유지, `filterRequests` 테스트는 서버 테스트로 이관 후 삭제) |
| `RequestCard` | 테스트 내부 fixture로 기존 표시 항목·링크 검증("지원 0명" 포함) |
| `RequestDetailView` | 로딩, 정상 표시(빈 설명 문구, 지원 빈 상태, 비활성 지원 버튼), 404 상태, 오류·다시 시도 |
| 등록 게이트 | loading/anonymous/error/authenticated 분기, 비회원에게 폼 미표시 |
| `RequestForm` | 기존 클라이언트 검증 유지 + 정수·10억·코드 포인트 길이, 검증 실패 시 요청 0건, 성공 시 POST 1건·안내·상세 이동, 422 필드 매핑·포커스, 401 입력 유지·로그인 안내, 503/네트워크 폼 오류, 제출 중 중복 클릭 차단 |
| 정적 검사 | `src/` 아래 `lib/mock` 참조 0건, `src/lib/mock` 디렉토리 없음 |
| 회귀 | 기존 auth 테스트, `format.test.ts`, `ApplicationList.test.tsx` 통과 |

### 8.3 통합·브라우저 (UI 테스터, orca CLI 브라우저)

로컬(프론트 `localhost:3000`, API `localhost:8000`, Docker DB)에서 다음 순서로 확인하고 요청 상태·화면을 기록한다(비밀번호·토큰 원문은 기록하지 않음).

1. 빈 DB에서 홈 → "아직 등록된 구매요청이 없어요" + 등록 링크
2. 비로그인으로 `/requests/new` → 로그인 필요 안내, 폼 없음
3. 가입/로그인 → `/requests/new` → 빈 제출 시 필드 오류, POST 0건
4. 정상 등록 → POST 201 → 상세 이동, 안내 표시, 입력 내용·`감자-XXXXXX`·"지원한 판매자 0명" 확인
5. 홈 새로고침 → 새 요청이 최상단, 총 건수 증가
6. 여러 건 등록 후 키워드·카테고리·상태·정렬 변경 → 결과·URL 쿼리 반영, 새로고침 후 유지, 필터 0건 빈 상태와 초기화
7. 21건 이상에서 "더 보기"
8. `/requests/<임의 UUID>`, `/requests/abc` → "찾으시는 구매요청이 없어요"
9. 다른 탭에서 로그아웃 후 등록 제출 → 401 안내, 입력 유지
10. API 중지 후 홈·상세·등록 → 오류 상태와 다시 시도, 재기동 후 복구
11. 360/768/1280px 폭과 키보드만으로 등록 가능

### 8.4 완료 조건

- [x] `uv run pytest`, `npm run lint`, `npm test`, `npm run build` 모두 통과
- [x] `frontend/src/lib/mock/` 삭제, 앱 코드에 목업 데이터 없음
- [x] 화면의 모든 구매요청이 PostgreSQL에서 온다
- [x] 비로그인 등록 불가(화면·API 모두), 로그인 회원 등록 성공
- [x] 8.3 시나리오 통과
- [ ] 운영 마이그레이션 적용은 사람 승인 후 별도 진행(미승인 시 "미적용"으로 보고)

## 9. 승인된 설계 결정

| 결정 | 제안 기본값 | 대안·검토 이유 |
| --- | --- | --- |
| 데이터 조회 위치 | 브라우저 클라이언트 조회 | 서버 컴포넌트 조회는 SEO·HTTP 404에 유리하지만 운영 same-origin 상대 경로·배포 보호 문제로 별도 내부 URL 설계가 필요 |
| 상세 없는 요청 | 화면 내 "없는 요청" 상태(HTTP 200) | 클라이언트 조회 선택의 결과. 서버 조회를 택하면 `notFound()` 유지 가능 |
| 구매자 표시 | `감자-` + 회원 UUID 앞 6자 | 이메일 일부 마스킹(`use***`)은 이메일 노출 위험. 닉네임 도입은 회원정보 변경이라 범위 밖 |
| JSON 필드 표기 | camelCase(프론트 타입 기준) | 2단계 인증 API는 snake_case(`created_at`). 통일하려면 snake_case + 프론트 변환 계층 |
| 필터·정렬 위치 | 서버(쿼리 파라미터) + limit/offset "더 보기" | 기존처럼 전체 조회 후 클라이언트 필터는 구현이 단순하나 데이터 증가 시 부적합 |
| 페이지 크기 | 기본 20, 최대 50 | |
| 가격 범위 | 0원 ~ 10억 원 정수 | |
| 스펙 항목 길이 | 1~50자, 중복 금지 | 1단계는 항목 길이 제한이 없었음 |
| 지원 수 | 3단계 응답은 항상 0, "지원 많은순"은 최신순과 동일 | 정렬 옵션을 4단계까지 숨기는 대안 |
| 등록 성공 후 이동 | 상세 페이지 + "구매요청을 등록했어요." 안내 | 홈 이동 대안 |
| 운영 마이그레이션 | 구현·검증 후 사람 승인으로 Supabase에 적용, 그 다음 배포 | |

## 10. 병렬 구현을 위한 파일 소유권

| 담당 | 파일 | 책임 |
| --- | --- | --- |
| 백엔드 | `backend/app/core/errors.py`, `app/main.py`, `app/api/json_body.py`(또는 `api/auth.py`의 파서 일반화), `app/api/requests.py`, `app/schemas/requests.py`, `app/services/purchase_requests.py`, `app/repositories/purchase_requests.py`, `app/db/models.py`, `migrations/versions/20261214_0002_purchase_requests.py`, `backend/tests/test_purchase_requests_api.py`, `backend/README.md` | 4·5·7절, 8.1절 |
| 프론트 | `frontend/src/lib/api/client.ts`, `lib/api/auth.ts`, `lib/api/requests.ts`, `lib/data.ts`, `lib/mock/`(삭제), `types/index.ts`, `app/page.tsx`, `app/requests/[id]/page.tsx`, `app/requests/new/page.tsx`, `features/requests/*`, `app/globals.css`, `frontend/tests/*`(요청 관련) | 6절, 8.2절 |
| UI 테스터 | 실행 기록만 | 8.3절 |

프론트는 4절의 JSON·상태 코드로 fetch stub을 만들어 백엔드 완료 전에 구현한다. 계약 변경이 필요하면 이 문서를 먼저 고치고 양쪽에 동시에 알린다. `compose.yaml`, `vercel.json`, 2단계 인증 동작은 변경 범위가 아니다.
