from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import User


def get_by_email(db: Session, email_normalized: str) -> User | None:
    return db.scalar(select(User).where(User.email_normalized == email_normalized))


def add(db: Session, user: User) -> User:
    db.add(user)
    return user
