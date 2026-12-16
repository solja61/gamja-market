import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text, update

from app.core.config import get_settings
from app.core.security import token_hash
from app.db.models import PurchaseRequest, User
from app.db.models import Session as UserSession

ORIGIN = {"Origin": "http://localhost:3000"}
INPUT = {
    "offeredPrice": 570_000,
    "itemCondition": "배터리 성능 89%, 박스 포함",
    "message": "내부 기능 모두 정상이에요.",
}
PASSWORD_HASH = "$argon2id$v=19$m=65536,t=3,p=4$placeholder$placeholder"


def create_user(session_factory, email: str) -> User:
    with session_factory() as db:
        user = User(email_normalized=email, password_hash=PASSWORD_HASH)
        db.add(user)
        db.commit()
        db.refresh(user)
        db.expunge(user)
        return user


def create_request(session_factory, buyer: User, **changes) -> PurchaseRequest:
    values = {
        "buyer_id": buyer.id,
        "title": "아이폰 15 프로 256GB 구해요",
        "category": "DIGITAL",
        "description": "좋은 상태를 원해요.",
        "specs": ["256GB"],
        "price_min": 500_000,
        "price_max": 600_000,
        "location": "서울 마포구",
        "status": "OPEN",
    }
    values.update(changes)
    with session_factory() as db:
        request = PurchaseRequest(**values)
        db.add(request)
        db.commit()
        db.refresh(request)
        db.expunge(request)
        return request


def authenticate(client, session_factory, user: User, *, expired: bool = False) -> str:
    token = uuid4().hex + uuid4().hex
    with session_factory() as db:
        db.add(
            UserSession(
                token_hash=token_hash(token),
                user_id=user.id,
                expires_at=datetime.now(UTC)
                + (timedelta(seconds=-1) if expired else timedelta(days=1)),
            )
        )
        db.commit()
    client.cookies.clear()
    client.cookies.set(get_settings().session_cookie_name, token)
    return token


@pytest.fixture
def market(session_factory):
    buyer = create_user(session_factory, "buyer@example.com")
    sellers = [create_user(session_factory, f"seller{index}@example.com") for index in range(4)]
    outsider = create_user(session_factory, "outsider@example.com")
    request = create_request(session_factory, buyer)
    return buyer, sellers, outsider, request


def application_path(request_id) -> str:
    return f"/api/requests/{request_id}/applications"


def apply(client, request_id, **changes):
    return client.post(application_path(request_id), headers=ORIGIN, json={**INPUT, **changes})


def assert_error(response, status: int, code: str, field: str | None = None):
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "no-store"
    assert set(response.json()) == {"error"}
    error = response.json()["error"]
    assert set(error) == {"code", "message", "fields"}
    assert error["code"] == code
    assert isinstance(error["message"], str) and error["message"]
    assert isinstance(error["fields"], dict)
    if field is not None:
        assert error["fields"][field]


def stored_rows(test_engine, table: str):
    with test_engine.connect() as connection:
        return connection.execute(text(f"SELECT * FROM {table}")).mappings().all()


def assert_no_private_values(payload, *users: User):
    serialized = json.dumps(payload, ensure_ascii=False)
    forbidden_values = (
        "seller_id",
        "buyer_id",
        "email",
        "session",
        *(str(user.id) for user in users),
    )
    for forbidden in forbidden_values:
        assert forbidden not in serialized


