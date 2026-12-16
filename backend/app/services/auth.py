from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    hash_password,
    needs_rehash,
    new_session_token,
    token_hash,
    verify_password,
)
from app.db.models import Session as UserSession
from app.db.models import User
from app.repositories import sessions, users


class AuthError(AppError):
    pass


def _now() -> datetime:
    return datetime.now(UTC)


def _is_email_unique_violation(error: IntegrityError) -> bool:
    original = getattr(error, "orig", None)
    diag = getattr(original, "diag", None)
    return getattr(diag, "constraint_name", None) == "uq_users_email_normalized"


def _new_session(user_id: object, settings: Settings) -> tuple[UserSession, str]:
    token = new_session_token()
    now = _now()
    return (
        UserSession(
            token_hash=token_hash(token),
            user_id=user_id,
            created_at=now,
            expires_at=now + timedelta(seconds=settings.session_ttl_seconds),
        ),
        token,
    )


def signup(db: Session, *, email: str, password: str, settings: Settings) -> tuple[User, str]:
    user = User(email_normalized=email, password_hash=hash_password(password))
    session, token = _new_session(user.id, settings)
    try:
        users.add(db, user)
        # UUID defaults are materialized on insert, so flush the user before using its FK.
        db.flush()
        session.user_id = user.id
        sessions.add(db, session)
        db.commit()
        db.refresh(user)
        return user, token
    except IntegrityError as error:
        db.rollback()
        if _is_email_unique_violation(error):
            raise AuthError(
                409,
                "EMAIL_ALREADY_EXISTS",
                "이미 가입된 이메일입니다. 로그인해 주세요.",
                {"email": ["이미 가입된 이메일입니다. 로그인해 주세요."]},
            ) from error
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
    except SQLAlchemyError as error:
        db.rollback()
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def login(
    db: Session, *, email: str, password: str, current_token: str | None, settings: Settings
) -> tuple[User, str]:
    try:
        user = users.get_by_email(db, email)
        valid = verify_password(user.password_hash if user else DUMMY_PASSWORD_HASH, password)
        if not user or not valid:
            raise AuthError(401, "INVALID_CREDENTIALS", "이메일 또는 비밀번호를 확인해 주세요.")
        if needs_rehash(user.password_hash):
            user.password_hash = hash_password(password)
        if current_token:
            sessions.delete(db, token_hash(current_token))
        session, token = _new_session(user.id, settings)
        sessions.add(db, session)
        db.commit()
        db.refresh(user)
        return user, token
    except AuthError:
        db.rollback()
        raise
    except SQLAlchemyError as error:
        db.rollback()
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def logout(db: Session, token: str | None) -> None:
    if not token:
        return
    try:
        sessions.delete(db, token_hash(token))
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def authenticated_user(db: Session, token: str | None) -> User:
    if not token:
        raise AuthError(401, "UNAUTHENTICATED", "로그인이 필요해요.")
    try:
        session = sessions.get(db, token_hash(token))
        if not session or session.expires_at <= _now():
            raise AuthError(401, "UNAUTHENTICATED", "로그인이 필요해요.")
        return session.user
    except AuthError:
        raise
    except SQLAlchemyError as error:
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def optional_user(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    try:
        session = sessions.get(db, token_hash(token))
        if not session or session.expires_at <= _now():
            return None
        return session.user
    except SQLAlchemyError as error:
        raise AuthError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
