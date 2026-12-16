from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from uuid import uuid4

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from app.core.errors import AppError
from app.db.models import PurchaseRequest, User

PASSWORD_HASH = "$argon2id$v=19$m=65536,t=3,p=4$placeholder$placeholder"


def create_user(session_factory, index: int) -> User:
    with session_factory() as db:
        user = User(
            email_normalized=f"concurrent-{index}-{uuid4().hex}@example.com",
            password_hash=PASSWORD_HASH,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        db.expunge(user)
        return user


def create_request(session_factory, buyer: User) -> PurchaseRequest:
    with session_factory() as db:
        request = PurchaseRequest(
            buyer_id=buyer.id,
            title="동시 지원 테스트",
            category="DIGITAL",
            description="",
            specs=[],
            price_min=100,
            price_max=200,
            location="서울",
            status="OPEN",
        )
        db.add(request)
        db.commit()
        db.refresh(request)
        db.expunge(request)
        return request


def service_apply(db, request_id, seller):
    # Imported lazily so RED collection can still describe the missing production surface.
    from app.schemas.applications import SellerApplicationCreate
    from app.services.applications import create

    return create(
        db,
        request_id=request_id,
        seller=seller,
        payload=SellerApplicationCreate(
            offered_price=150,
            item_condition="미개봉",
            message="동시 지원",
        ),
    )


def attempt(session_factory, request_id, seller_id, barrier: Barrier | None = None):
    with session_factory() as db:
        db.execute(text("SET LOCAL statement_timeout = '10s'"))
        seller = db.get(User, seller_id)
        assert seller is not None
        if barrier is not None:
            barrier.wait(timeout=10)
        try:
            result = service_apply(db, request_id, seller)
            application = getattr(result, "application", result)
            application_id = getattr(application, "id", None)
            chat_room = getattr(result, "chat_room", None)
            chat_room_id = getattr(chat_room, "id", None)
            return "created", application_id, chat_room_id
        except AppError as error:
            return error.code, None, None


def counts(test_engine):
    with test_engine.connect() as connection:
        return (
            connection.scalar(text("SELECT count(*) FROM seller_applications")),
            connection.scalar(text("SELECT count(*) FROM chat_rooms")),
        )


def assert_room_application_integrity(test_engine, expected_count: int):
    with test_engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT a.id AS application_id, a.seller_id AS application_seller, "
                "r.id AS room_id, r.seller_id AS room_seller "
                "FROM seller_applications a JOIN chat_rooms r ON r.application_id = a.id"
            )
        ).mappings()
        rows = list(rows)
    assert len(rows) == expected_count
    assert len({row["room_id"] for row in rows}) == expected_count
    assert all(row["application_seller"] == row["room_seller"] for row in rows)


def test_n_sellers_apply_concurrently(session_factory, test_engine):
    buyer = create_user(session_factory, 100)
    sellers = [create_user(session_factory, index) for index in range(10)]
    request = create_request(session_factory, buyer)
    barrier = Barrier(len(sellers))

    with ThreadPoolExecutor(max_workers=len(sellers)) as pool:
        futures = [
            pool.submit(attempt, session_factory, request.id, seller.id, barrier)
            for seller in sellers
        ]
        results = [future.result(timeout=15) for future in futures]

    assert [result[0] for result in results] == ["created"] * 10
    assert counts(test_engine) == (10, 10)
    assert_room_application_integrity(test_engine, 10)
    with test_engine.connect() as connection:
        assert connection.scalar(
            text(
                "SELECT count(*) FROM seller_applications WHERE request_id=:request_id"
            ),
            {"request_id": request.id},
        ) == 10


def test_same_seller_concurrent_duplicates(session_factory, test_engine):
    buyer = create_user(session_factory, 100)
    seller = create_user(session_factory, 0)
    request = create_request(session_factory, buyer)
    barrier = Barrier(5)

    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = [
            pool.submit(attempt, session_factory, request.id, seller.id, barrier)
            for _ in range(5)
        ]
        results = [future.result(timeout=15)[0] for future in futures]

    assert results.count("created") == 1
    assert results.count("ALREADY_APPLIED") == 4
    assert counts(test_engine) == (1, 1)


def test_concurrent_applies_do_not_block_each_other(session_factory, test_engine):
    buyer = create_user(session_factory, 100)
    first_seller = create_user(session_factory, 1)
    second_seller = create_user(session_factory, 2)
    request = create_request(session_factory, buyer)
    first_inserted = Event()
    release_first = Event()

    def hold_after_application_insert(conn, _cursor, statement, _params, _context, _many):
        if conn.info.get("hold_first_application") and statement.lstrip().upper().startswith(
            "INSERT INTO SELLER_APPLICATIONS"
        ):
            first_inserted.set()
            assert release_first.wait(timeout=10), "timed out waiting to release first application"

    event.listen(test_engine, "after_cursor_execute", hold_after_application_insert)

    def held_attempt():
        with session_factory() as db:
            db.connection().info["hold_first_application"] = True
            try:
                seller = db.get(User, first_seller.id)
                assert seller is not None
                service_apply(db, request.id, seller)
                return "created"
            finally:
                db.connection().info.pop("hold_first_application", None)

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            held = pool.submit(held_attempt)
            assert first_inserted.wait(timeout=10)
            independent = pool.submit(attempt, session_factory, request.id, second_seller.id)
            assert independent.result(timeout=3)[0] == "created"
            release_first.set()
            assert held.result(timeout=10) == "created"
    finally:
        release_first.set()
        event.remove(test_engine, "after_cursor_execute", hold_after_application_insert)

    assert counts(test_engine) == (2, 2)


