# 01. 프로젝트 기반 — 목업 데이터 기반 화면 구성

> 커리큘럼 1단계 스펙 문서
> 상태: 초안 · 작성일: 2026-12-09

## 1. 목표

로그인 없이 누구나 볼 수 있는 감자마켓 웹 화면을 만든다. Next.js + TypeScript로 프론트엔드를 스캐폴딩하고, **목업 데이터만으로** 주요 페이지의 레이아웃과 페이지 이동 구조를 완성한다.

이 단계의 결과물은 이후 단계(회원, 구매요청 API, 지원, 채팅 등)가 붙을 **화면 뼈대와 도메인 타입의 기준점**이 된다.

## 2. 범위

### 2.1 포함

- `frontend/`에 Next.js(App Router) + TypeScript 프로젝트 스캐폴딩
- 공통 레이아웃(헤더, 푸터, 본문 컨테이너)
- 구매요청 목록 페이지(홈)
- 구매요청 상세 페이지(지원한 판매자 목록 포함, 목업)
- 구매요청 등록 페이지(폼 UI만, 실제 저장 없음)
- 404 페이지
- 도메인 타입 정의(`src/types`)와 목업 데이터(`src/lib/mock`)
- 목록 화면의 클라이언트 사이드 검색·필터·정렬
- 기본 컴포넌트 테스트

### 2.2 제외 (이후 단계에서 다룸)

| 항목 | 도입 단계 |
| --- | --- |
| Supabase, Postgres 등 DB 연동 | 2단계 이후 |
| FastAPI 백엔드 (`backend/`) | 2단계 |
| 회원가입·로그인·로그아웃, 로그인 화면 | 2단계 |
| 구매요청 실제 등록·조회 API | 3단계 |
| 판매자 지원 처리, 채팅방 생성 | 4단계 |
| 사진 업로드(Supabase Storage) | 5단계 |
| 채팅, 매칭 확정, 거래완료·후기 | 6~8단계 |

## 3. 기술 스택

| 항목 | 선택 |
| --- | --- |
| 프레임워크 | Next.js (App Router, 최신 안정 버전) |
| 언어 | TypeScript (`strict: true`) |
| 스타일 | Tailwind CSS |
| 패키지 매니저 | npm |
| 린트/포맷 | ESLint(Next 기본 설정) + Prettier |
| 테스트 | Vitest + React Testing Library |
| 배포 | Vercel (이 단계에서는 로컬 실행만 확인해도 됨) |

## 4. 디렉토리 구조

```
frontend/
  ├── public/
  │    └── images/                 # 목업용 플레이스홀더 이미지
  ├── src/
  │    ├── app/
  │    │    ├── layout.tsx         # 공통 레이아웃
  │    │    ├── page.tsx           # 홈 = 구매요청 목록
  │    │    ├── not-found.tsx
  │    │    └── requests/
  │    │         ├── new/page.tsx  # 구매요청 등록
  │    │         └── [id]/page.tsx # 구매요청 상세
  │    ├── components/             # 범용 UI (Button, Badge, Card, Input 등)
  │    │    └── layout/            # Header, Footer
  │    ├── features/
  │    │    └── requests/          # 구매요청 도메인 컴포넌트·훅
  │    │         ├── RequestCard.tsx
  │    │         ├── RequestList.tsx
  │    │         ├── RequestFilters.tsx
  │    │         ├── RequestForm.tsx
  │    │         ├── ApplicationList.tsx
  │    │         └── useRequestFilters.ts
  │    ├── lib/
  │    │    ├── mock/
  │    │    │    ├── requests.ts
  │    │    │    └── applications.ts
  │    │    ├── data.ts            # 목업 조회 함수 (API 교체 지점)
  │    │    └── format.ts          # 가격·날짜 포맷 유틸
  │    └── types/
  │         └── index.ts
  ├── tests/
  └── logs/                        # .gitkeep만 둠
```

## 5. 도메인 타입

이후 단계의 DB 스키마·API 응답과 맞출 수 있도록 지금부터 필드 이름을 정해 둔다.