def test_apply_creates_one_normalized_application_and_independent_chat_room(
    client, session_factory, test_engine, market
):
    buyer, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    response = apply(
        client,
        request.id,
        itemCondition="  배터리 성능 89%, 박스 포함  ",
        message="  내부 기능 모두 정상이에요.  ",
    )
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert set(body) == {"application", "chatRoom"}
    application = body["application"]
    room_id = body["chatRoom"]["id"]
    assert set(application) == {
        "id",
        "requestId",
        "sellerNickname",
        "offeredPrice",
        "itemCondition",
        "message",
        "chatRoomId",
        "createdAt",
    }
    assert application == {
        **application,
        "requestId": str(request.id),
        "sellerNickname": f"감자-{sellers[0].id.hex[:6].upper()}",
        "offeredPrice": INPUT["offeredPrice"],
        "itemCondition": INPUT["itemCondition"],
        "message": INPUT["message"],
        "chatRoomId": room_id,
    }
    assert UUID(application["id"]).version == 4
    assert UUID(room_id).version == 4
    assert datetime.fromisoformat(application["createdAt"].replace("Z", "+00:00")).tzinfo

    [stored_application] = stored_rows(test_engine, "seller_applications")
    [stored_room] = stored_rows(test_engine, "chat_rooms")
    assert stored_application["request_id"] == request.id
    assert stored_application["seller_id"] == sellers[0].id
    assert stored_application["offered_price"] == INPUT["offeredPrice"]
    assert stored_room["application_id"] == stored_application["id"]
    assert stored_room["request_id"] == request.id
    assert stored_room["buyer_id"] == buyer.id
    assert stored_room["seller_id"] == sellers[0].id
    assert str(stored_room["id"]) == room_id
    assert_no_private_values(body, buyer, sellers[0])


