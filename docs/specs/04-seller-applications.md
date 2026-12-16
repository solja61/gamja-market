# 04. 판매자 지원 처리 — 동시 지원과 지원 건별 독립 채팅방 생성

> 커리큘럼 4단계 스펙 문서
> 상태: **초안 · 사람 검토 대기** · 작성일: 2026-12-16
> 브랜치: `feature/seller-applications` (5단계 `feature/request-photos`와 병렬 진행)

## 1. 목표와 범위

로그인한 회원이 남의 `OPEN` 구매요청에 **판매자로 지원**한다. 여러 판매자(N명)가 같은 요청에 동시에 지원해도 서로 기다리지 않고 **병렬로 처리**되며, 지원 1건마다 구매자–판매자 1:1 **독립 채팅방이 같은 트랜잭션에서 원자적으로** 만들어진다. 같은 판매자의 중복 지원(연타, 네트워크 재시도, 다른 탭)은 DB 유일 제약으로 정확히 1건만 남긴다.

### 1.1 포함

- `seller_applications`, `chat_rooms` 테이블과 Alembic 마이그레이션(`20261216_s4_applications`, 9절의 고유 revision ID)
- 지원 API: 지원 등록(로그인 필요), 요청별 지원 목록(보는 사람 역할에 따른 공개 범위)
- 채팅방 단건 조회 API(참여자만) — 방이 실제로 만들어졌고 권한이 지켜지는지 확인하는 최소 기능
- 구매요청 응답의 `applicationCount` 실제 집계, `sort=applications` 실제 정렬
- 상세 화면의 지원 폼·지원 완료·구매자용 지원 목록·로그인 안내 상태
- 채팅방 자리 화면 `/chats/[id]`(참여자·지원 요약만, 메시지 입력 비활성)
- 동시성·원자성·재시도 테스트 기준, 5단계와의 독립 병합·통합 후 마이그레이션 그래프 처리

### 1.2 제외 (이후 단계)

| 항목 | 단계 |
| --- | --- |
| 사진 첨부, `imageUrl` | 5 (병렬 진행, 10절) |
| 채팅 메시지 테이블·전송·폴링, "내 채팅방 목록", 안 읽음 표시 | 6 |
| 지원 상태(`PENDING`/`ACCEPTED`/`REJECTED`), 매칭 확정, 구매요청 `MATCHED`/`CLOSED` 전환, 채팅방 마감 | 7 |
| 거래완료·후기 | 8 |
| 지원 수정·취소(철회), 지원 목록 페이지네이션, 판매자 닉네임/프로필 | 커리큘럼 범위 밖(이번 단계 제외) |
| 지원 남용 제한(rate limit), 알림 | 운영 확장 항목 |

> 4단계는 구매요청 상태를 바꾸지 않는다. 모든 요청은 `OPEN`으로 등록되므로 `REQUEST_NOT_OPEN`(409)은 테스트에서 SQL로 상태를 바꿔 검증하며, 화면 흐름은 7단계에서 실제로 발생한다.

## 2. 저장소 현황 조사 결과

| 위치 | 현재 상태 | 4단계 대응 |
| --- | --- | --- |
| `backend/app/db/models.py` | `User`, `Session`, `PurchaseRequest` | 파일 **끝에** `SellerApplication`, `ChatRoom` 추가(5단계의 `PurchaseRequest` 컬럼 추가와 다른 위치) |
| `backend/migrations/versions/` | `20261213_0001` → `20261214_0002` 선형 | `20261216_s4_applications`(down: `20261214_0002`) 추가. 5단계도 `0002`에서 분기하므로 통합 시 병합 revision 필요(9절) |
| `backend/tests/conftest.py` | 테스트마다 고유 스키마 + `command.upgrade(config, "head")` | 변경 없음. 단, head가 2개면 **모든 테스트가 실패**하므로 통합 후 단일 head가 필수 |
| `backend/tests/test_purchase_requests_api.py::test_migration_round_trip` | `version_num == "20261214_0002"` 하드코딩 | 새 revision 추가 시 실패. 9.4절의 **정해진 문장으로만** 교체(5단계와 같은 줄을 같게 고쳐 병합 충돌 방지) |
| `backend/app/services/purchase_requests.py` `_out` | `application_count=0` 고정 | 집계값을 인자로 받도록 변경 |
| `backend/app/repositories/purchase_requests.py` | `sort=applications`가 최신순과 동일 | 지원 수 서브쿼리로 정렬·집계 |
| `backend/app/services/auth.py` `authenticated_user` | 401/503 | 지원 등록·채팅방 조회에 재사용. 공개 GET용 "선택적 인증" 헬퍼 추가 |
| `backend/app/api/json_body.py` `parse_json_body` | 415/413/400/422 공통 파서 | 지원 본문에 재사용 |
| `backend/app/api/dependencies.py` `require_allowed_origin` | 허용 목록·동일 출처 | 지원 POST에 동일 적용 |
| `backend/app/main.py` | 라우터 2개, `AppError` 핸들러, CORS GET/POST/OPTIONS | 라우터 2개 추가. CORS·미들웨어 변경 없음 |
| `PurchaseRequestOut` | `buyer_id` 미노출(3단계 결정) | 그대로 유지. "내 요청인지"는 지원 목록 응답의 `viewer`로 서버가 알려 줌 |
| `frontend/src/types/index.ts` `SellerApplication` | 1단계 목업 형태(`id, requestId, sellerNickname, offeredPrice, itemCondition, message, createdAt`) | 필드 유지 + `chatRoomId`(nullable) 추가. `ChatRoom`, 목록 응답 타입 추가 |
| `frontend/src/features/requests/ApplicationList.tsx` | 목록·"희망가 이내" 배지·빈 상태 | 유지 + 채팅방 링크, 비공개 안내 문구 |
| `frontend/src/features/requests/RequestDetailView.tsx` | `ApplicationList`에 `[]`, 지원 버튼 비활성 "지원 기능 준비 중" | 지원 목록 조회 + 역할별 액션 패널(`ApplicationPanel`) |
| `frontend/src/lib/api/client.ts` `KNOWN_CODES`, `types/auth.ts` `ApiErrorCode` | 3단계 코드까지 | 4단계 오류 코드 4개 추가(모르는 코드는 `VALIDATION_ERROR`로 뭉개짐) |
| 개발 DB | 모든 워크트리가 `127.0.0.1:5432/gamja_market` 하나를 공유(compose 포트 고정) | 다른 워크트리에서 compose를 새로 띄우지 않는다. 공유 DB 마이그레이션 순서 규칙(9.3절) |

## 3. 도메인 규칙

| 규칙 | 내용 |
| --- | --- |
| 지원 자격 | 로그인 회원이며 요청의 구매자가 아니고, 요청 상태가 `OPEN` |
| 지원 횟수 | 한 판매자는 한 요청에 **최대 1건**. DB `UNIQUE(request_id, seller_id)`가 최종 판정 |
| 동시 지원 | 서로 다른 판매자의 지원은 서로를 기다리지 않는다(요청 행에 공유 잠금만 사용) |
| 채팅방 | 지원 1건 ↔ 채팅방 1개(`UNIQUE(application_id)`). 참여자는 그 요청의 구매자와 그 지원의 판매자 2명뿐. 다른 지원과 공유·재사용하지 않음 |
| 원자성 | 지원 행과 채팅방 행은 같은 트랜잭션에서 생성. 둘 다 있거나 둘 다 없음 |
| 불변 | 지원·채팅방은 생성 후 수정·삭제 API가 없다(4단계) |
| 지원 수 | 요청의 `applicationCount` = 해당 요청의 지원 행 수(조회 시 집계) |

