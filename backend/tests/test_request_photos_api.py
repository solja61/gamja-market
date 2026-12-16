from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import event, inspect, text
from sqlalchemy.exc import OperationalError

from app.api import dependencies
from app.main import app

PHOTO_PATH = "/api/request-photos"
REQUEST_PATH = "/api/requests"
ORIGIN = {"Origin": "http://localhost:3000"}
REQUEST_INPUT = {
    "title": "사진 있는 태블릿을 구해요",
    "category": "DIGITAL",
    "specs": ["256GB", "Wi-Fi"],
    "priceMin": 100,
    "priceMax": 200,
    "location": "서울 마포구",
    "description": "깨끗한 제품을 원해요",
}
LEGACY_REQUEST_KEYS = {
    "id",
    "title",
    "category",
    "specs",
    "priceMin",
    "priceMax",
    "location",
    "description",
    "status",
    "buyerNickname",
    "applicationCount",
    "createdAt",
}


@dataclass(frozen=True)
class FakeObject:
    size: int
    content_type: str


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.calls: list[tuple] = []
        self.fail_sign = False
        self.fail_verify = False
        self.fail_delete = False

    def create_signed_upload(self, path: str, content_type: str) -> str:
        self.calls.append(("sign", path, content_type))
        if self.fail_sign:
            from app.core.storage import StorageUnavailable

            raise StorageUnavailable("signing unavailable")
        return "https://project.supabase.co/storage/v1/object/upload/sign/" + path + "?token=x"

    sign_upload = create_signed_upload

    def stat(self, path: str):
        self.calls.append(("stat", path))
        if self.fail_verify:
            from app.core.storage import StorageUnavailable

            raise StorageUnavailable("verification unavailable")
        value = self.objects.get(path)
        return FakeObject(len(value[0]), value[1]) if value else None

    stat_object = stat

    def read_prefix(self, path: str, length: int = 16) -> bytes:
        self.calls.append(("read_prefix", path, length))
        if self.fail_verify:
            from app.core.storage import StorageUnavailable

            raise StorageUnavailable("verification unavailable")
        return self.objects[path][0][:length]

    read_object_prefix = read_prefix

    def delete(self, paths: list[str]) -> None:
        self.calls.append(("delete", tuple(paths)))
        if self.fail_delete:
            from app.core.storage import StorageUnavailable

            raise StorageUnavailable("delete unavailable")
        for path in paths:
            self.objects.pop(path, None)

    delete_objects = delete

    def public_url(self, path: str) -> str:
        return "https://project.supabase.co/storage/v1/object/public/request-photos-dev/" + path


@pytest.fixture
def fake_storage(client):
    assert hasattr(dependencies, "get_storage"), "5단계 Storage 의존성을 구현해야 합니다."
    store = FakeStorage()
    dependency = dependencies.get_storage
    app.dependency_overrides[dependency] = lambda: store
    try:
        yield store
    finally:
        app.dependency_overrides.pop(dependency, None)


@pytest.fixture
def buyer(client):
    return signup(client, "photo-buyer@example.com")


def signup(client, email: str) -> UUID:
    response = client.post(
        "/api/auth/signup",
        headers=ORIGIN,
        json={"email": email, "password": "correct horse battery staple"},
    )
    assert response.status_code == 201, response.text
    return UUID(response.json()["user"]["id"])


def login(client, email: str) -> None:
    response = client.post(
        "/api/auth/login",
        headers=ORIGIN,
        json={"email": email, "password": "correct horse battery staple"},
    )
    assert response.status_code == 200, response.text


def assert_error(response, status: int, code: str, field: str | None = None):
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "no-store"
    assert set(response.json()) == {"error"}
    error = response.json()["error"]
    assert set(error) == {"code", "message", "fields"}
    assert error["code"] == code
    if field is not None:
        assert error["fields"][field]


def rows(test_engine, table: str):
    with test_engine.connect() as connection:
        return connection.execute(text(f"SELECT * FROM {table}")).mappings().all()


def issue_ticket(client, *, content_type="image/webp", size=16):
    response = client.post(
        PHOTO_PATH,
        headers=ORIGIN,
        json={"contentType": content_type, "size": size},
    )
    assert response.status_code == 201, response.text
    return response.json()["photo"]