```ts
// src/types/index.ts

export type RequestStatus = 'OPEN' | 'MATCHED' | 'CLOSED';

export type Category =
  | 'DIGITAL'     // 디지털기기
  | 'APPLIANCE'   // 생활가전
  | 'FURNITURE'   // 가구·인테리어
  | 'FASHION'     // 의류·잡화
  | 'BOOK'        // 도서
  | 'SPORTS'      // 스포츠·레저
  | 'ETC';        // 기타

export interface PurchaseRequest {
  id: string;
  title: string;            // 예: "아이폰 15 프로 256GB 구해요"
  category: Category;
  description: string;
  specs: string[];          // 원하는 스펙 목록. 예: ["256GB", "배터리 성능 85% 이상"]
  priceMin: number;         // 희망 가격 하한(원)
  priceMax: number;         // 희망 가격 상한(원)
  location: string;         // 거래 희망 지역. 예: "서울 마포구"
  status: RequestStatus;
  buyerNickname: string;
  imageUrl?: string;
  applicationCount: number;
  createdAt: string;        // ISO 8601
}

export interface SellerApplication {
  id: string;
  requestId: string;
  sellerNickname: string;
  offeredPrice: number;     // 판매자 제시 가격(원)
  itemCondition: string;    // 예: "사용감 적음, 박스 포함"
  message: string;
  createdAt: string;        // ISO 8601
}
```

## 6. 목업 데이터

- 구매요청 **12건 이상**. 모든 카테고리와 세 가지 상태(`OPEN`, `MATCHED`, `CLOSED`)가 최소 1건씩 포함되게 한다.
- 판매자 지원은 요청당 0~5건. 지원이 0건인 요청도 최소 1건 둔다.
- `applicationCount`는 실제 지원 목업 개수와 일치시킨다.
- 이미지는 `public/images/`의 플레이스홀더를 쓰거나 생략한다. 외부 이미지 URL은 사용하지 않는다.

조회는 반드시 `src/lib/data.ts`의 함수를 통해서만 한다. 3단계에서는 이 파일의 내부 구현만 API 호출로 바꾼다.

```ts
// src/lib/data.ts
export async function getRequests(): Promise<PurchaseRequest[]>;
export async function getRequestById(id: string): Promise<PurchaseRequest | null>;
export async function getApplicationsByRequestId(requestId: string): Promise<SellerApplication[]>;
```

> 지금은 동기적으로 처리해도 되지만, API로 바꿀 때 호출부를 고치지 않도록 `async` 시그니처로 둔다.

## 7. 화면 명세

### 7.1 공통 레이아웃

- **헤더**: 로고 "🥔 감자마켓"(클릭하면 홈으로 이동), "구매요청 등록" 버튼, 비활성 상태의 "로그인" 버튼(툴팁 또는 보조 문구로 "준비 중" 표시)
- **푸터**: 서비스 한 줄 소개, 저작권 문구
- 본문 최대 폭 약 1024px, 가운데 정렬
- 모바일(360px)부터 데스크톱(1280px)까지 반응형

### 7.2 홈 — 구매요청 목록 (`/`)

| 영역 | 내용 |
| --- | --- |
| 히어로 | 서비스 소개 문구("사고 싶은 물건을 올리면 판매자가 찾아옵니다") + "구매요청 등록" 버튼 |
| 필터 바 | 키워드 검색(제목·설명 대상), 카테고리 선택, 상태 선택(전체/모집중/매칭완료/마감), 정렬(최신순, 희망가 높은순, 희망가 낮은순, 지원 많은순) |
| 목록 | `RequestCard` 그리드(모바일 1열, 태블릿 2열, 데스크톱 3열) |
| 빈 상태 | 조건에 맞는 결과가 없으면 "조건에 맞는 구매요청이 없어요" 문구와 필터 초기화 버튼 |

**RequestCard 표시 항목**: 이미지(없으면 카테고리 기본 아이콘), 제목, 카테고리, 희망 가격대(`50만~60만원` 형식), 지역, 상태 배지, 지원 수, 등록 시각(상대 시간, 예: "3시간 전"). 카드를 클릭하면 상세 페이지로 이동한다.

**필터 동작**
- 모든 필터는 클라이언트에서 처리한다.
- 필터 상태는 URL 쿼리(`?q=&category=&status=&sort=`)에 반영해서, 새로고침하거나 링크를 공유해도 유지되게 한다.
- 가격 정렬 기준은 `priceMax`로 한다.

### 7.3 구매요청 상세 (`/requests/[id]`)

- 상단: 이미지, 제목, 상태 배지, 카테고리, 희망 가격대, 지역, 구매자 닉네임, 등록 시각
- 본문: 설명, 원하는 스펙 목록(체크리스트 형태)
- **지원한 판매자 목록**(`ApplicationList`): 판매자 닉네임, 제시 가격, 물건 상태, 메시지, 지원 시각
  - 제시 가격이 희망 가격대 안에 있으면 "희망가 이내" 표시를 붙인다.
  - 지원이 0건이면 "아직 지원한 판매자가 없어요"를 보여 준다.