def test_omitted_message_defaults_to_empty_string(client, session_factory, market):
    _, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    response = client.post(
        application_path(request.id),
        headers=ORIGIN,
        json={key: value for key, value in INPUT.items() if key != "message"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["application"]["message"] == ""


@pytest.mark.parametrize("origin", [{}, {"Origin": "https://attacker.invalid"}])
def test_origin_is_checked_before_authentication_and_body(client, test_engine, market, origin):
    *_, request = market
    response = client.post(
        application_path(request.id),
        headers={**origin, "Content-Type": "text/plain"},
        content=b"{",
    )
    assert_error(response, 403, "ORIGIN_NOT_ALLOWED")
    assert stored_rows(test_engine, "seller_applications") == []
    assert stored_rows(test_engine, "chat_rooms") == []


@pytest.mark.parametrize("kind", ["missing", "tampered", "expired", "logged_out"])
def test_invalid_sessions_are_rejected_before_body(
    client, session_factory, test_engine, market, kind
):
    _, sellers, _, request = market
    cookie_name = get_settings().session_cookie_name
    if kind == "tampered":
        token = authenticate(client, session_factory, sellers[0])
        client.cookies.clear()
        client.cookies.set(cookie_name, token + "tampered")
    elif kind == "expired":
        authenticate(client, session_factory, sellers[0], expired=True)
    elif kind == "logged_out":
        token = authenticate(client, session_factory, sellers[0])
        assert client.post("/api/auth/logout", headers=ORIGIN).status_code == 204
        client.cookies.set(cookie_name, token)

    response = client.post(
        application_path(request.id),
        headers={**ORIGIN, "Content-Type": "application/json"},
        content=b"{",
    )
    assert_error(response, 401, "UNAUTHENTICATED")
    assert response.headers["set-cookie"].startswith(f'{cookie_name}=""')
    assert "Max-Age=0" in response.headers["set-cookie"]
    assert stored_rows(test_engine, "seller_applications") == []


@pytest.mark.parametrize("request_id", [uuid4(), "not-a-uuid"])
def test_missing_request_is_404_without_rows(
    client, session_factory, test_engine, market, request_id
):
    _, sellers, _, _ = market
    authenticate(client, session_factory, sellers[0])
    assert_error(apply(client, request_id), 404, "REQUEST_NOT_FOUND")
    assert stored_rows(test_engine, "seller_applications") == []


def test_buyer_cannot_apply_to_own_request(client, session_factory, test_engine, market):
    buyer, _, _, request = market
    authenticate(client, session_factory, buyer)
    assert_error(apply(client, request.id), 403, "CANNOT_APPLY_OWN_REQUEST")
    assert stored_rows(test_engine, "seller_applications") == []


@pytest.mark.parametrize("status", ["MATCHED", "CLOSED"])
def test_non_open_request_rejects_application(
    client, session_factory, test_engine, market, status
):
    _, sellers, _, request = market
    with test_engine.begin() as connection:
        connection.execute(
            text("UPDATE purchase_requests SET status=:status WHERE id=:id"),
            {"status": status, "id": request.id},
        )
    authenticate(client, session_factory, sellers[0])
    assert_error(apply(client, request.id), 409, "REQUEST_NOT_OPEN")
    assert stored_rows(test_engine, "seller_applications") == []


def test_duplicate_application_preserves_first_payload_and_room(
    client, session_factory, test_engine, market
):
    _, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    first = apply(client, request.id)
    assert first.status_code == 201, first.text
    second = apply(
        client,
        request.id,
        offeredPrice=1,
        itemCondition="두 번째 상태",
        message="덮어쓰면 안 됩니다.",
    )
    assert_error(second, 409, "ALREADY_APPLIED")
    [application] = stored_rows(test_engine, "seller_applications")
    assert application["offered_price"] == INPUT["offeredPrice"]
    assert application["item_condition"] == INPUT["itemCondition"]
    assert application["message"] == INPUT["message"]
    assert len(stored_rows(test_engine, "chat_rooms")) == 1


@pytest.mark.parametrize(
    ("content_type", "body", "status", "code", "field"),
    [
        ("text/plain", b"{}", 415, "UNSUPPORTED_MEDIA_TYPE", None),
        ("application/json", b"x" * 8193, 413, "REQUEST_TOO_LARGE", None),
        ("application/json", b"{", 400, "INVALID_JSON", None),
        ("application/json", b"[]", 422, "VALIDATION_ERROR", "_form"),
    ],
)
def test_body_format_errors_do_not_persist(
    client,
    session_factory,
    test_engine,
    market,
    content_type,
    body,
    status,
    code,
    field,
):
    _, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    response = client.post(
        application_path(request.id),
        headers={**ORIGIN, "Content-Type": content_type},
        content=body,
    )
    assert_error(response, status, code, field)
    assert stored_rows(test_engine, "seller_applications") == []


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"offeredPrice": -1}, "offeredPrice"),
        ({"offeredPrice": 1_000_000_001}, "offeredPrice"),
        ({"offeredPrice": 1.5}, "offeredPrice"),
        ({"offeredPrice": "570000"}, "offeredPrice"),
        ({"offeredPrice": True}, "offeredPrice"),
        ({"offeredPrice": None}, "offeredPrice"),
        ({"itemCondition": " "}, "itemCondition"),
        ({"itemCondition": "🥔" * 101}, "itemCondition"),
        ({"itemCondition": "상태\x00"}, "itemCondition"),
        ({"message": "🥔" * 501}, "message"),
        ({"message": "메시지\x00"}, "message"),
        ({"requestId": "external"}, "requestId"),
        ({"sellerId": "external"}, "sellerId"),
        ({"chatRoomId": "external"}, "chatRoomId"),
        ({"status": "ACCEPTED"}, "status"),
    ],
)
def test_invalid_boundaries_and_server_owned_fields_do_not_persist(
    client, session_factory, test_engine, market, changes, field
):
    _, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    response = apply(client, request.id, **changes)
    assert_error(response, 422, "VALIDATION_ERROR")
    fields = response.json()["error"]["fields"]
    assert fields.get(field) or fields.get("_form")
    assert stored_rows(test_engine, "seller_applications") == []


@pytest.mark.parametrize(
    "changes",
    [
        {"offeredPrice": 0, "itemCondition": "🥔", "message": ""},
        {
            "offeredPrice": 1_000_000_000,
            "itemCondition": "🥔" * 100,
            "message": "🥔" * 500,
        },
    ],
)
def test_valid_boundaries_are_accepted(client, session_factory, market, changes):
    _, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    response = apply(client, request.id, **changes)
    assert response.status_code == 201, response.text