def object_path(test_engine, photo_id: str) -> str:
    with test_engine.connect() as connection:
        return connection.scalar(
            text("SELECT storage_path FROM request_photos WHERE id=:id"), {"id": UUID(photo_id)}
        )


def upload_valid(store: FakeStorage, path: str, content_type: str, size: int):
    prefixes = {
        "image/jpeg": b"\xff\xd8\xff",
        "image/png": b"\x89PNG\r\n\x1a\n",
        "image/webp": b"RIFF\x00\x00\x00\x00WEBP",
    }
    prefix = prefixes[content_type]
    store.objects[path] = ((prefix + b"x" * size)[:size], content_type)


def test_migration_round_trip_and_single_head(test_engine):
    config = Config("alembic.ini")
    [head] = ScriptDirectory.from_config(config).get_heads()
    revisions = {
        revision.revision for revision in ScriptDirectory.from_config(config).walk_revisions()
    }
    assert "20261216_s5_request_photos" in revisions
    with test_engine.begin() as connection:
        config.attributes["connection"] = connection
        assert inspect(connection).has_table("request_photos")
        assert inspect(connection).has_table("purchase_requests")
        command.downgrade(config, "20261214_0002")
        assert not inspect(connection).has_table("request_photos")
        assert inspect(connection).has_table("purchase_requests")
        command.upgrade(config, "head")
        assert inspect(connection).has_table("request_photos")


def test_ticket_success_persists_pending_row_without_exposing_buyer_id(
    client, buyer, fake_storage, test_engine
):
    photo = issue_ticket(client)
    photo_id = UUID(photo["id"])
    assert photo_id.version == 4
    assert photo["uploadUrl"].startswith("https://project.supabase.co/")
    assert photo["uploadHeaders"] == {"Content-Type": "image/webp", "x-upsert": "false"}
    assert datetime.fromisoformat(photo["expiresAt"]).tzinfo is not None

    [row] = rows(test_engine, "request_photos")
    assert row["id"] == photo_id
    assert row["uploader_id"] == buyer
    assert row["status"] == "PENDING"
    assert row["storage_path"] == f"requests/{photo_id}.webp"
    assert str(buyer) not in row["storage_path"]
    assert fake_storage.calls == [("sign", row["storage_path"], "image/webp")]


@pytest.mark.parametrize(
    ("headers", "expected"),
    [({}, 403), ({"Origin": "https://attacker.invalid"}, 403), (ORIGIN, 401)],
)
def test_ticket_checks_origin_and_session_before_storage(
    client, fake_storage, test_engine, headers, expected
):
    response = client.post(
        PHOTO_PATH, headers=headers, json={"contentType": "image/webp", "size": 1}
    )
    assert response.status_code == expected
    assert rows(test_engine, "request_photos") == []
    assert fake_storage.calls == []


@pytest.mark.parametrize(
    ("payload", "field", "valid"),
    [
        ({"contentType": "image/jpeg", "size": 1}, None, True),
        ({"contentType": "image/png", "size": 5_242_880}, None, True),
        ({"contentType": "image/webp", "size": 0}, "size", False),
        ({"contentType": "image/webp", "size": 5_242_881}, "size", False),
        ({"contentType": "image/webp", "size": 1.0}, "size", False),
        ({"contentType": "image/webp", "size": "1"}, "size", False),
        ({"contentType": "image/webp", "size": True}, "size", False),
        ({"contentType": "image/gif", "size": 1}, "contentType", False),
        ({"contentType": "image/svg+xml", "size": 1}, "contentType", False),
        ({"contentType": "IMAGE/WEBP", "size": 1}, "contentType", False),
        ({"contentType": None, "size": 1}, "contentType", False),
        ({"contentType": "image/webp", "size": 1, "extra": True}, "_form", False),
    ],
)
def test_ticket_validation_boundaries(
    client, buyer, fake_storage, test_engine, payload, field, valid
):
    response = client.post(PHOTO_PATH, headers=ORIGIN, json=payload)
    if valid:
        assert response.status_code == 201, response.text
    else:
        assert_error(response, 422, "VALIDATION_ERROR", field)
        assert rows(test_engine, "request_photos") == []
        assert fake_storage.calls == []