## 4. 데이터 모델

### 4.1 `seller_applications`

| 컬럼 | 타입·제약 | 설명 |
| --- | --- | --- |
| `id` | UUID PK, 서버 생성(uuid4) | |
| `request_id` | UUID NOT NULL, FK → `purchase_requests.id` ON DELETE CASCADE | |
| `seller_id` | UUID NOT NULL, FK → `users.id` ON DELETE CASCADE, 인덱스 `ix_seller_applications_seller_id` | 세션에서만 결정 |
| `offered_price` | bigint NOT NULL, CHECK `ck_seller_applications_offered_price` (`offered_price BETWEEN 0 AND 1000000000`) | 원 단위 정수. 구매자 희망가 범위 밖도 허용(화면에서 "희망가 이내" 배지로 구분) |
| `item_condition` | varchar(100) NOT NULL | 앞뒤 공백 제거 후 1~100자 |
| `message` | text NOT NULL DEFAULT `''`, CHECK `ck_seller_applications_message_length` (`char_length(message) <= 500`) | 선택 입력 |
| `created_at` | timestamptz NOT NULL DEFAULT `CURRENT_TIMESTAMP` | |

- 유일 제약 `uq_seller_applications_request_seller` (`request_id, seller_id`) — 중복 지원 판정의 단일 근거. 이 제약의 인덱스가 `request_id` 선두이므로 요청별 조회·집계에도 쓰인다.
- 인덱스 `ix_seller_applications_request_created` (`request_id, created_at, id`) — 목록 정렬용.
- 구매자 본인 지원 금지는 FK만으로 표현할 수 없으므로 **서비스 계층**에서 판정한다(트리거 미사용).

### 4.2 `chat_rooms`

| 컬럼 | 타입·제약 | 설명 |
| --- | --- | --- |
| `id` | UUID PK, 서버 생성 | URL `/chats/{id}` |
| `application_id` | UUID NOT NULL, FK → `seller_applications.id` ON DELETE CASCADE, **UNIQUE** `uq_chat_rooms_application_id` | 지원 1건당 방 1개 |
| `request_id` | UUID NOT NULL, FK → `purchase_requests.id` ON DELETE CASCADE | 비정규화(6·7단계 조회용) |
| `buyer_id` | UUID NOT NULL, FK → `users.id` ON DELETE CASCADE, 인덱스 `ix_chat_rooms_buyer_id` | 생성 시점 요청의 구매자 |
| `seller_id` | UUID NOT NULL, FK → `users.id` ON DELETE CASCADE, 인덱스 `ix_chat_rooms_seller_id` | 지원의 판매자 |
| `created_at` | timestamptz NOT NULL DEFAULT `CURRENT_TIMESTAMP` | |

- CHECK `ck_chat_rooms_distinct_participants` (`buyer_id <> seller_id`) — 자기 자신과의 방 방지(최후 방어선).
- 메시지 테이블, 방 상태(열림/마감), 마지막 메시지 시각은 6·7단계에서 추가한다.
- 비정규화 컬럼(`request_id`, `buyer_id`, `seller_id`)은 서비스가 같은 트랜잭션에서 지원·요청 행 값으로 채우며 클라이언트 값을 받지 않는다.

### 4.3 SQLAlchemy 모델

`backend/app/db/models.py` **파일 끝에** `SellerApplication`, `ChatRoom` 클래스를 추가한다. 기존 `PurchaseRequest` 클래스 본문은 수정하지 않는다(5단계가 그 안에 컬럼을 추가하므로 충돌 방지). 관계(relationship)는 필요할 때만 `SellerApplication.chat_room`(uselist=False) 정도로 두고 `PurchaseRequest` 쪽 역참조는 추가하지 않는다.

## 5. 동시성·원자성·재시도 설계

### 5.1 지원 등록 트랜잭션 (READ COMMITTED, 기본 격리 수준)

```text
BEGIN
 1. SELECT id, buyer_id, status FROM purchase_requests WHERE id = :rid FOR SHARE
      → 없음: 404 REQUEST_NOT_FOUND
 2. buyer_id = 세션 회원       → 403 CANNOT_APPLY_OWN_REQUEST
 3. status <> 'OPEN'            → 409 REQUEST_NOT_OPEN
 4. INSERT INTO seller_applications (...) VALUES (...)
      ON CONFLICT ON CONSTRAINT uq_seller_applications_request_seller DO NOTHING
      RETURNING id, created_at
      → 반환 행 없음: ROLLBACK, 409 ALREADY_APPLIED
 5. INSERT INTO chat_rooms (id, application_id, request_id, buyer_id, seller_id)
      VALUES (:room_id, :app_id, :rid, :buyer_id, :seller_id) RETURNING created_at
COMMIT → 201
```

- **병렬성**: 1의 `FOR SHARE`는 서로 호환되므로 N명의 지원이 동시에 같은 요청 행을 잠가도 대기하지 않는다. 지원 수를 요청 행의 카운터 컬럼으로 두면 매 지원이 같은 행을 `UPDATE`해 전부 직렬화되므로 **카운터 컬럼을 두지 않고 조회 시 집계**한다.
- **7단계 대비**: `FOR SHARE`는 동시 `UPDATE purchase_requests SET status=...`(매칭 확정)를 지원 커밋까지 기다리게 한다. 따라서 "상태 확인 후 마감됐는데 지원이 들어가는" 경쟁이 생기지 않는다. (`FOR KEY SHARE`나 FK의 암묵 잠금은 비키 컬럼 갱신을 막지 못하므로 쓰지 않는다.)
- **중복 지원 경쟁**: 같은 판매자의 두 트랜잭션이 4에 동시에 도달하면 뒤 트랜잭션은 유일 인덱스에서 앞 트랜잭션의 커밋을 기다린 뒤 `DO NOTHING`으로 0행을 받는다 → 409. 앞 트랜잭션이 롤백되면 뒤 트랜잭션이 정상 삽입된다. 어느 경우든 지원 1건·방 1개.
- **원자성**: 5가 실패하면(제약 위반·연결 끊김 등) 전체 롤백되어 지원 행도 남지 않는다. 커밋 성공 후에만 201을 반환한다.
- `IntegrityError` 대비: `ON CONFLICT`를 쓰더라도 제약 이름이 `uq_seller_applications_request_seller`인 `IntegrityError`는 409 `ALREADY_APPLIED`로, 그 밖의 `IntegrityError`·`SQLAlchemyError`는 503으로 변환한다(2단계 `_is_email_unique_violation` 패턴).

### 5.2 서버 재시도

| 상황 | 처리 |
| --- | --- |
| SQLSTATE `40P01`(deadlock), `40001`(serialization failure) | 롤백 후 **전체 트랜잭션을 처음부터** 최대 2회 재시도(총 3회), 시도 간 10~50ms 무작위 대기. 모두 실패하면 503 |
| 그 밖의 DB 오류 | 재시도 없이 롤백 후 503 `SERVICE_UNAVAILABLE` |
| 409·403·404 같은 업무 오류 | 재시도 없음 |

