import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import event, inspect, text, update
from sqlalchemy.exc import OperationalError

from app.core.config import get_settings
from app.db.models import Session as UserSession

PATH = "/api/requests"
ORIGIN = {"Origin": "http://localhost:3000"}
INPUT = {
    "title": "Used tablet",
    "category": "DIGITAL",
    "specs": ["256GB", "Wi-Fi"],
    "priceMin": 100,
    "priceMax": 200,
    "location": "서울 마포구",
    "description": "For reading",
}


def register(client, **changes):
    return client.post(PATH, headers=ORIGIN, json={**INPUT, **changes})


@pytest.fixture
def buyer(client):
    response = client.post(
        "/api/auth/signup",
        headers=ORIGIN,
        json={"email": "buyer@example.com", "password": "correct horse battery staple"},
    )
    assert response.status_code == 201
    return UUID(response.json()["user"]["id"])


def assert_error(response, status, code, field=None):
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "no-store"
    assert set(response.json()) == {"error"}
    error = response.json()["error"]
    assert set(error) == {"code", "message", "fields"}
    assert error["code"] == code
    assert isinstance(error["message"], str) and error["message"]
    assert isinstance(error["fields"], dict)
    if field:
        assert error["fields"][field]
        assert all(isinstance(message, str) for message in error["fields"][field])


def stored_requests(test_engine):
    with test_engine.connect() as connection:
        return connection.execute(text("SELECT * FROM purchase_requests")).mappings().all()


def test_migration_round_trip(test_engine):
    with test_engine.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        [head] = ScriptDirectory.from_config(config).get_heads()
        assert connection.scalar(text("SELECT version_num FROM alembic_version")) == head
        assert inspect(connection).has_table("alembic_version")
        assert inspect(connection).has_table("purchase_requests")
        command.downgrade(config, "20261213_0001")
        assert not inspect(connection).has_table("purchase_requests")
        assert inspect(connection).has_table("users")
        command.upgrade(config, "head")
        assert inspect(connection).has_table("purchase_requests")


def test_create_persists_normalized_request_and_exposes_only_public_fields(
    client, buyer, test_engine
):
    response = register(
        client,
        title="  Used tablet ",
        location=" 서울 마포구 ",
        specs=[" 256GB ", " Wi-Fi "],
        description="  For\treading\nindoors  ",
    )
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    request = response.json()["request"]
    request_id = UUID(request["id"])
    assert request_id.version == 4
    assert response.headers["location"] == f"{PATH}/{request_id}"
    assert request["createdAt"].endswith("Z")
    created_at = datetime.fromisoformat(request["createdAt"])
    assert response.json() == {
        "request": {
            **INPUT,
            "description": "For\treading\nindoors",
            "id": str(request_id),
            "status": "OPEN",
            "buyerNickname": f"감자-{buyer.hex[:6].upper()}",
            "applicationCount": 0,
            "createdAt": request["createdAt"],
        },
    }
    [row] = stored_requests(test_engine)
    assert (row["id"], row["buyer_id"], row["status"]) == (request_id, buyer, "OPEN")
    assert (row["title"], row["location"], row["description"], row["specs"]) == (
        request["title"],
        request["location"],
        request["description"],
        request["specs"],
    )
    assert row["created_at"] == created_at

    client.cookies.clear()
    detail = client.get(response.headers["location"])
    assert detail.status_code == 200
    assert detail.headers["cache-control"] == "no-store"
    assert detail.json() == response.json()
    assert client.get(PATH).json() == {"items": [request], "total": 1, "limit": 20, "offset": 0}


def test_minimum_and_maximum_valid_inputs_and_optional_defaults(client, buyer, test_engine):
    required = {key: value for key, value in INPUT.items() if key not in {"specs", "description"}}
    minimum = client.post(
        PATH, headers=ORIGIN, json={**required, "title": "🥔🥔", "priceMin": 0, "priceMax": 0}
    )
    assert minimum.status_code == 201, minimum.text
    request = minimum.json()["request"]
    assert (request["specs"], request["description"], request["priceMin"], request["priceMax"]) == (
        [],
        "",
        0,
        0,
    )
    maximum = register(
        client,
        title="🥔" * 50,
        priceMin=1_000_000_000,
        priceMax=1_000_000_000,
        description="가" * 1000,
        location="가" * 50,
        specs=[str(index) + "가" * 49 for index in range(10)],
    )
    assert maximum.status_code == 201, maximum.text
    assert len(stored_requests(test_engine)) == 2


@pytest.mark.parametrize("origin", [{}, {"Origin": "https://other.invalid"}])
def test_origin_checked_before_auth_and_body(client, test_engine, origin):
    response = client.post(
        PATH,
        headers={**origin, "Content-Type": "text/plain"},
        content=b"x" * 8193,
    )
    assert_error(response, 403, "ORIGIN_NOT_ALLOWED")
    assert stored_requests(test_engine) == []