def test_validation_precedes_business_rules_but_auth_precedes_json(
    client, session_factory, test_engine, market
):
    buyer, _, _, request = market
    unauthenticated = client.post(
        application_path(request.id),
        headers={**ORIGIN, "Content-Type": "application/json"},
        content=b"{",
    )
    assert_error(unauthenticated, 401, "UNAUTHENTICATED")

    authenticate(client, session_factory, buyer)
    invalid = client.post(application_path(request.id), headers=ORIGIN, json={})
    assert_error(invalid, 422, "VALIDATION_ERROR")
    assert stored_rows(test_engine, "seller_applications") == []


def test_application_list_visibility_and_expired_cookie_is_anonymous(
    client, session_factory, market
):
    buyer, sellers, outsider, request = market
    created = []
    for index, seller in enumerate(sellers[:2]):
        authenticate(client, session_factory, seller)
        response = apply(client, request.id, offeredPrice=500_000 + index)
        assert response.status_code == 201, response.text
        created.append(response.json()["application"])

    client.cookies.clear()
    anonymous = client.get(application_path(request.id))
    assert anonymous.status_code == 200
    assert anonymous.json() == {
        "viewer": {"role": "ANONYMOUS", "canApply": False, "myApplicationId": None},
        "total": 2,
        "items": [],
    }
    assert "set-cookie" not in anonymous.headers

    authenticate(client, session_factory, outsider, expired=True)
    expired = client.get(application_path(request.id))
    assert expired.json() == anonymous.json()
    assert "set-cookie" not in expired.headers

    authenticate(client, session_factory, buyer)
    buyer_view = client.get(application_path(request.id)).json()
    assert buyer_view["viewer"] == {
        "role": "BUYER",
        "canApply": False,
        "myApplicationId": None,
    }
    assert [item["id"] for item in buyer_view["items"]] == [item["id"] for item in created]
    assert all(item["chatRoomId"] for item in buyer_view["items"])

    authenticate(client, session_factory, sellers[0])
    applicant = client.get(application_path(request.id)).json()
    assert applicant["viewer"] == {
        "role": "APPLICANT",
        "canApply": False,
        "myApplicationId": created[0]["id"],
    }
    assert applicant["items"] == [created[0]]

    authenticate(client, session_factory, outsider)
    member = client.get(application_path(request.id)).json()
    assert member == {
        "viewer": {"role": "MEMBER", "canApply": True, "myApplicationId": None},
        "total": 2,
        "items": [],
    }


@pytest.mark.parametrize("request_id", [uuid4(), "not-a-uuid"])
def test_application_list_missing_request_is_404(client, request_id):
    assert_error(client.get(application_path(request_id)), 404, "REQUEST_NOT_FOUND")


def test_member_cannot_apply_when_request_is_closed(client, session_factory, market, test_engine):
    _, _, outsider, request = market
    with test_engine.begin() as connection:
        connection.execute(
            update(PurchaseRequest).where(PurchaseRequest.id == request.id).values(status="CLOSED")
        )
    authenticate(client, session_factory, outsider)
    response = client.get(application_path(request.id))
    assert response.json()["viewer"] == {
        "role": "MEMBER",
        "canApply": False,
        "myApplicationId": None,
    }