트랜잭션이 원자적이고 유일 제약이 중복을 막으므로 재시도는 안전하다(재시도가 중복 지원·고아 채팅방을 만들 수 없다). 재시도 횟수·대기는 상수로 두어 테스트에서 주입 가능하게 한다.

### 5.3 클라이언트 재시도 의미

- 프론트는 **자동 재전송하지 않는다**. 제출 중 버튼 비활성으로 연타를 막는다.
- 응답 유실(커밋은 됐지만 네트워크 오류) 후 사용자가 다시 제출하면 409 `ALREADY_APPLIED`가 오고, 프론트는 지원 목록을 다시 조회해 "지원 완료" 상태와 채팅방 링크를 보여 준다. 즉 **재제출은 결과적으로 멱등**하다(별도 Idempotency-Key 헤더는 두지 않음, 11절 검토 항목).
- 409로 돌아온 경우 서버는 기존 지원 내용을 덮어쓰지 않는다(첫 지원 내용 유지).

### 5.4 채팅방 독립성 보장 근거

| 위험 | 방지 |
| --- | --- |
| 두 지원이 한 방을 공유 | 방 생성은 지원 등록 트랜잭션 안에서만 일어나며 `application_id` UNIQUE |
| 지원은 있는데 방이 없음 | 같은 트랜잭션, 원자성 테스트(8.1) |
| 방은 있는데 지원이 없음 | FK + CASCADE, 방 단독 생성 API 없음 |
| 참여자 오염 | `buyer_id`/`seller_id`는 서버가 잠근 요청 행과 세션에서 채움, 클라이언트 입력 없음 |

## 6. API 계약

JSON 필드는 3단계와 같이 **camelCase**, 시각은 UTC RFC3339(`...Z`), 오류 형식은 `{"error":{"code","message","fields"}}`, 모든 응답 `Cache-Control: no-store`. 브라우저 호출은 `credentials: "include"`.

### 6.1 응답 객체

`SellerApplication`

```json
{
  "id": "0b8e6a52-3c1d-4f7a-9e2b-5d4c3b2a1908",
  "requestId": "6f1c2e7a-8d43-4b8f-9a51-2c0e5d7b1a90",
  "sellerNickname": "감자-0B8E6A",
  "offeredPrice": 570000,
  "itemCondition": "배터리 성능 89%, 박스 포함",
  "message": "내부 기능 모두 정상이에요.",
  "chatRoomId": "c1a4d7e0-2b5f-4c8a-8d3e-1f0a9b7c6d54",
  "createdAt": "2026-12-16T04:00:00Z"
}
```

- `sellerNickname`: 3단계 `buyerNickname`과 같은 규칙 — `"감자-" + seller_id 16진수 앞 6자 대문자`. `seller_id`, 이메일은 응답에 없다.
- `chatRoomId`: 보는 사람이 그 방의 참여자(구매자 또는 그 지원의 판매자)일 때만 값, 아니면 `null`. (6.4절 공개 범위상 참여자가 아닌 사람에게는 항목 자체가 내려가지 않지만, 필드는 항상 존재하도록 고정한다.)

`ChatRoom`

```json
{
  "id": "c1a4d7e0-2b5f-4c8a-8d3e-1f0a9b7c6d54",
  "applicationId": "0b8e6a52-3c1d-4f7a-9e2b-5d4c3b2a1908",
  "request": { "id": "6f1c2e7a-...", "title": "아이폰 15 프로 256GB 구해요", "status": "OPEN" },
  "buyerNickname": "감자-6F1C2E",
  "sellerNickname": "감자-0B8E6A",
  "myRole": "BUYER",
  "application": { "offeredPrice": 570000, "itemCondition": "배터리 성능 89%, 박스 포함", "message": "내부 기능 모두 정상이에요." },
  "createdAt": "2026-12-16T04:00:00Z"
}
```

`myRole`: `BUYER` | `SELLER` — 조회한 참여자의 역할.

### 6.2 엔드포인트

| 메서드·경로 | 인증 | 요청 | 성공 응답 |
| --- | --- | --- | --- |
| POST `/api/requests/{requestId}/applications` | **세션 필수** + Origin | JSON 본문(6.3) | 201 `{"application":SellerApplication,"chatRoom":{"id":"..."}}` |
| GET `/api/requests/{requestId}/applications` | 선택(쿠키 있으면 사용) | — | 200 `{"viewer":Viewer,"total":3,"items":[SellerApplication...]}` |
| GET `/api/chat-rooms/{chatRoomId}` | **세션 필수** | — | 200 `{"chatRoom":ChatRoom}` |

- 201 응답의 `application.chatRoomId`는 생성된 방 ID와 같다. `Location` 헤더는 두지 않는다(단건 지원 조회 API가 없음).
- 기존 GET `/api/requests`, GET `/api/requests/{id}`의 `applicationCount`가 실제 지원 수가 된다. `sort=applications`는 `지원 수 DESC, created_at DESC, id DESC`. 응답 형식은 변경 없음.

### 6.3 지원 등록 본문

```json
{ "offeredPrice": 570000, "itemCondition": "배터리 성능 89%, 박스 포함", "message": "내부 기능 모두 정상이에요." }
```

| 필드 | 필수 | 서버 규칙 |
| --- | --- | --- |
| `offeredPrice` | 예 | JSON 정수(실수·문자열·불리언 거부), 0 이상 1,000,000,000 이하 |
| `itemCondition` | 예 | 문자열. 앞뒤 공백 제거 후 코드 포인트 1~100자, 제어문자 금지 |
| `message` | 아니오(기본 `""`) | 앞뒤 공백 제거 후 0~500자. 줄바꿈·탭 허용, 그 밖의 제어문자 금지 |

- 객체 JSON만, 추가 필드(`requestId`, `sellerId`, `chatRoomId`, `status` 등)와 `null`은 422. 본문 한도 8 KiB(기존).
- 메시지: 가격 "0원 이상 10억 원 이하의 정수로 입력해 주세요.", 상태 "물건 상태를 100자 이하로 입력해 주세요.", 메시지 "메시지는 500자 이하로 입력해 주세요."

**POST 처리 순서**: Origin(403) → 세션 인증(401, 쿠키 만료 헤더) → 경로 `requestId` UUID 파싱(아니면 404) → Content-Type(415) → 크기(413) → JSON(400) → 검증(422) → 트랜잭션(5.1: 404 → 403 → 409 → 409) → 201. 401·403·422 등 트랜잭션 전 오류는 DB에 행을 만들지 않는다.

### 6.4 지원 목록과 공개 범위

`Viewer`

```json
{ "role": "BUYER", "canApply": false, "myApplicationId": null }
```

| `viewer.role` | 판정 | `items` | `canApply` |
| --- | --- | --- | --- |
| `ANONYMOUS` | 쿠키 없음·무효·만료 | `[]` | `false` |
| `BUYER` | 세션 회원 = 요청 구매자 | 전체 지원(모든 `chatRoomId` 포함) | `false` |
| `APPLICANT` | 이 요청에 지원한 회원 | 본인 지원 1건만(`chatRoomId` 포함) | `false` |
| `MEMBER` | 그 밖의 로그인 회원 | `[]` | `status == "OPEN"` |