@pytest.mark.parametrize(
    ("content_type", "body", "status", "code"),
    [
        ("text/plain", b"{}", 415, "UNSUPPORTED_MEDIA_TYPE"),
        ("application/json", b"{", 400, "INVALID_JSON"),
        ("application/json", b"x" * 8193, 413, "REQUEST_TOO_LARGE"),
    ],
)
def test_ticket_body_contract(client, buyer, fake_storage, content_type, body, status, code):
    response = client.post(
        PHOTO_PATH,
        headers={**ORIGIN, "Content-Type": content_type},
        content=body,
    )
    assert_error(response, status, code)
    assert fake_storage.calls == []


def test_signing_failure_compensates_pending_row(client, buyer, fake_storage, test_engine):
    fake_storage.fail_sign = True
    response = client.post(
        PHOTO_PATH, headers=ORIGIN, json={"contentType": "image/webp", "size": 16}
    )
    assert_error(response, 503, "STORAGE_UNAVAILABLE")
    assert rows(test_engine, "request_photos") == []
    assert "token=" not in response.text


def test_storage_unavailable_blocks_tickets_but_not_photo_less_requests(
    client, buyer, fake_storage, test_engine
):
    dependency = dependencies.get_storage
    app.dependency_overrides[dependency] = lambda: None
    ticket = client.post(
        PHOTO_PATH, headers=ORIGIN, json={"contentType": "image/webp", "size": 16}
    )
    assert_error(ticket, 503, "STORAGE_UNAVAILABLE")
    assert rows(test_engine, "request_photos") == []
    created = client.post(REQUEST_PATH, headers=ORIGIN, json=REQUEST_INPUT)
    assert created.status_code == 201, created.text
    assert set(created.json()["request"]) == LEGACY_REQUEST_KEYS


def test_ticket_limit_is_per_user_and_excludes_tickets_older_than_24_hours(
    client, buyer, fake_storage, test_engine
):
    for _ in range(30):
        issue_ticket(client, size=1)
    limited = client.post(
        PHOTO_PATH, headers=ORIGIN, json={"contentType": "image/webp", "size": 1}
    )
    assert_error(limited, 429, "RATE_LIMITED")
    assert limited.headers["retry-after"].isdigit()

    client.cookies.clear()
    signup(client, "other-photo-buyer@example.com")
    assert client.post(
        PHOTO_PATH, headers=ORIGIN, json={"contentType": "image/webp", "size": 1}
    ).status_code == 201

    with test_engine.begin() as connection:
        oldest_id = connection.scalar(
            text(
                "SELECT id FROM request_photos WHERE uploader_id=:buyer "
                "ORDER BY created_at LIMIT 1"
            ),
            {"buyer": buyer},
        )
        connection.execute(
            text("UPDATE request_photos SET created_at=:old WHERE id=:id"),
            {"old": datetime.now(UTC) - timedelta(hours=25), "id": oldest_id},
        )
    client.cookies.clear()
    login(client, "photo-buyer@example.com")
    assert client.post(
        PHOTO_PATH, headers=ORIGIN, json={"contentType": "image/webp", "size": 1}
    ).status_code == 201


def test_request_with_two_photos_attaches_in_order_and_round_trips_every_response(
    client, buyer, fake_storage, test_engine
):
    tickets = [issue_ticket(client, content_type=kind) for kind in ("image/webp", "image/png")]
    for ticket, kind in zip(tickets, ("image/webp", "image/png"), strict=True):
        upload_valid(fake_storage, object_path(test_engine, ticket["id"]), kind, 16)

    response = client.post(
        REQUEST_PATH,
        headers=ORIGIN,
        json={**REQUEST_INPUT, "photoIds": [ticket["id"] for ticket in tickets]},
    )
    assert response.status_code == 201, response.text
    created = response.json()["request"]
    assert created["imageUrl"] == created["photos"][0]["url"]
    assert [photo["id"] for photo in created["photos"]] == [ticket["id"] for ticket in tickets]
    assert client.get(response.headers["location"]).json()["request"] == created
    assert client.get(REQUEST_PATH).json()["items"] == [created]

    attached = rows(test_engine, "request_photos")
    assert [(row["status"], row["position"]) for row in attached] == [
        ("ATTACHED", 0),
        ("ATTACHED", 1),
    ]
    assert all(row["request_id"] == UUID(created["id"]) and row["attached_at"] for row in attached)


