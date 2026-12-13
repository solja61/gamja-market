# Backend authentication API

1. Copy `.env.example` to `.env`.
2. Start the existing development database without deleting its volume: `docker compose up -d postgres`.
3. In `backend/`, run `uv sync`, `uv run alembic upgrade head`, then
   `uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`.

Run the PostgreSQL integration suite with `uv run pytest`. Each test creates a unique schema in the configured database, applies migrations there and drops that schema on teardown. The database role needs CREATE permission on the database.

The current learning-scope implementation does not include distributed login/signup rate limiting.
Add a shared gateway or store-backed limiter before an internet-facing deployment.