- `total`은 역할과 무관하게 **전체 지원 수**(= `applicationCount`). `myApplicationId`는 `APPLICANT`일 때만 값.
- 정렬: `created_at ASC, id ASC`(지원 순서). 페이지네이션 없음(학습 범위, 11절).
- 무효·만료 쿠키로 공개 GET을 호출해도 401이 아니라 `ANONYMOUS`로 응답한다. 이때 쿠키 삭제 헤더도 보내지 않는다(헤더의 로그인 상태는 `/api/auth/me`가 관리).
- 없는 요청·UUID 아닌 ID는 404 `REQUEST_NOT_FOUND`.
- 공개 범위 근거: 메시지에 연락처 등이 들어갈 수 있고 제안 가격은 판매자 간 경쟁 정보이므로 구매자와 본인 외에는 개수만 공개한다(11절 검토 항목 — 1단계 목업은 모두에게 공개).

### 6.5 채팅방 조회

- 인증 필수. 쿠키 없음·만료 → 401 `UNAUTHENTICATED`(쿠키 만료 헤더).
- 방이 없거나, UUID가 아니거나, **참여자가 아니면** 모두 404 `CHAT_ROOM_NOT_FOUND`(존재 여부를 노출하지 않음).
- 메시지 목록·전송 API는 6단계.

### 6.6 오류 코드

| HTTP | code | 상황 | 프론트 처리 |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | 깨진 JSON | 폼 전체 오류 |
| 401 | `UNAUTHENTICATED` | 지원 POST·채팅방 GET에서 세션 없음·만료 | 입력 유지 + 로그인 안내 |
| 403 | `ORIGIN_NOT_ALLOWED` | POST Origin 불일치 | 폼 전체 오류 |
| 403 | `CANNOT_APPLY_OWN_REQUEST` **(신규)** | 구매자가 자기 요청에 지원 | 안내 후 목록 재조회(구매자 화면으로 전환) |
| 404 | `REQUEST_NOT_FOUND` | 요청 없음·UUID 아님 | 상세의 "없는 요청" 상태 |
| 404 | `CHAT_ROOM_NOT_FOUND` **(신규)** | 방 없음·UUID 아님·참여자 아님 | 채팅방 "찾을 수 없음" 상태 |
| 409 | `ALREADY_APPLIED` **(신규)** | 같은 판매자의 중복 지원 | 목록 재조회 → "지원 완료" 상태 + 안내 |
| 409 | `REQUEST_NOT_OPEN` **(신규)** | 요청이 `OPEN`이 아님 | 요청·목록 재조회 → 마감 안내 |
| 413 | `REQUEST_TOO_LARGE` | 8 KiB 초과 | 폼 전체 오류 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON 아님 | 폼 전체 오류 |
| 422 | `VALIDATION_ERROR` | 필드 검증 실패 | 필드별 오류, 첫 오류 포커스 |
| 503 | `SERVICE_UNAVAILABLE` | DB 오류, 재시도 소진 | 폼 오류 "지원하지 못했어요. 잠시 후 다시 시도해 주세요." |
| 500 | `INTERNAL_ERROR` | 예상 밖 오류 | 위와 같음 |

메시지: `CANNOT_APPLY_OWN_REQUEST` "내 구매요청에는 지원할 수 없어요.", `ALREADY_APPLIED` "이미 지원한 구매요청이에요.", `REQUEST_NOT_OPEN` "지원을 받지 않는 구매요청이에요.", `CHAT_ROOM_NOT_FOUND` "채팅방을 찾을 수 없어요." 응답·로그에 입력 원문, SQL, 스택을 넣지 않는다.

## 7. 백엔드 설계

| 파일 | 내용 |
| --- | --- |
| `migrations/versions/20261216_s4_applications.py` (신규) | 9.1절 |
| `app/db/models.py` | 파일 끝에 `SellerApplication`, `ChatRoom` |
| `app/schemas/applications.py` (신규) | `ApplicationCreate`(strict, extra forbid, camelCase alias), `SellerApplicationOut`, `ViewerOut`, `ApplicationListOut`, `ApplicationCreatedOut`, `ChatRoomOut` |
| `app/repositories/applications.py` (신규) | `lock_request_for_share`, `insert_application_on_conflict_nothing`, `insert_chat_room`, `list_by_request`, `get_by_request_and_seller`, `count_by_request` |
| `app/repositories/chat_rooms.py` (신규) | `get_for_participant(room_id, user_id)` (참여자 조건을 WHERE에 포함) |
| `app/services/applications.py` (신규) | 5.1 트랜잭션, 5.2 재시도, 역할 판정, 닉네임 파생, `SQLAlchemyError` → 503 |
| `app/services/chat_rooms.py` (신규) | 참여자 조회, 404 변환 |
| `app/services/auth.py` | `optional_user(db, token) -> User | None` 추가(무효·만료는 `None`, DB 오류는 503). 기존 함수 동작 변경 없음 |
| `app/api/applications.py` (신규) | `/api/requests/{request_id}/applications` POST·GET |
| `app/api/chat_rooms.py` (신규) | `/api/chat-rooms/{chat_room_id}` GET |
| `app/main.py` | 위 라우터 2개 `include_router`(기존 줄 뒤에 추가) |
| `app/services/purchase_requests.py`, `app/repositories/purchase_requests.py` | `applicationCount` 집계: `select count(*) from seller_applications where request_id = purchase_requests.id` 상관 서브쿼리(라벨 `application_count`)를 목록·상세 쿼리에 포함. `sort=applications` 정렬 키로 사용. `_out(request, application_count)` 로 인자화 |
| `tests/test_applications_api.py` (신규), `tests/test_applications_concurrency.py` (신규), `tests/test_migration_graph.py` (신규) | 8.1절 |
| `tests/test_purchase_requests_api.py` | 9.4절의 한 줄 교체 + `applications` 정렬·`applicationCount` 기대값 갱신 |
| `backend/README.md` | "Seller applications" 절 추가(파일 끝) |

- 트랜잭션 함수는 `Session`을 받아 `db.begin()` 경계 안에서 5.1을 수행하고, 재시도 루프는 서비스 바깥 함수가 담당해 시도마다 `rollback()` 후 새로 시작한다.
- `ON CONFLICT`는 SQLAlchemy `sqlalchemy.dialects.postgresql.insert(...).on_conflict_do_nothing(constraint="uq_seller_applications_request_seller").returning(...)`로 작성한다(문자열 SQL 금지).
- SQLSTATE 판정은 `error.orig.sqlstate`(psycopg 3)로 한다.
- 기존 인증·구매요청 엔드포인트의 상태 코드·메시지·쿠키 동작은 바꾸지 않는다.

## 8. 프론트엔드 설계

### 8.1 API·타입

