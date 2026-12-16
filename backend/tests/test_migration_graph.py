from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect

S4_REVISION = "20261216_s4_applications"
S4_PARENT = "20261214_0002"


def _config(connection=None) -> Config:
    config = Config("alembic.ini")
    if connection is not None:
        config.attributes["connection"] = connection
    return config


def test_single_migration_head():
    heads = ScriptDirectory.from_config(_config()).get_heads()
    assert len(heads) == 1, (
        f"expected one Alembic head, found {heads}; after integrating stages 4 and 5, "
        "add the no-op merge revision described in docs/specs/04-seller-applications.md §9.3"
    )


def test_s4_revision_is_unique_and_parented():
    revisions = list(ScriptDirectory.from_config(_config()).walk_revisions())
    matching = [revision for revision in revisions if revision.revision == S4_REVISION]
    assert len(matching) == 1
    assert matching[0].down_revision == S4_PARENT
    assert len({revision.revision for revision in revisions}) == len(revisions)


def test_s4_migration_round_trip(test_engine):
    with test_engine.begin() as connection:
        inspector = inspect(connection)
        assert inspector.has_table("seller_applications")
        assert inspector.has_table("chat_rooms")

        application_uniques = {
            constraint["name"]
            for constraint in inspector.get_unique_constraints("seller_applications")
        }
        application_checks = {
            constraint["name"]
            for constraint in inspector.get_check_constraints("seller_applications")
        }
        application_indexes = {
            index["name"] for index in inspector.get_indexes("seller_applications")
        }
        room_uniques = {
            constraint["name"] for constraint in inspector.get_unique_constraints("chat_rooms")
        }
        room_checks = {
            constraint["name"] for constraint in inspector.get_check_constraints("chat_rooms")
        }
        room_indexes = {index["name"] for index in inspector.get_indexes("chat_rooms")}

        assert "uq_seller_applications_request_seller" in application_uniques
        assert {
            "ck_seller_applications_offered_price",
            "ck_seller_applications_message_length",
        } <= application_checks
        assert {
            "ix_seller_applications_seller_id",
            "ix_seller_applications_request_created",
        } <= application_indexes
        assert "uq_chat_rooms_application_id" in room_uniques
        assert "ck_chat_rooms_distinct_participants" in room_checks
        assert {"ix_chat_rooms_buyer_id", "ix_chat_rooms_seller_id"} <= room_indexes

        config = _config(connection)
        command.downgrade(config, S4_PARENT)
        inspector = inspect(connection)
        assert not inspector.has_table("chat_rooms")
        assert not inspector.has_table("seller_applications")
        assert inspector.has_table("purchase_requests")
        assert inspector.has_table("users")

        command.upgrade(config, "head")
        inspector = inspect(connection)
        assert inspector.has_table("seller_applications")
        assert inspector.has_table("chat_rooms")
