# Backend API

1. Copy `.env.example` to `.env`.
2. Start the existing development database without deleting its volume: `docker compose up -d postgres`.
3. In `backend/`, run `uv sync`, `uv run alembic upgrade head`, then
   `uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`.

Run the PostgreSQL integration suite with `uv run pytest`. Each test creates a unique schema in the configured database, applies migrations there and drops that schema on teardown. The database role needs CREATE permission on the database.

The current learning-scope implementation does not include distributed login/signup rate limiting.
Add a shared gateway or store-backed limiter before an internet-facing deployment.

## Purchase requests

`20261214_0002` adds the `purchase_requests` table used by `GET /api/requests`,
`GET /api/requests/{id}`, and authenticated `POST /api/requests`. Start only this
workspace's development database (`docker compose up -d postgres`), verify it is healthy
with `docker compose ps`, then apply `uv run alembic upgrade head`. Check the result with
`uv run alembic current` and `docker compose exec postgres psql -U gamja -d gamja_market -c "\\d purchase_requests"`.
Do not apply this migration to a production or remote database without human approval.

## Request photos

Photo tickets require `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `PHOTO_BUCKET`. The browser
uploads directly to Supabase Storage using a short-lived signed URL; never expose the service-role
key to the frontend. Configure the bucket as public with JPEG, PNG, and WebP allowed and a 5 MB
file-size limit. Expired unattached objects can be removed manually with
`uv run python -m app.cli.cleanup_request_photos --dry-run` (then rerun without `--dry-run`).