@pytest.mark.parametrize("session", ["missing", "tampered", "expired", "logged_out"])
def test_invalid_session_checked_before_body(client, request, test_engine, session):
    cookie_name = get_settings().session_cookie_name
    if session != "missing":
        request.getfixturevalue("buyer")
        token = client.cookies.get(cookie_name)
        assert token
        if session == "tampered":
            client.cookies.clear()
            client.cookies.set(cookie_name, token + "tampered")
        elif session == "expired":
            with test_engine.begin() as connection:
                connection.execute(
                    update(UserSession).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
                )
        else:
            assert client.post("/api/auth/logout", headers=ORIGIN).status_code == 204
            client.cookies.set(cookie_name, token)
    response = client.post(
        PATH,
        headers={**ORIGIN, "Content-Type": "text/plain"},
        content=b"x" * 8193,
    )
    assert_error(response, 401, "UNAUTHENTICATED")
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f'{cookie_name}=""')
    assert "Max-Age=0" in cookie
    assert stored_requests(test_engine) == []


@pytest.mark.parametrize(
    ("media_type", "body", "status", "code", "field"),
    [
        ("text/plain", b"{}", 415, "UNSUPPORTED_MEDIA_TYPE", None),
        ("text/plain", b"x" * 8193, 415, "UNSUPPORTED_MEDIA_TYPE", None),
        ("application/json", b"x" * 8193, 413, "REQUEST_TOO_LARGE", None),
        ("application/json", b"{", 400, "INVALID_JSON", None),
        ("application/json", b"[]", 422, "VALIDATION_ERROR", "_form"),
        ("application/json", b'"text"', 422, "VALIDATION_ERROR", "_form"),
        ("application/json", b"null", 422, "VALIDATION_ERROR", "_form"),
    ],
)
def test_body_format(client, buyer, test_engine, media_type, body, status, code, field):
    response = client.post(PATH, content=body, headers={**ORIGIN, "Content-Type": media_type})
    assert_error(response, status, code, field)
    assert stored_requests(test_engine) == []


def test_json_body_at_exact_size_limit_is_accepted(client, buyer, test_engine):
    body = json.dumps(INPUT, ensure_ascii=False).encode()
    response = client.post(
        PATH,
        content=body.ljust(8192),
        headers={**ORIGIN, "Content-Type": "application/json"},
    )
    assert response.status_code == 201, response.text
    assert len(stored_requests(test_engine)) == 1


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"title": "🥔"}, "title"),
        ({"title": "🥔" * 51}, "title"),
        ({"title": "unused\x00input"}, "title"),
        ({"priceMin": -1}, "priceMin"),
        ({"priceMax": 1_000_000_001}, "priceMax"),
        ({"priceMin": 201}, "priceMax"),
        ({"priceMin": 1.0}, "priceMin"),
        ({"priceMax": "200"}, "priceMax"),
        ({"priceMax": True}, "priceMax"),
        ({"specs": [str(index) for index in range(11)]}, "specs"),
        ({"specs": ["🥔" * 51]}, "specs"),
        ({"specs": [" "]}, "specs"),
        ({"specs": ["Wi-Fi", " Wi-Fi "]}, "specs"),
        ({"specs": ["Wi\x00Fi"]}, "specs"),
        ({"location": "  "}, "location"),
        ({"location": "가" * 51}, "location"),
        ({"location": "서울\x00마포구"}, "location"),
        ({"description": "가" * 1001}, "description"),
        ({"description": "unused\x00input"}, "description"),
        ({"category": "UNKNOWN"}, "category"),
        ({"specs": None}, "specs"),
        ({"description": None}, "description"),
        ({"title": None}, "title"),
    ],
)
def test_invalid_input_does_not_persist(client, buyer, test_engine, changes, field):
    response = register(client, **changes)
    assert_error(response, 422, "VALIDATION_ERROR", field)
    assert "unused" not in response.text
    assert stored_requests(test_engine) == []


@pytest.mark.parametrize("field", ["status", "buyerId", "applicationCount", "imageUrl"])
def test_server_owned_and_unspecified_fields_are_rejected(client, buyer, test_engine, field):
    response = register(client, **{field: "unexpected"})
    assert_error(response, 422, "VALIDATION_ERROR")
    fields = response.json()["error"]["fields"]
    assert fields.get("_form") or fields.get(field)
    assert stored_requests(test_engine) == []


def test_missing_required_fields_are_reported_in_camel_case(client, buyer, test_engine):
    response = client.post(PATH, headers=ORIGIN, json={})
    assert_error(response, 422, "VALIDATION_ERROR")
    assert set(response.json()["error"]["fields"]) == {
        "title",
        "category",
        "priceMin",
        "priceMax",
        "location",
    }
    assert stored_requests(test_engine) == []


@pytest.mark.parametrize("request_id", [str(uuid4()), "abc"])
def test_missing_detail(client, request_id):
    assert_error(client.get(f"{PATH}/{request_id}"), 404, "REQUEST_NOT_FOUND")