| 파일 | 내용 |
| --- | --- |
| `src/types/index.ts` | `SellerApplication`에 `chatRoomId: string \| null` 추가. `ApplicationViewerRole`, `ApplicationViewer`, `ApplicationListResponse`, `CreateApplicationInput`(`offeredPrice`, `itemCondition`, `message`), `ChatRoom` 추가. **`PurchaseRequest`·`CreatePurchaseRequestInput`은 수정하지 않는다**(5단계 영역) |
| `src/types/auth.ts` `ApiErrorCode`, `src/lib/api/client.ts` `KNOWN_CODES` | `ALREADY_APPLIED`, `REQUEST_NOT_OPEN`, `CANNOT_APPLY_OWN_REQUEST`, `CHAT_ROOM_NOT_FOUND` 추가(목록 **끝에** 추가) |
| `src/lib/api/applications.ts` (신규) | `listApplications(requestId, signal)`, `createApplication(requestId, input)`(본문은 정확히 3개 키로 명시 구성), `fetchChatRoom(id, signal)`. 응답 런타임 검증, 형식이 다르면 `NETWORK_ERROR`. 목록 GET은 `notifyUnauthenticated: false`(공개 GET이 401을 내지 않지만 방어적으로) |
| `src/lib/data.ts` | `getApplications`, `applyToRequest`, `getChatRoomById`(404 → `null`) 진입점 추가 |

### 8.2 상세 `/requests/[id]` — `RequestDetailView`

요청 조회(기존)와 **병렬로** 지원 목록을 조회한다. 지원 목록 실패는 요청 본문 표시를 막지 않고 지원 영역에만 오류를 보인다. "지원한 판매자 N명"은 지원 목록의 `total`(없으면 `request.applicationCount`)을 쓴다.

지원 영역은 신규 `features/applications/ApplicationPanel.tsx`가 `viewer`로 분기한다.

| 상태 | 액션 패널 | 지원 목록 영역 |
| --- | --- | --- |
| 지원 목록 로딩 | `role="status"` "지원 정보를 불러오는 중이에요." | — |
| 지원 목록 실패 | — | `role="alert"` "지원 정보를 불러오지 못했어요." + "다시 시도" |
| `ANONYMOUS` | "판매자로 지원하려면 로그인이 필요해요." + 로그인·회원가입 링크 | "지원 내역은 구매자만 볼 수 있어요." |
| `MEMBER` + `canApply` | 지원 폼(8.3) | 위와 같음 |
| `MEMBER` + 요청 `OPEN` 아님 | 비활성 버튼 + "지원을 받지 않는 구매요청이에요." | 위와 같음 |
| `APPLICANT` | "지원 완료" + 내 지원 카드 + "채팅방 열기"(`/chats/{chatRoomId}`) | 내 지원 1건 |
| `BUYER` | "내 구매요청이에요. 판매자의 지원을 확인해 보세요." (지원 버튼 없음) | 전체 목록, 각 항목 "채팅방 열기" 링크. 0건이면 "아직 지원한 판매자가 없어요" |

- 로그인 상태가 바뀌면(`useAuth().status`/`user.id` 변화: 로그인·로그아웃·401 리스너) 지원 목록을 다시 조회한다.
- `ApplicationList`는 기존 props + 선택 prop `showChatLinks`. 기존 "희망가 이내" 배지·빈 상태 문구 유지.

### 8.3 지원 폼 — `features/applications/ApplicationForm.tsx`

| 입력 | 규칙(서버와 동일) |
| --- | --- |
| 제안 가격 | 필수, `inputMode="numeric"`, `step="1"`, 정수 0~10억. 희망가 범위 밖이면 경고만("구매자 희망가 범위 밖이에요.") 표시하고 제출은 허용 |
| 물건 상태 | 필수, 코드 포인트 1~100자, `maxLength=100` |
| 메시지 | 선택, 0~500자, 글자 수 표시 |

| 결과 | 처리 |
| --- | --- |
| 제출 중 | 버튼 "지원 중…" 비활성, 중복 제출 차단. 입력값을 콘솔에 기록하지 않음 |
| 201 | `showNotice("지원했어요. 구매자와의 채팅방이 만들어졌어요.")`, 지원 목록·요청 재조회 → `APPLICANT` 상태 |
| 409 `ALREADY_APPLIED` | 지원 목록 재조회 → `APPLICANT` 상태 + 안내 "이미 지원한 구매요청이에요." |
| 409 `REQUEST_NOT_OPEN` | 요청·목록 재조회, 폼 대신 마감 안내 |
| 403 `CANNOT_APPLY_OWN_REQUEST` | 목록 재조회(→ `BUYER` 화면) + 안내 |
| 404 `REQUEST_NOT_FOUND` | 상세 "없는 요청" 상태로 전환 |
| 401 | 입력 **유지**, 폼 `role="alert"` "로그인이 만료됐어요. 다시 로그인한 뒤 지원해 주세요." + 로그인 링크. 제출 결과 처리 중에는 폼을 언마운트하지 않음 |
| 422 | `fields`를 필드 오류로(`_form`·알 수 없는 키는 폼 전체 오류), 첫 오류 포커스 |
| 400/403(Origin)/413/415/500/503/네트워크 | 폼 전체 오류, 입력 유지, 자동 재시도 없음 |

### 8.4 채팅방 자리 화면 `/chats/[id]`

- `app/chats/[id]/page.tsx`(서버, `params`에서 `id`만) → 클라이언트 `features/chats/ChatRoomView.tsx`.
- 인증 `loading` → `role="status"` "채팅방을 불러오는 중이에요." / `anonymous` 또는 401 → "채팅방을 보려면 로그인이 필요해요." + 로그인 링크 / `error` → 다시 확인.
- 200: 요청 제목(상세 링크)·상태, "구매자 {buyerNickname} · 판매자 {sellerNickname}", 내 역할 표시, 지원 요약(가격·상태·메시지).
- 메시지 영역: "메시지 기능은 다음 단계에서 열려요." + 비활성 입력창·전송 버튼(6단계에서 활성화).
- 404 → "채팅방을 찾을 수 없어요" + 홈 링크. 그 밖의 실패 → `role="alert"` + "다시 시도".
- 헤더에 "내 채팅" 메뉴는 추가하지 않는다(6단계).

## 9. 마이그레이션과 5단계 병렬 통합

### 9.1 revision

- 파일 `backend/migrations/versions/20261216_s4_applications.py`
- `revision = "20261216_s4_applications"` (24자, `alembic_version.version_num` varchar(32) 이내), `down_revision = "20261214_0002"`, `branch_labels = None`, `depends_on = None`
- **revision ID에 커리큘럼 단계(`s4`)를 넣는다.** 이전 관례(`_0003`)를 따르면 5단계와 같은 번호를 고를 위험이 있으므로 쓰지 않는다. 5단계도 `..._s5_...` 형식을 쓰도록 코디네이터에게 전달한다(11절).
- `upgrade()`: `seller_applications` → `chat_rooms` 순서로 테이블·제약·인덱스 생성. `downgrade()`: 역순 삭제. 기존 테이블은 변경하지 않는다(**순수 추가**).

### 9.2 브랜치 단독 상태 (각자 독립 병합 가능)

각 브랜치는 단독으로 head가 1개(`0001 → 0002 → s4`)이므로 `conftest.py`의 `upgrade head`와 모든 테스트가 통과한다. 4단계 마이그레이션은 5단계 테이블·컬럼을 참조하지 않고, 5단계가 `purchase_requests`에 컬럼을 추가하더라도 4단계 쿼리는 명시한 컬럼만 읽으므로 서로 영향이 없다.