def test_status_change_waits_for_inflight_apply(session_factory, test_engine):
    buyer = create_user(session_factory, 100)
    first_seller = create_user(session_factory, 1)
    late_seller = create_user(session_factory, 2)
    request = create_request(session_factory, buyer)
    share_lock_acquired = Event()
    release_application = Event()

    def hold_after_share_lock(conn, _cursor, statement, _params, _context, _many):
        normalized = " ".join(statement.upper().split())
        if (
            conn.info.get("hold_share_lock")
            and "PURCHASE_REQUESTS" in normalized
            and "FOR SHARE" in normalized
        ):
            share_lock_acquired.set()
            assert release_application.wait(timeout=10), "timed out waiting to release FOR SHARE"

    event.listen(test_engine, "after_cursor_execute", hold_after_share_lock)

    def held_apply():
        with session_factory() as db:
            db.connection().info["hold_share_lock"] = True
            try:
                seller = db.get(User, first_seller.id)
                assert seller is not None
                service_apply(db, request.id, seller)
                return "created"
            finally:
                db.connection().info.pop("hold_share_lock", None)

    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(held_apply)
            assert share_lock_acquired.wait(timeout=10)
            with session_factory() as db:
                db.execute(text("SET LOCAL lock_timeout = '250ms'"))
                with pytest.raises(OperationalError):
                    db.execute(
                        text("UPDATE purchase_requests SET status='CLOSED' WHERE id=:id"),
                        {"id": request.id},
                    )
                    db.commit()
                db.rollback()
            release_application.set()
            assert future.result(timeout=10) == "created"
    finally:
        release_application.set()
        event.remove(test_engine, "after_cursor_execute", hold_after_share_lock)

    with session_factory() as db:
        db.execute(
            text("UPDATE purchase_requests SET status='CLOSED' WHERE id=:id"),
            {"id": request.id},
        )
        db.commit()
    assert attempt(session_factory, request.id, late_seller.id)[0] == "REQUEST_NOT_OPEN"
    assert counts(test_engine) == (1, 1)


def test_chat_room_failure_rolls_back_application(session_factory, test_engine):
    buyer = create_user(session_factory, 100)
    seller = create_user(session_factory, 1)
    request = create_request(session_factory, buyer)

    def fail_room_insert(_conn, _cursor, statement, _params, _context, _many):
        if statement.lstrip().upper().startswith("INSERT INTO CHAT_ROOMS"):
            raise SQLAlchemyError("forced chat-room insert failure")

    event.listen(test_engine, "before_cursor_execute", fail_room_insert)
    try:
        assert attempt(session_factory, request.id, seller.id)[0] == "SERVICE_UNAVAILABLE"
    finally:
        event.remove(test_engine, "before_cursor_execute", fail_room_insert)

    assert counts(test_engine) == (0, 0)
    assert attempt(session_factory, request.id, seller.id)[0] == "created"
    assert counts(test_engine) == (1, 1)


class ForcedDeadlock(Exception):
    sqlstate = "40P01"
    pgcode = "40P01"


def deadlock_error(statement, params):
    return OperationalError(statement, params, ForcedDeadlock("forced deadlock"))


@pytest.mark.parametrize(
    ("failures", "expected", "expected_counts"),
    [(1, "created", (1, 1)), (3, "SERVICE_UNAVAILABLE", (0, 0))],
)
def test_deadlock_is_retried(
    session_factory, test_engine, failures, expected, expected_counts
):
    buyer = create_user(session_factory, 100)
    seller = create_user(session_factory, 1)
    request = create_request(session_factory, buyer)
    injected = 0

    def inject_deadlock(_conn, _cursor, statement, params, _context, _many):
        nonlocal injected
        normalized = " ".join(statement.upper().split())
        if injected < failures and "PURCHASE_REQUESTS" in normalized and "FOR SHARE" in normalized:
            injected += 1
            raise deadlock_error(statement, params)

    event.listen(test_engine, "before_cursor_execute", inject_deadlock)
    try:
        assert attempt(session_factory, request.id, seller.id)[0] == expected
    finally:
        event.remove(test_engine, "before_cursor_execute", inject_deadlock)

    assert injected == failures
    assert counts(test_engine) == expected_counts