def test_empty_list(client):
    response = client.get(PATH)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"items": [], "total": 0, "limit": 20, "offset": 0}


@pytest.fixture
def catalog(buyer, client, test_engine):
    samples = [
        {"title": "Tablet 50%", "category": "DIGITAL", "priceMin": 190, "priceMax": 300},
        {
            "title": "Chair_A",
            "category": "FURNITURE",
            "description": "for TABLET",
            "priceMin": 0,
            "priceMax": 300,
        },
        {"title": r"Tablet\Case", "category": "DIGITAL", "priceMin": 100, "priceMax": 100},
        {"title": "Shelf", "category": "FURNITURE", "priceMin": 10, "priceMax": 100},
    ]
    fixed_date = datetime(2026, 12, 14, tzinfo=UTC)
    ids = []
    for index, sample in enumerate(samples):
        response = register(client, **sample)
        assert response.status_code == 201, response.text
        request_id = UUID(response.json()["request"]["id"])
        ids.append(str(request_id))
        with test_engine.begin() as connection:
            connection.execute(
                text("UPDATE purchase_requests SET status=:status, created_at=:time WHERE id=:id"),
                {
                    "status": ["OPEN", "MATCHED", "OPEN", "CLOSED"][index],
                    "time": fixed_date + timedelta(seconds=[0, 2, 1, 1][index]),
                    "id": request_id,
                },
            )
    client.cookies.clear()
    return ids


def list_page(client, **params):
    response = client.get(PATH, params=params)
    assert response.status_code == 200, response.text
    page = response.json()
    return [row["id"] for row in page["items"]], page["total"], page["limit"], page["offset"]


def test_filters_and_totals(client, catalog):
    tablet, chair, case, shelf = catalog
    for params, expected in [
        ({"q": "  tAbLeT  "}, {tablet, chair, case}),
        ({"q": "%"}, {tablet}),
        ({"q": "_"}, {chair}),
        ({"q": "\\"}, {case}),
        ({"category": "FURNITURE"}, {chair, shelf}),
        ({"status": "MATCHED"}, {chair}),
        ({"q": "tablet", "category": "DIGITAL", "status": "OPEN"}, {tablet, case}),
        ({"q": "tablet", "category": "DIGITAL", "status": "CLOSED"}, set()),
    ]:
        ids, total, _, _ = list_page(client, **params)
        assert set(ids) == expected
        assert len(ids) == total == len(expected)
    assert list_page(client, q="tablet", limit=1)[1:] == (3, 1, 0)


def test_order_and_pagination_are_deterministic(client, catalog):
    tablet, chair, *_ = catalog
    expensive = [chair, tablet]
    cheap = sorted(catalog[2:], reverse=True)
    latest = [chair, *cheap, tablet]
    for sort, expected in [
        ("latest", latest),
        ("price-desc", expensive + cheap),
        ("price-asc", cheap + expensive),
        ("applications", latest),
    ]:
        assert list_page(client, sort=sort)[0] == expected
    assert list_page(client, limit=50) == (latest, 4, 50, 0)
    assert list_page(client, offset=10_000) == ([], 4, 20, 10_000)
    pages = []
    for offset in range(4):
        ids, total, limit, actual_offset = list_page(client, limit=1, offset=offset)
        assert (total, limit, actual_offset) == (4, 1, offset)
        pages.extend(ids)
    assert pages == latest


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("limit", 0),
        ("limit", 51),
        ("limit", "1.5"),
        ("offset", -1),
        ("offset", 10001),
        ("sort", "oldest"),
        ("category", "UNKNOWN"),
        ("status", "UNKNOWN"),
        ("q", "🥔" * 51),
    ],
)
def test_invalid_list_query(client, field, value):
    assert_error(
        client.get(PATH, params={field: value}),
        422,
        "VALIDATION_ERROR",
        field,
    )


def test_repository_database_failure_is_sanitized(client, test_engine):
    def fail_query(*_args):
        raise OperationalError(
            "SELECT private_column", {}, RuntimeError("private connection details")
        )

    event.listen(test_engine, "before_cursor_execute", fail_query)
    try:
        response = client.get(PATH)
    finally:
        event.remove(test_engine, "before_cursor_execute", fail_query)
    assert_error(response, 503, "SERVICE_UNAVAILABLE")
    assert "private" not in response.text
    assert "Traceback" not in response.text


def test_failed_commit_returns_503_without_persisting_request(client, buyer, test_engine):
    def fail_commit(_connection):
        raise OperationalError(None, {}, RuntimeError("private commit details"))

    event.listen(test_engine, "commit", fail_commit)
    try:
        response = register(client)
    finally:
        event.remove(test_engine, "commit", fail_commit)
    assert_error(response, 503, "SERVICE_UNAVAILABLE")
    assert "private" not in response.text
    assert stored_requests(test_engine) == []