- 하단 액션: "판매자로 지원하기" 버튼. 비활성 상태로 두고 "로그인 기능 준비 중"을 안내한다.
- 존재하지 않는 `id`면 `notFound()`를 호출해 404 페이지를 보여 준다.

### 7.4 구매요청 등록 (`/requests/new`)

UI만 구현하고 데이터는 저장하지 않는다.

| 필드 | 입력 방식 | 검증 |
| --- | --- | --- |
| 제목 | text | 필수, 2~50자 |
| 카테고리 | select | 필수 |
| 원하는 스펙 | 태그 입력(Enter로 추가, × 버튼으로 삭제) | 선택, 최대 10개 |
| 희망 가격 하한·상한 | number | 필수, 0 이상, 하한 ≤ 상한 |
| 거래 희망 지역 | text | 필수 |
| 설명 | textarea | 선택, 최대 1000자 |
| 사진 | 비활성 영역("5단계에서 지원 예정") | — |

- 검증은 클라이언트에서 한다. 오류는 각 필드 아래에 표시한다.
- 제출에 성공하면 "등록 기능은 준비 중입니다. 입력 내용: …" 형태의 확인 메시지를 보여 주고 홈으로 돌아가는 링크를 제공한다. 콘솔 로그만으로 끝내지 않는다.

### 7.5 404 (`not-found.tsx`)

"찾으시는 페이지가 없어요" 문구와 홈으로 가는 링크.

## 8. 표시 규칙

| 항목 | 규칙 | 예시 |
| --- | --- | --- |
| 가격 | 만원 단위 이상은 `만` 축약, 미만은 천 단위 콤마 | `550,000` → `55만원`, `9,000` → `9,000원` |
| 가격대 | `{하한}~{상한}`, 하한과 상한이 같으면 하나만 표시 | `50만~60만원`, `30만원` |
| 상대 시간 | 1분 미만 "방금 전", 이후 분·시간·일 전, 7일 이상이면 `YYYY.MM.DD` | `3시간 전` |
| 상태 라벨 | `OPEN` 모집중 / `MATCHED` 매칭완료 / `CLOSED` 마감 | — |

포맷 함수는 `src/lib/format.ts`에 모으고, 단위 테스트 대상으로 삼는다.

## 9. 테스트

`frontend/tests/`에 둔다.

| 대상 | 검증 내용 |
| --- | --- |
| `format.ts` | 가격 축약, 가격대, 상대 시간 경계값 |
| `useRequestFilters` | 키워드·카테고리·상태 필터, 정렬 4종, 조합 필터 |
| `RequestCard` | 필수 항목 렌더링, 상세 링크 경로 |
| `RequestForm` | 필수값 누락과 하한 > 상한일 때 오류 메시지, 정상 입력 시 확인 메시지 |
| `ApplicationList` | 빈 상태 문구, "희망가 이내" 표시 |

## 10. 완료 조건

- [ ] `cd frontend && npm install && npm run dev`로 실행되고 모든 페이지에 접근할 수 있다.
- [ ] `npm run build`, `npm run lint`, `npm test`가 오류 없이 통과한다.
- [ ] 홈에서 검색·필터·정렬이 동작하고, 그 상태가 URL 쿼리에 반영된다.
- [ ] 카드를 클릭하면 상세 페이지로 이동하고, 지원 판매자 목록이 표시된다.
- [ ] 존재하지 않는 요청 ID로 접근하면 404 페이지가 나온다.
- [ ] 등록 폼의 검증과 제출 확인 메시지가 동작한다.
- [ ] 360px, 768px, 1280px 폭에서 레이아웃이 깨지지 않는다.
- [ ] 네트워크 요청(DB, 외부 API, 외부 이미지)이 없다.
- [ ] 컴포넌트는 목업 배열을 직접 import하지 않고 `src/lib/data.ts`를 통해 조회한다.

## 11. 다음 단계와 연결되는 지점

- **2단계(회원)**: 헤더의 비활성 "로그인" 버튼을 실제 로그인 기능으로 연결한다. `backend/` FastAPI 프로젝트가 처음 생긴다.
- **3단계(구매요청 API)**: `src/lib/data.ts` 내부를 FastAPI 호출로 바꾸고, `RequestForm` 제출을 실제 등록 API에 연결한다. `src/types`의 필드명을 API 스키마의 기준으로 삼는다.
- **4단계(판매자 지원)**: 상세 페이지의 "판매자로 지원하기" 버튼을 지원 API에 연결한다.
- **5단계(사진)**: 등록 폼의 비활성 사진 영역을 활성화한다.
