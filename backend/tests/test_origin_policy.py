import pytest
from starlette.requests import Request

from app.api.dependencies import require_allowed_origin
from app.core.config import Settings
from app.services.auth import AuthError

SETTINGS = Settings(frontend_origins="https://gamja-market-pearl.vercel.app")


def make_request(headers: dict[str, str], scheme: str = "https") -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "scheme": scheme, "headers": raw, "method": "POST", "path": "/"})


def test_configured_origin_is_allowed():
    request = make_request({"origin": "https://gamja-market-pearl.vercel.app", "host": "internal"})
    require_allowed_origin(request, SETTINGS)


def test_same_origin_alias_is_allowed():
    request = make_request(
        {
            "origin": "https://gamja-market-solja1.vercel.app",
            "host": "internal",
            "x-forwarded-host": "gamja-market-solja1.vercel.app",
            "x-forwarded-proto": "https",
        },
        scheme="http",
    )
    require_allowed_origin(request, SETTINGS)


def test_same_origin_by_host_header_is_allowed():
    request = make_request({"origin": "https://preview.example.app", "host": "preview.example.app"})
    require_allowed_origin(request, SETTINGS)


@pytest.mark.parametrize(
    "headers",
    [
        {"host": "gamja-market-solja1.vercel.app"},
        {"origin": "https://attacker.invalid", "host": "gamja-market-solja1.vercel.app"},
        {"origin": "http://gamja-market-solja1.vercel.app", "host": "gamja-market-solja1.vercel.app"},
    ],
)
def test_cross_or_missing_origin_is_rejected(headers):
    with pytest.raises(AuthError) as error:
        require_allowed_origin(make_request(headers), SETTINGS)
    assert error.value.code == "ORIGIN_NOT_ALLOWED"
