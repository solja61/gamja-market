import argparse
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.api.dependencies import get_storage
from app.db.models import RequestPhoto
from app.db.session import SessionLocal
from app.repositories.request_photos import delete_by_ids


def main() -> None:
    parser = argparse.ArgumentParser(description="Delete expired, unattached request photos.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit", type=int, default=500)
    args = parser.parse_args()
    if args.limit < 1 or args.limit > 500:
        parser.error("--limit must be between 1 and 500")
    storage = get_storage()
    if storage is None:
        print("0")
        return
    with SessionLocal() as db:
        photos = list(
            db.scalars(
                select(RequestPhoto)
                .where(
                    RequestPhoto.status == "PENDING",
                    RequestPhoto.expires_at < datetime.now(UTC) - timedelta(hours=1),
                )
                .order_by(RequestPhoto.expires_at)
                .limit(args.limit)
            )
        )
        if args.dry_run or not photos:
            print(len(photos))
            return
        try:
            storage.delete([photo.storage_path for photo in photos])
            delete_by_ids(db, [photo.id for photo in photos])
            db.commit()
        except Exception:
            db.rollback()
            print("0")
            return
        print(len(photos))


if __name__ == "__main__":
    main()
