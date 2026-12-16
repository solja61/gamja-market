import json

import httpx
import pytest
from app.core.storage import StorageUnavailable, SupabaseStorage

BASE_URL = "https://project.supabase.co/"
SECRET = "service-role-secret-that-must-never-leak"
BUCKET = "request-photos-dev"
PATH = "requests/11111111-1111-4111-8111-111111111111.webp"


def storage(handler):
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return SupabaseStorage(
        supabase_url=BASE_URL,
        secret_key=SECRET,
        bucket=BUCKET,
        client=client,
    )


def test_signed_upload_uses_server_credentials_and_normalizes_relative_url():
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(
            200,
            json={"url": "/object/upload/sign/request-photos-dev/file?token=signed-token"},
        )

    upload_url = storage(handler).create_signed_upload(PATH, "image/webp")

    [request] = seen
    assert request.method == "POST"
    assert request.url == httpx.URL(
        f"{BASE_URL.rstrip('/')}/storage/v1/object/upload/sign/{BUCKET}/{PATH}"
    )
    assert request.headers["authorization"] == f"Bearer {SECRET}"
    assert request.headers["apikey"] == SECRET
    assert request.headers["x-upsert"] == "false"
    assert upload_url == (
        f"{BASE_URL.rstrip('/')}/storage/v1/object/upload/sign/"
        "request-photos-dev/file?token=signed-token"
    )


def test_stat_returns_size_and_content_type_and_maps_404_to_none():
    responses = iter(
        [
            httpx.Response(
                200,
                headers={"Content-Length": "321", "Content-Type": "image/webp"},
            ),
            httpx.Response(404),
        ]
    )

    store = storage(lambda _request: next(responses))
    found = store.stat(PATH)
    assert found is not None
    assert (found.size, found.content_type) == (321, "image/webp")
    assert store.stat(PATH) is None


@pytest.mark.parametrize("failure", [httpx.Response(503), httpx.ReadTimeout("slow")])
def test_stat_sanitizes_upstream_failure(failure):
    def handler(request: httpx.Request):
        if isinstance(failure, Exception):
            raise failure
        return failure

    with pytest.raises(StorageUnavailable) as raised:
        storage(handler).stat(PATH)
    rendered = f"{raised.value!r} {raised.value}"
    assert SECRET not in rendered
    assert "signed-token" not in rendered


def test_read_prefix_uses_range_for_first_sixteen_bytes():
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(206, content=b"RIFF1234WEBPdata")

    assert storage(handler).read_prefix(PATH, 16) == b"RIFF1234WEBPdata"
    [request] = seen
    assert request.method == "GET"
    assert request.headers["range"] == "bytes=0-15"


def test_delete_sends_prefixes_in_one_request():
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(200, json=[])

    paths = [PATH, "requests/22222222-2222-4222-8222-222222222222.jpg"]
    storage(handler).delete(paths)
    [request] = seen
    assert request.method == "DELETE"
    assert request.url == httpx.URL(
        f"{BASE_URL.rstrip('/')}/storage/v1/object/{BUCKET}"
    )
    assert json.loads(request.content) == {"prefixes": paths}


def test_public_url_joins_base_bucket_and_path_without_double_slashes():
    store = storage(lambda _request: httpx.Response(500))
    assert store.public_url(PATH) == (
        f"{BASE_URL.rstrip('/')}/storage/v1/object/public/{BUCKET}/{PATH}"
    )


def test_signing_failure_does_not_expose_secret_or_token():
    def handler(_request: httpx.Request):
        return httpx.Response(
            500,
            text=f"upstream echoed {SECRET} token=signed-token",
        )

    with pytest.raises(StorageUnavailable) as raised:
        storage(handler).create_signed_upload(PATH, "image/webp")
    rendered = f"{raised.value!r} {raised.value}"
    assert SECRET not in rendered
    assert "signed-token" not in rendered
