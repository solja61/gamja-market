import random
import time
from dataclasses import dataclass
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import ChatRoom, SellerApplication, User
from app.repositories import applications
from app.schemas.applications import (
    ApplicationListOut,
    SellerApplicationCreate,
    SellerApplicationOut,
    ViewerOut,
)

MAX_TRANSACTION_ATTEMPTS = 3
RETRYABLE_SQLSTATES = {"40P01", "40001"}


@dataclass(frozen=True)
class CreatedApplication:
    application: SellerApplication
    chat_room: ChatRoom


def _nickname(user_id: UUID) -> str:
    return f"감자-{user_id.hex[:6].upper()}"


def _sqlstate(error: BaseException) -> str | None:
    original = getattr(error, "orig", None)
    return getattr(original, "sqlstate", None) or getattr(original, "pgcode", None)


def _is_application_unique_violation(error: IntegrityError) -> bool:
    original = getattr(error, "orig", None)
    diagnostic = getattr(original, "diag", None)
    return getattr(diagnostic, "constraint_name", None) == "uq_seller_applications_request_seller"


def _service_unavailable(error: BaseException) -> AppError:
    return AppError(503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요.")


def _create_once(
    db: Session, *, request_id: UUID, seller: User, payload: SellerApplicationCreate
) -> CreatedApplication:
    with db.begin():
        request = applications.lock_request_for_share(db, request_id)
        if not request:
            raise AppError(404, "REQUEST_NOT_FOUND", "찾으시는 구매요청이 없어요.")
        if request.buyer_id == seller.id:
            raise AppError(403, "CANNOT_APPLY_OWN_REQUEST", "내 구매요청에는 지원할 수 없어요.")
        if request.status != "OPEN":
            raise AppError(409, "REQUEST_NOT_OPEN", "지원을 받지 않는 구매요청이에요.")
        application = applications.insert_application_on_conflict_nothing(
            db,
            application_id=uuid4(),
            request_id=request.id,
            seller_id=seller.id,
            offered_price=payload.offered_price,
            item_condition=payload.item_condition,
            message=payload.message,
        )
        if not application:
            raise AppError(409, "ALREADY_APPLIED", "이미 지원한 구매요청이에요.")
        room = applications.insert_chat_room(
            db,
            room_id=uuid4(),
            application_id=application.id,
            request_id=request.id,
            buyer_id=request.buyer_id,
            seller_id=seller.id,
        )
        return CreatedApplication(application=application, chat_room=room)


def create(
    db: Session, *, request_id: UUID, seller: User, payload: SellerApplicationCreate
) -> CreatedApplication:
    if db.in_transaction():
        db.rollback()
    for attempt in range(MAX_TRANSACTION_ATTEMPTS):
        try:
            return _create_once(db, request_id=request_id, seller=seller, payload=payload)
        except AppError:
            raise
        except IntegrityError as error:
            db.rollback()
            if _is_application_unique_violation(error):
                raise AppError(409, "ALREADY_APPLIED", "이미 지원한 구매요청이에요.") from error
            raise _service_unavailable(error) from error
        except SQLAlchemyError as error:
            db.rollback()
            if _sqlstate(error) in RETRYABLE_SQLSTATES and attempt < MAX_TRANSACTION_ATTEMPTS - 1:
                time.sleep(random.uniform(0.01, 0.05))
                continue
            raise _service_unavailable(error) from error
    raise _service_unavailable(RuntimeError("transaction retry loop exhausted"))


def _out(application: SellerApplication, room_id: UUID | None) -> SellerApplicationOut:
    return SellerApplicationOut(
        id=application.id,
        request_id=application.request_id,
        seller_nickname=_nickname(application.seller_id),
        offered_price=application.offered_price,
        item_condition=application.item_condition,
        message=application.message,
        chat_room_id=room_id,
        created_at=application.created_at,
    )


def list_for_request(db: Session, *, request_id: UUID, viewer: User | None) -> ApplicationListOut:
    try:
        request = applications.get_request(db, request_id)
        if not request:
            raise AppError(404, "REQUEST_NOT_FOUND", "찾으시는 구매요청이 없어요.")
        total = applications.count_by_request(db, request_id)
        if viewer is None:
            return ApplicationListOut(
                viewer=ViewerOut(role="ANONYMOUS", can_apply=False, my_application_id=None),
                total=total,
                items=[],
            )
        if viewer.id == request.buyer_id:
            rows = applications.list_by_request(db, request_id)
            return ApplicationListOut(
                viewer=ViewerOut(role="BUYER", can_apply=False, my_application_id=None),
                total=total,
                items=[_out(application, room_id) for application, room_id in rows],
            )
        mine = applications.get_by_request_and_seller(db, request_id, viewer.id)
        if mine:
            application, room_id = mine
            return ApplicationListOut(
                viewer=ViewerOut(
                    role="APPLICANT", can_apply=False, my_application_id=application.id
                ),
                total=total,
                items=[_out(application, room_id)],
            )
        return ApplicationListOut(
            viewer=ViewerOut(
                role="MEMBER", can_apply=request.status == "OPEN", my_application_id=None
            ),
            total=total,
            items=[],
        )
    except AppError:
        raise
    except SQLAlchemyError as error:
        raise _service_unavailable(error) from error