### 9.3 통합 후 그래프 — 병합 revision

두 브랜치가 모두 `master`에 들어가면 head가 2개(`s4`, `s5`)가 되어 `upgrade head`가 "Multiple head revisions"로 실패하고 **모든 백엔드 테스트가 깨진다.** 규칙:

1. **나중에 병합되는 브랜치**가 PR 병합 전에 `master`를 자기 브랜치에 병합한 뒤, 같은 PR에 병합 revision을 추가한다.
   - `uv run alembic merge -m "merge s4 applications and s5 photos" 20261216_s4_applications <s5 revision>`
   - 생성 파일의 `revision`은 `"<날짜>_merge_s4_s5"`처럼 고유하게 바꾸고, `down_revision = ("20261216_s4_applications", "<s5 revision>")`, `upgrade()`/`downgrade()`는 비워 둔다(no-op).
2. 4단계가 먼저 병합되면 이 의무는 5단계 PR에, 반대면 4단계 PR에 있다. 어느 쪽이든 결과 그래프는 같다.
3. 병합 revision 추가 후 `uv run alembic heads`가 1개, `uv run pytest` 전부 통과를 확인한다.
4. 8.1의 `test_single_migration_head`가 다중 head를 RED로 잡아 이 단계를 강제한다.
5. 리베이스로 한쪽 `down_revision`을 다른 쪽으로 바꾸는 선형화는 **하지 않는다**: 이미 공유 개발 DB에 적용된 revision의 부모가 바뀌어 `alembic_version` 해석이 어긋날 수 있다.

### 9.4 기존 테스트의 하드코딩 head

`test_purchase_requests_api.py::test_migration_round_trip`의 첫 단언

```python
assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "20261214_0002"
```

을 아래 **한 줄로만** 교체한다(5단계도 같은 문장을 쓰면 git이 동일 변경으로 병합하므로 충돌이 없다 — 코디네이터 전달 항목).

```python
assert inspect(connection).has_table("alembic_version")
```

같은 테스트의 `command.downgrade(config, "20261213_0001")`과 `upgrade head`는 그대로 둔다(통합 후에도 유효).

### 9.5 공유 개발 DB 적용 순서 (AGENT.md: 로컬 DB 재사용, 데이터 보존)

모든 워크트리가 `127.0.0.1:5432/gamja_market` 한 DB를 쓴다. 한 브랜치가 자기 revision을 먼저 적용하면 `alembic_version`에 다른 워크트리가 모르는 revision이 기록되어, 그 워크트리의 `alembic upgrade/current`가 "Can't locate revision"으로 실패한다.

| 단계 | 공유 DB에서 할 일 |
| --- | --- |
| 병렬 구현 중(백엔드·프론트 워커) | **공유 DB에 마이그레이션 적용 금지.** 검증은 `uv run pytest`(테스트마다 임시 스키마 생성·삭제)로만 |
| 브라우저 검증(UI 테스터) | 공유 DB에 먼저 적용하는 브랜치를 코디네이터가 하나로 정한다. 그 브랜치만 `uv run alembic upgrade head` |
| 다른 브랜치의 브라우저 검증 | 먼저 적용된 브랜치가 들어간 `master`를 병합하고 9.3 병합 revision을 만든 **뒤에** `uv run alembic upgrade head` |
| 공통 | `downgrade` 금지, 검증 데이터 삭제 금지, 새 검증 DB 생성 금지, compose 프로젝트 추가 기동 금지(이미 실행 중인 컨테이너 사용) |

### 9.6 운영 (Supabase) — 사람 승인 필요

- 두 단계가 모두 통합되어 **head가 1개인 상태에서만** 운영에 적용한다. 순수 추가이므로 순서는 마이그레이션 → 배포.
- 적용 방법·주의(직접 연결/세션 풀러 5432, 비밀 값 비기록, downgrade 금지)는 03 문서 7.3과 같다. 적용 후 `alembic_version`이 병합 revision(또는 단독 병합 시 `20261216_s4_applications`)인지 확인한다.
- 구현 워커는 운영 적용·배포를 수행하지 않는다.

## 10. 5단계와의 파일 충돌 관리

| 파일 | 4단계 변경 | 예상 5단계 변경 | 규칙 |
| --- | --- | --- | --- |
| `backend/app/db/models.py` | 파일 끝에 클래스 추가 | `PurchaseRequest`에 컬럼 추가 | 위치가 달라 자동 병합 기대. 충돌 시 둘 다 유지 |
| `backend/app/main.py` | `include_router` 2줄 + import | 업로드 라우터 가능성 | 충돌 시 둘 다 유지 |
| `backend/app/services/purchase_requests.py` `_out` | `application_count` 인자화 | `image_url` 추가 | 충돌 시 둘 다 유지 |
| `backend/tests/test_purchase_requests_api.py` | 9.4 한 줄 + 정렬 기대값 | 9.4 한 줄 + 이미지 필드 | 9.4 문장 통일 |
| `frontend/src/types/index.ts` | `SellerApplication` 수정, 새 타입 추가(파일 끝) | `PurchaseRequest`/등록 입력 | 4단계는 `PurchaseRequest` 미수정 |
| `frontend/src/lib/api/client.ts`, `types/auth.ts` | 오류 코드 끝에 추가 | 업로드 오류 코드 가능성 | 충돌 시 둘 다 유지 |
| `frontend/src/features/requests/RequestDetailView.tsx` | 지원 영역(하단 `section`·액션 패널)만 교체 | `RequestVisual`/이미지 영역 | 4단계는 상단 `article` 미수정 |
| `backend/README.md` | 끝에 절 추가 | 끝에 절 추가 | 둘 다 유지 |

4단계는 `RequestForm`, `RequestVisual`, `requests.ts`의 `parsePurchaseRequest`, 등록 API, Supabase Storage 설정을 수정하지 않는다.

## 11. 검토가 필요한 설계 결정

| 결정 | 제안 기본값 | 대안·검토 이유 |
| --- | --- | --- |
| 지원 목록 공개 범위 | 구매자는 전체, 지원자는 본인 1건, 그 외는 개수만 | 1단계 목업처럼 전체 공개(역경매 투명성). 메시지 내 연락처 노출·판매자 간 가격 노출 위험 |
| 중복 지원 응답 | 409 `ALREADY_APPLIED`, 첫 지원 유지 | 같은 내용이면 200으로 기존 지원 반환(완전 멱등) 또는 덮어쓰기(수정 기능화) |
| 멱등 키 | 사용 안 함(유일 제약 + 409 후 재조회로 충분) | `Idempotency-Key` 헤더 저장 테이블 |
| 동시성 제어 | 요청 행 `FOR SHARE` + 유일 제약, 카운터 컬럼 없음 | `SERIALIZABLE` 격리(재시도 빈발), 요청 행 `FOR UPDATE`(지원 직렬화) |
| 서버 재시도 | 40P01/40001만 최대 3회 시도 | 재시도 없음(곧바로 503) |
| 지원 입력 | 제안가(필수), 물건 상태(필수 1~100자), 메시지(선택 0~500자) | 메시지 필수화 |
| 희망가 범위 밖 제안 | 허용(화면 경고만) | 서버에서 거부 |
| 지원 목록 페이지네이션 | 없음(전체 반환) | limit/offset. 요청당 지원 수가 많아지면 필요 |
| 채팅방 화면 | 4단계에 참여자·지원 요약만 있는 자리 화면 포함 | 방 생성만 하고 화면은 6단계로 미룸 |
| 판매자 표시 | `감자-` + 회원 UUID 앞 6자(3단계와 동일) | 닉네임 도입은 범위 밖 |
| revision ID 형식 | `20261216_s4_applications`(단계 표기) | 기존 `_0003` 순번 관례(5단계와 충돌 위험) |
| 통합 그래프 | 나중 병합 브랜치가 no-op 병합 revision 추가 | 한쪽 `down_revision` 재지정(선형화) — 공유 DB 적용 이력과 어긋날 위험 |