@pytest.mark.parametrize("photo_ids", [None, []])
def test_photo_less_request_preserves_stage_three_json_and_skips_storage(
    client, buyer, fake_storage, photo_ids
):
    body = dict(REQUEST_INPUT)
    if photo_ids is not None:
        body["photoIds"] = photo_ids
    response = client.post(REQUEST_PATH, headers=ORIGIN, json=body)
    assert response.status_code == 201, response.text
    assert set(response.json()["request"]) == LEGACY_REQUEST_KEYS
    assert fake_storage.calls == []


@pytest.mark.parametrize(
    "photo_ids",
    [
        None,
        [str(uuid4())] * 6,
        [str(uuid4()), "not-a-uuid"],
        [str(uuid4()), 123],
        lambda: (lambda value: [str(value), str(value)])(uuid4()),
    ],
)
def test_photo_ids_shape_is_rejected_without_creating_request(
    client, buyer, fake_storage, test_engine, photo_ids
):
    value = photo_ids() if callable(photo_ids) else photo_ids
    response = client.post(REQUEST_PATH, headers=ORIGIN, json={**REQUEST_INPUT, "photoIds": value})
    assert_error(response, 422, "VALIDATION_ERROR", "photoIds")
    assert rows(test_engine, "purchase_requests") == []
    assert fake_storage.calls == []


def test_missing_expired_and_already_attached_photos_share_safe_indexed_errors(
    client, buyer, fake_storage, test_engine
):
    missing = str(uuid4())
    response = client.post(
        REQUEST_PATH, headers=ORIGIN, json={**REQUEST_INPUT, "photoIds": [missing]}
    )
    assert_error(response, 422, "VALIDATION_ERROR", "photoIds.0")
    assert "찾을 수 없" in response.json()["error"]["fields"]["photoIds.0"][0]

    ticket = issue_ticket(client)
    path = object_path(test_engine, ticket["id"])
    upload_valid(fake_storage, path, "image/webp", 16)
    with test_engine.begin() as connection:
        connection.execute(
            text("UPDATE request_photos SET expires_at=:expired WHERE id=:id"),
            {"expired": datetime.now(UTC) - timedelta(seconds=1), "id": UUID(ticket["id"])},
        )
    expired = client.post(
        REQUEST_PATH, headers=ORIGIN, json={**REQUEST_INPUT, "photoIds": [ticket["id"]]}
    )
    assert_error(expired, 422, "VALIDATION_ERROR", "photoIds.0")
    assert rows(test_engine, "purchase_requests") == []


def test_photo_owned_by_another_member_is_not_disclosed_or_attached(
    client, buyer, fake_storage, test_engine
):
    ticket = issue_ticket(client)
    upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
    client.cookies.clear()
    signup(client, "second-buyer@example.com")
    response = client.post(
        REQUEST_PATH, headers=ORIGIN, json={**REQUEST_INPUT, "photoIds": [ticket["id"]]}
    )
    assert_error(response, 422, "VALIDATION_ERROR", "photoIds.0")
    message = response.json()["error"]["fields"]["photoIds.0"][0]
    assert "찾을 수 없" in message
    assert str(buyer) not in response.text
    assert rows(test_engine, "purchase_requests") == []
    assert rows(test_engine, "request_photos")[0]["status"] == "PENDING"


@pytest.mark.parametrize(
    ("stored", "declared", "expected_fragment"),
    [
        (None, "image/webp", "끝나지"),
        ((b"RIFF0000WEBP" + b"x" * 10, "image/png"), "image/webp", "확인"),
        ((b"\xff\xd8\xff" + b"x" * 13, "image/png"), "image/png", "확인"),
        ((b"plain text data", "image/webp"), "image/webp", "확인"),
    ],
)
def test_storage_object_validation_keeps_request_atomic(
    client, buyer, fake_storage, test_engine, stored, declared, expected_fragment
):
    ticket = issue_ticket(client, content_type=declared)
    path = object_path(test_engine, ticket["id"])
    if stored is not None:
        fake_storage.objects[path] = stored
    response = client.post(
        REQUEST_PATH, headers=ORIGIN, json={**REQUEST_INPUT, "photoIds": [ticket["id"]]}
    )
    assert_error(response, 422, "VALIDATION_ERROR", "photoIds.0")
    assert expected_fragment in response.json()["error"]["fields"]["photoIds.0"][0]
    assert rows(test_engine, "purchase_requests") == []
    assert rows(test_engine, "request_photos")[0]["status"] == "PENDING"


