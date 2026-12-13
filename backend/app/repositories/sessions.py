from datetime import datetime
from uuid import UUID

from sqlalchemy import delete as sa_delete
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Session as UserSession


def add(db: Session, session: UserSession) -> UserSession:
    db.add(session)
    return session


def get(db: Session, hashed_token: str) -> UserSession | None:
    return db.scalar(select(UserSession).where(UserSession.token_hash == hashed_token))


def delete(db: Session, hashed_token: str) -> None:
    db.execute(sa_delete(UserSession).where(UserSession.token_hash == hashed_token))


def delete_expired(db: Session, now: datetime) -> None:
    db.execute(sa_delete(UserSession).where(UserSession.expires_at <= now))