**코디네이터 전달 항목(5단계 설계와 맞출 것)**: ① 5단계 revision ID에 `s5` 표기 사용, `down_revision = "20261214_0002"` ② 9.4의 교체 문장 통일 ③ 9.5 공유 DB 적용 순서 ④ `PurchaseRequest`/`_out`/`types` 변경 위치(10절).

## 12. 테스트 기준 (RED 우선)

테스터 워커는 아래 테스트를 먼저 작성해 **실패(RED)를 확인**한 뒤 구현 워커에 넘긴다. 마이그레이션 그래프 테스트(`test_single_migration_head`)는 브랜치 단독에서는 GREEN이며, 통합 후 병합 revision이 없을 때 RED가 되는 안전장치다.

### 12.1 백엔드 (실제 PostgreSQL, 테스트마다 임시 스키마)

`tests/test_migration_graph.py`

| 테스트 | 합격 기준 |
| --- | --- |
| `test_single_migration_head` | `ScriptDirectory.from_config(Config("alembic.ini")).get_heads()` 길이 1. 실패 메시지에 9.3 절차 안내 |
| `test_s4_revision_is_unique_and_parented` | `20261216_s4_applications` 존재, `down_revision == "20261214_0002"`, 다른 revision과 ID 중복 없음 |
| `test_s4_migration_round_trip` | `upgrade head` 후 두 테이블·제약(`uq_seller_applications_request_seller`, `uq_chat_rooms_application_id`, CHECK들)·인덱스 존재 → `downgrade 20261214_0002` 후 두 테이블 없음, `purchase_requests`·`users` 유지 → 재 `upgrade head` 성공 |

`tests/test_applications_api.py`

| 검증 | 합격 기준 |
| --- | --- |
| 지원 성공 | 판매자 쿠키 + 허용 Origin → 201, 응답이 6.1·6.2 형식, `application.chatRoomId == chatRoom.id`, DB 지원 1행·방 1행, 방의 `buyer_id`=요청 구매자, `seller_id`=판매자, `request_id` 일치 |
| 정규화 | `itemCondition`·`message` 앞뒤 공백 제거, `message` 생략 시 `""` |
| 인증 | 쿠키 없음·변조·만료·로그아웃 토큰 → 401 `UNAUTHENTICATED` + 쿠키 만료 헤더, DB 행 0 |
| Origin | 누락·불일치 → 403 `ORIGIN_NOT_ALLOWED`, 인증보다 먼저, DB 행 0 |
| 없는 요청 | 없는 UUID·UUID 아닌 경로 → 404 `REQUEST_NOT_FOUND`, DB 행 0 |
| 본인 요청 | 구매자가 지원 → 403 `CANNOT_APPLY_OWN_REQUEST`, DB 행 0 |
| 마감 요청 | SQL로 `status`를 `MATCHED`·`CLOSED`로 바꾼 뒤 지원 → 409 `REQUEST_NOT_OPEN`, DB 행 0 |
| 중복 지원(순차) | 같은 판매자 두 번째 → 409 `ALREADY_APPLIED`, 지원 1행·방 1행, 첫 지원 내용 유지 |
| 입력 형식 | 깨진 JSON 400, 비 JSON 415, 8 KiB 초과 413, 배열 본문 422 |
| 검증 경계 | 가격 -1/0/10억/10억+1, 실수·문자열·불리언·`null` 가격, 상태 0자(공백만)/1/100/101자(코드 포인트), 메시지 500/501자, 제어문자, 추가 필드(`requestId`, `sellerId`, `chatRoomId`, `status`) → 422 + 해당 `fields` 키, DB 행 0 |
| 처리 순서 | 비로그인 + 깨진 JSON → 401(본문보다 인증 먼저), 로그인 + 본인 요청 + 잘못된 본문 → 422(검증이 업무 규칙보다 먼저) |
| 목록 공개 범위 | `ANONYMOUS`(쿠키 없음·만료 쿠키 모두, 쿠키 삭제 헤더 없음): `items=[]`, `total` 정확. `BUYER`: 전체·지원 순서·모든 `chatRoomId`. `APPLICANT`: 본인 1건·`myApplicationId`. `MEMBER`: `items=[]`, `canApply` true(`OPEN`) / false(마감) |
| 목록 404 | 없는 요청·UUID 아님 → 404 `REQUEST_NOT_FOUND` |
| 응답 비노출 | 모든 응답에 `seller_id`·`buyer_id`·이메일·세션 정보 없음 |
| 지원 수 집계 | 지원 3건 후 GET 상세·목록의 `applicationCount == 3`. `sort=applications`가 지원 수 DESC, 동률 최신순 |
| 채팅방 조회 | 구매자 200(`myRole=BUYER`), 판매자 200(`myRole=SELLER`), 다른 판매자·제3자 404 `CHAT_ROOM_NOT_FOUND`, 없는 UUID·UUID 아님 404, 비로그인 401 |
| 방 독립성 | 판매자 A·B 지원 → 방 2개, 서로 다른 ID, A는 B의 방 조회 시 404 |
| 장애 | 지원 조회·등록 중 DB 오류 주입 → 503, 응답에 SQL·스택 없음 |
| 회귀 | 기존 `test_auth_integration.py`, `test_origin_policy.py`, `test_purchase_requests_api.py`(9.4 수정 반영) 통과 |

`tests/test_applications_concurrency.py` — 각 스레드가 `session_factory`로 **자기 Session**을 열고 `threading.Barrier`로 동시에 출발해 서비스 함수를 호출한다(`TestClient` 공유 금지). 모든 대기에 타임아웃(예: 10초)을 둔다.

| 테스트 | 합격 기준 |
| --- | --- |
| `test_n_sellers_apply_concurrently` | 판매자 10명 동시 지원 → 10건 모두 성공, 지원 10행·방 10행, 방 ID 10개 모두 다름, 각 방의 `seller_id`가 해당 지원과 일치, `applicationCount == 10` |
| `test_same_seller_concurrent_duplicates` | 같은 판매자 5스레드 동시 지원 → 정확히 1건 성공·4건 `ALREADY_APPLIED`, 지원 1행·방 1행 |
| `test_concurrent_applies_do_not_block_each_other` | 테스트 연결 하나가 지원 트랜잭션 1~4단계까지 진행한 채 커밋을 보류한 상태에서, 다른 판매자의 지원이 `lock_timeout=2s` 안에 커밋된다 |
| `test_status_change_waits_for_inflight_apply` | 지원 트랜잭션이 `FOR SHARE`를 잡은 동안 다른 연결의 `UPDATE purchase_requests SET status='CLOSED'`는 `lock_timeout`으로 실패(=대기)하고, 지원 커밋 후 상태 변경 성공, 그 뒤 새 지원은 409 `REQUEST_NOT_OPEN` |
| `test_chat_room_failure_rolls_back_application` | 채팅방 INSERT에서 오류 주입(`before_cursor_execute`에서 `INSERT INTO chat_rooms` 감지 시 예외) → 503, 지원 0행·방 0행. 주입 해제 후 같은 판매자 재시도 → 201(고아 지원이 남지 않아 409가 나지 않음) |
| `test_deadlock_is_retried` | 첫 시도에서 SQLSTATE `40P01` 오류 주입 → 자동 재시도로 201, 지원 1행·방 1행. 3회 연속 주입 → 503, 행 0 |