def test_storage_outage_preserves_pending_photo_for_same_id_retry(
    client, buyer, fake_storage, test_engine
):
    ticket = issue_ticket(client)
    upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
    payload = {**REQUEST_INPUT, "photoIds": [ticket["id"]]}
    fake_storage.fail_verify = True
    failed = client.post(REQUEST_PATH, headers=ORIGIN, json=payload)
    assert_error(failed, 503, "STORAGE_UNAVAILABLE")
    assert rows(test_engine, "purchase_requests") == []
    assert rows(test_engine, "request_photos")[0]["status"] == "PENDING"
    fake_storage.fail_verify = False
    assert client.post(REQUEST_PATH, headers=ORIGIN, json=payload).status_code == 201


def test_commit_failure_rolls_back_photo_and_allows_retry(
    client, buyer, fake_storage, test_engine
):
    ticket = issue_ticket(client)
    upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
    payload = {**REQUEST_INPUT, "photoIds": [ticket["id"]]}

    def fail_commit(_connection):
        raise OperationalError(None, {}, RuntimeError("private commit details"))

    event.listen(test_engine, "commit", fail_commit)
    try:
        failed = client.post(REQUEST_PATH, headers=ORIGIN, json=payload)
    finally:
        event.remove(test_engine, "commit", fail_commit)
    assert_error(failed, 503, "SERVICE_UNAVAILABLE")
    assert rows(test_engine, "purchase_requests") == []
    assert rows(test_engine, "request_photos")[0]["status"] == "PENDING"
    assert client.post(REQUEST_PATH, headers=ORIGIN, json=payload).status_code == 201


def test_second_submission_cannot_reuse_an_attached_photo(
    client, buyer, fake_storage, test_engine
):
    ticket = issue_ticket(client)
    upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
    payload = {**REQUEST_INPUT, "photoIds": [ticket["id"]]}
    assert client.post(REQUEST_PATH, headers=ORIGIN, json=payload).status_code == 201
    second = client.post(REQUEST_PATH, headers=ORIGIN, json=payload)
    assert_error(second, 422, "VALIDATION_ERROR", "photoIds.0")
    assert len(rows(test_engine, "purchase_requests")) == 1


def test_maximum_existing_body_plus_five_photo_ids_stays_under_limit(
    client, buyer, fake_storage, test_engine
):
    tickets = []
    for _ in range(5):
        ticket = issue_ticket(client)
        upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
        tickets.append(ticket["id"])
    response = client.post(
        REQUEST_PATH,
        headers=ORIGIN,
        json={
            **REQUEST_INPUT,
            "title": "가" * 50,
            "description": "가" * 1000,
            "location": "가" * 50,
            "specs": [str(index) + "가" * 49 for index in range(10)],
            "photoIds": tickets,
        },
    )
    assert response.status_code == 201, response.text


def test_photo_list_query_count_does_not_scale_with_photo_count(
    client, buyer, fake_storage, test_engine
):
    for index in range(3):
        ticket = issue_ticket(client)
        upload_valid(fake_storage, object_path(test_engine, ticket["id"]), "image/webp", 16)
        response = client.post(
            REQUEST_PATH,
            headers=ORIGIN,
            json={**REQUEST_INPUT, "title": f"사진 요청 {index}", "photoIds": [ticket["id"]]},
        )
        assert response.status_code == 201

    statements = []

    def count_sql(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement.lower())

    event.listen(test_engine, "before_cursor_execute", count_sql)
    try:
        assert client.get(REQUEST_PATH).status_code == 200
    finally:
        event.remove(test_engine, "before_cursor_execute", count_sql)
    photo_queries = [
        sql
        for sql in statements
        if "request_photos" in sql and sql.lstrip().startswith("select")
    ]
    assert len(photo_queries) == 1