def test_chat_room_is_visible_only_to_its_buyer_and_seller(
    client, session_factory, market
):
    buyer, sellers, outsider, request = market
    authenticate(client, session_factory, sellers[0])
    created = apply(client, request.id).json()
    room_id = created["chatRoom"]["id"]
    path = f"/api/chat-rooms/{room_id}"

    seller_view = client.get(path)
    assert seller_view.status_code == 200
    assert seller_view.json()["chatRoom"]["myRole"] == "SELLER"

    authenticate(client, session_factory, buyer)
    buyer_view = client.get(path)
    assert buyer_view.status_code == 200
    room = buyer_view.json()["chatRoom"]
    assert room == {
        **room,
        "id": room_id,
        "applicationId": created["application"]["id"],
        "request": {"id": str(request.id), "title": request.title, "status": "OPEN"},
        "buyerNickname": f"감자-{buyer.id.hex[:6].upper()}",
        "sellerNickname": f"감자-{sellers[0].id.hex[:6].upper()}",
        "myRole": "BUYER",
        "application": {
            "offeredPrice": INPUT["offeredPrice"],
            "itemCondition": INPUT["itemCondition"],
            "message": INPUT["message"],
        },
    }
    assert_no_private_values(buyer_view.json(), buyer, sellers[0])

    for forbidden in (sellers[1], outsider):
        authenticate(client, session_factory, forbidden)
        assert_error(client.get(path), 404, "CHAT_ROOM_NOT_FOUND")

    client.cookies.clear()
    assert_error(client.get(path), 401, "UNAUTHENTICATED")
    authenticate(client, session_factory, sellers[0])
    for missing in (uuid4(), "not-a-uuid"):
        assert_error(client.get(f"/api/chat-rooms/{missing}"), 404, "CHAT_ROOM_NOT_FOUND")


def test_two_sellers_receive_distinct_rooms_and_cannot_read_each_others(
    client, session_factory, market
):
    _, sellers, _, request = market
    room_ids = []
    for seller in sellers[:2]:
        authenticate(client, session_factory, seller)
        response = apply(client, request.id)
        assert response.status_code == 201, response.text
        room_ids.append(response.json()["chatRoom"]["id"])
    assert len(set(room_ids)) == 2

    authenticate(client, session_factory, sellers[0])
    assert client.get(f"/api/chat-rooms/{room_ids[0]}").status_code == 200
    assert_error(client.get(f"/api/chat-rooms/{room_ids[1]}"), 404, "CHAT_ROOM_NOT_FOUND")


def test_application_count_and_applications_sort_are_real_aggregates(
    client, session_factory, market, test_engine
):
    buyer, sellers, _, first = market
    second = create_request(session_factory, buyer, title="두 번째 요청")
    third = create_request(session_factory, buyer, title="세 번째 요청")
    for request, seller_count in ((first, 1), (second, 3), (third, 3)):
        for seller in sellers[:seller_count]:
            authenticate(client, session_factory, seller)
            response = apply(client, request.id)
            assert response.status_code == 201, response.text

    now = datetime(2026, 12, 16, tzinfo=UTC)
    with test_engine.begin() as connection:
        connection.execute(
            text("UPDATE purchase_requests SET created_at=:at WHERE id=:id"),
            {"at": now, "id": second.id},
        )
        connection.execute(
            text("UPDATE purchase_requests SET created_at=:at WHERE id=:id"),
            {"at": now + timedelta(seconds=1), "id": third.id},
        )

    client.cookies.clear()
    assert client.get(f"/api/requests/{second.id}").json()["request"]["applicationCount"] == 3
    page = client.get("/api/requests", params={"sort": "applications"})
    assert page.status_code == 200, page.text
    rows = page.json()["items"]
    assert [row["id"] for row in rows[:3]] == [str(third.id), str(second.id), str(first.id)]
    assert [row["applicationCount"] for row in rows[:3]] == [3, 3, 1]


def test_public_responses_do_not_expose_private_ids_or_email(
    client, session_factory, market
):
    buyer, sellers, _, request = market
    authenticate(client, session_factory, sellers[0])
    created = apply(client, request.id)
    authenticate(client, session_factory, buyer)
    listed = client.get(application_path(request.id))
    assert_no_private_values(created.json(), buyer, sellers[0])
    assert_no_private_values(listed.json(), buyer, sellers[0])