### 12.2 프론트 (Vitest, fetch stub)

| 대상 | 검증 |
| --- | --- |
| `lib/api/applications.ts` | 경로·메서드·`credentials: "include"`, 등록 본문이 정확히 3개 키, `requestId` URL 인코딩, 201/200 응답 런타임 검증(형식 불일치 → `NETWORK_ERROR`), 401·403·404·409·422 정규화(신규 코드가 `VALIDATION_ERROR`로 뭉개지지 않음) |
| `lib/data.ts` | `getChatRoomById` 404 → `null`, 그 외 throw |
| `ApplicationPanel` | `ANONYMOUS` 로그인 안내·폼 없음, `MEMBER`+`canApply` 폼 표시, 마감 요청 비활성 안내, `APPLICANT` 지원 완료 카드·채팅방 링크, `BUYER` 전체 목록·항목별 채팅방 링크·지원 버튼 없음, 지원 목록 로딩·실패·다시 시도 |
| `ApplicationForm` | 필수·정수·10억·코드 포인트 길이 검증 시 요청 0건, 희망가 밖 경고(제출 가능), 제출 중 중복 클릭 차단(POST 1건), 201 안내·재조회 후 `APPLICANT` 표시, 409 `ALREADY_APPLIED` 재조회 후 지원 완료, 409 `REQUEST_NOT_OPEN` 마감 안내, 403 본인 요청 처리, 401 입력 유지·로그인 안내, 422 필드 매핑·첫 오류 포커스, 503/네트워크 폼 오류·입력 유지·자동 재시도 없음 |
| `RequestDetailView` | 요청·지원 목록 병렬 조회, 지원 목록 실패해도 요청 본문 표시, "N명"이 `total` 반영, 로그인 상태 변화 시 지원 목록 재조회 |
| `ApplicationList` | 기존 테스트 유지 + `showChatLinks` 시 `/chats/{chatRoomId}` 링크, `chatRoomId=null`이면 링크 없음 |
| `ChatRoomView` | 로딩, 비로그인 안내, 200 표시(역할·닉네임·지원 요약·비활성 메시지 입력), 404 상태, 오류·다시 시도 |
| 회귀 | 기존 auth·requests·format 테스트 통과 |

### 12.3 통합·브라우저 (UI 테스터, orca CLI 브라우저)

9.5의 순서에 따라 공유 DB에 적용한 뒤 로컬(프론트 3000, API 8000)에서 확인한다. 계정은 구매자 1명·판매자 2명 이상. 비밀번호·토큰 원문은 기록하지 않는다. 검증 데이터는 삭제하지 않는다.

1. 비로그인으로 상세 → 로그인 안내, "지원 내역은 구매자만 볼 수 있어요.", 지원 0명
2. 구매자로 자기 요청 상세 → 지원 버튼 없음, "아직 지원한 판매자가 없어요"
3. 판매자 A로 빈 폼 제출 → 필드 오류, POST 0건 / 정상 지원 → 201, 안내, 지원 완료 카드, "1명"
4. 판매자 A로 다른 탭에서 같은 요청 재지원 → 409 → 지원 완료 상태(중복 행 없음)
5. 판매자 B 지원 → 홈 목록 카드 "지원 2명", `지원 많은순` 정렬 반영
6. 구매자 화면 → 지원 2건, 각자 다른 채팅방 링크 → `/chats/{id}`에서 상대 닉네임·지원 요약 확인
7. 판매자 A로 B의 채팅방 URL 직접 접근 → "채팅방을 찾을 수 없어요"
8. 동시성: 판매자 3명 이상 세션으로 API에 동시에 POST(스크립트 가능) → 모두 201, 방 ID 모두 다름
9. 다른 탭 로그아웃 후 지원 제출 → 401 안내, 입력 유지
10. API 중지 → 지원 영역 오류·다시 시도, 요청 본문은 표시(요청 조회가 성공한 경우), 재기동 후 복구
11. 360/768/1280px, 키보드만으로 지원 가능

### 12.4 완료 조건

- [ ] `uv run pytest`, `npm run lint`, `npm test`, `npm run build` 모두 통과
- [ ] `uv run alembic heads` 결과 1개(브랜치 단독·통합 후 모두)
- [ ] 동시성 테스트 6종 통과(10명 동시 지원 → 방 10개, 중복 동시 지원 → 1건)
- [ ] 12.3 시나리오 통과
- [ ] 메시지·매칭 기능이 추가되지 않았음(6·7단계)
- [ ] 운영 마이그레이션은 통합·단일 head 확인 후 사람 승인으로 별도 진행(미승인 시 "미적용" 보고)

## 13. 병렬 구현을 위한 파일 소유권

| 담당 | 파일 | 책임 |
| --- | --- | --- |
| 테스터 | `backend/tests/test_applications_api.py`, `test_applications_concurrency.py`, `test_migration_graph.py`, `test_purchase_requests_api.py`(9.4 한 줄·정렬 기대값), `frontend/tests/`(지원·채팅방 관련 신규, `ApplicationList.test.tsx` 확장) | 12.1·12.2 RED 작성 |
| 백엔드 | `backend/app/db/models.py`, `migrations/versions/20261216_s4_applications.py`, `app/schemas/applications.py`, `app/repositories/applications.py`, `app/repositories/chat_rooms.py`, `app/services/applications.py`, `app/services/chat_rooms.py`, `app/services/auth.py`(`optional_user`), `app/services/purchase_requests.py`, `app/repositories/purchase_requests.py`, `app/api/applications.py`, `app/api/chat_rooms.py`, `app/main.py`, `backend/README.md` | 4~7·9절 |
| 프론트 | `src/types/index.ts`, `src/types/auth.ts`, `src/lib/api/client.ts`, `src/lib/api/applications.ts`, `src/lib/data.ts`, `src/features/applications/*`, `src/features/chats/*`, `src/features/requests/RequestDetailView.tsx`, `src/features/requests/ApplicationList.tsx`, `src/app/chats/[id]/page.tsx`, `src/app/globals.css` | 8절 |
| UI 테스터 | 실행 기록만 | 12.3절 |

프론트는 6절의 JSON·상태 코드로 fetch stub을 만들어 백엔드 완료 전에 구현한다. 계약 변경이 필요하면 이 문서를 먼저 고치고 양쪽에 동시에 알린다. `compose.yaml`, `vercel.json`, 인증 동작, 구매요청 등록 폼, 5단계 파일은 변경 범위가 아니다.
