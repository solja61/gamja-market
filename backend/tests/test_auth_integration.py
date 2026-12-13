from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import func, select

from app.core.config import get_settings
from app.db.models import Session as UserSession
from app.db.models import User
from app.services.auth import AuthError, signup

ORIGIN = "http://localhost:3000"
PASSWORD = "correct horse battery staple"


def post(client, path: str, payload: dict, *, origin: str | None = ORIGIN):
    headers = {"Content-Type": "application/json"}
    if origin is not None:
        headers["Origin"] = origin
    return client.post(path, json=payload, headers=headers)


def test_signup_me_login_and_logout_persist_in_postgres(client, session_factory):
    signup_response = post(
        client, "/api/auth/signup", {"email": "  User+shop@Example.COM  ", "password": PASSWORD}
    )
    assert signup_response.status_code == 201
    assert signup_response.json()["user"]["email"] == "user+shop@example.com"
    cookie = signup_response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Max-Age=604800" in cookie

    assert client.get("/api/auth/me").status_code == 200
    login_response = post(
        client, "/api/auth/login", {"email": "USER+SHOP@EXAMPLE.COM", "password": PASSWORD}
    )
    assert login_response.status_code == 200
    assert post(client, "/api/auth/logout", {}).status_code == 204
    unauthenticated = client.get("/api/auth/me")
    assert unauthenticated.status_code == 401
    assert "Max-Age=0" in unauthenticated.headers["set-cookie"]

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.scalar(select(func.count()).select_from(UserSession)) == 0
        assert db.scalar(select(User.password_hash)).startswith("$argon2id$")


def test_origin_input_and_media_rules(client):
    payload = {"email": "person@example.com", "password": PASSWORD}
    assert post(client, "/api/auth/signup", payload, origin=None).status_code == 403
    assert post(client, "/api/auth/signup", payload, origin="https://attacker.invalid").status_code == 403
    response = post(client, "/api/auth/signup", {**payload, "passwordConfirm": PASSWORD})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    response = post(client, "/api/auth/signup", {"email": "한글@example.com", "password": PASSWORD})
    assert response.status_code == 422
    response = client.post("/api/auth/signup", data="{}", headers={"Origin": ORIGIN, "Content-Type": "text/plain"})
    assert response.status_code == 415
    preflight = client.options(
        "/api/auth/login",
        headers={"Origin": ORIGIN, "Access-Control-Request-Method": "POST"},
    )
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == ORIGIN


def test_same_normalized_email_concurrently_creates_one_user_and_session(session_factory):
    settings = get_settings()

    def attempt():
        with session_factory() as db:
            try:
                signup(db, email="race@example.com", password=PASSWORD, settings=settings)
                return 201
            except AuthError as error:
                return error.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: attempt(), range(2)))
    assert sorted(results) == [201, 409]

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.scalar(select(func.count()).select_from(UserSession)) == 1
