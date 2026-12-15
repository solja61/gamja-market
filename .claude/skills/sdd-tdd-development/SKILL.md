---
name: sdd-tdd-development
description: >-
  This is a procedural guide for developing software using SDD & TDD (Test-Driven Development) with OrcaOrchestration.
  It describes the orchestration workflow between the Designer Worker, Tester Worker, and Developer Worker.
  Load this skill when the user requests new feature development or complex modifications to existing functionality.
---
sdd(스펙 주도 개발) 과 tdd (테스트 주도 개발)을 위해 orca orchestration 을 사용하며(스킬명: `orchestration`) 사용자의 지시
사항을 해석하여 아래 패턴 중 하나를 적용한다. 단, 오타 수정 및 주석 추가 등 간단한 작업에 활용하지 않는다.


# 패턴 유형
## 1. 기본 개발 패턴
설계 문서를 새로 생성해야 하는 경우 또는 설계가 크게 바뀌는 경우 적용한다.

1. 생성할 워커
 - designer worker
 - tester worker (RED 케이스 생성)
 - backend worker
 - front worker
 - ui tester worker

2. 작업 순서
orchestrator > designer > 사람 검토 > tester > [backend, front] > ui tester

메인 오케스트레이터는 위 5개의 워커를 생성하며 backend worker와 front worker, ui tester worker는 상호 통신할 수 있도록 상호 dispatch_id를 알려준다.

## 2. 단순 수정 패턴
설계 변경 없이 기존 기능을 수정하는 경우 적용한다. designer worker, tester worker, ui tester worker는 생략한다.

1. 생성할 워커
 - backend worker
 - front worker

2. 작업 순서
orchestrator > [backend, front]

수정 범위가 backend 또는 front 한쪽에만 해당하면 해당 워커만 생성한다. 둘 다 생성하는 경우 상호 통신할 수 있도록 상호 dispatch_id를 알려준다.

# 설계 문서 규칙
- designer worker는 설계 문서를 `docs/specs/` 디렉토리에 구현 단계별 순번을 붙인 md 파일로 저장한다. (예: `docs/specs/03-matching-api.md`)
- 기존 순번을 확인하여 다음 순번을 사용한다.
- tester, backend, front, ui tester worker에게는 작업할 설계 문서의 경로를 함께 전달한다.

# 사람 검토 단계
- designer worker가 설계 문서를 완성하면 오케스트레이터는 다음 단계로 진행하지 않고 멈춘다.
- 오케스트레이터는 사용자에게 설계 문서 경로와 핵심 요약을 보여주고 승인을 요청한다.
- 사용자가 수정을 요청하면 designer worker에게 전달하여 반영한 뒤 다시 승인을 요청한다.
- 사용자가 승인한 후에만 tester worker를 진행한다.

# 워커 에이전트 유형 및 사고 수준 정의
1. designer worker: --agent claude --model opus --effort high
2. tester worker: --agent codex --model gpt-5.6-sol --effort high
3. backend worker: --agent codex --model gpt-5.6-terra --effort high
4. front worker: --agent claude --model sonnet --effort high
5. ui tester worker: --agent codex --model gpt-5.6-terra --effort high


# Must do (Orchestrator)
1. 각 터미널의 명칭으로 워커의 이름을 지정해준다. (ex: designer worker: designer, backend worker: backend, ui tester worker: ui-tester)
2. 워커 터미널 작업이 종료되어도 터미널을 닫지 않는다.

# Must do (Worker)
UI를 열어 브라우저를 검사할 때는 orca cli를 활용한다.
