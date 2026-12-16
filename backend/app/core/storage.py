from dataclasses import dataclass
from urllib.parse import quote

import httpx


class StorageUnavailable(Exception):
    """The object store could not complete a request without exposing its details."""


@dataclass(frozen=True)
class StorageObject:
    size: int
    content_type: str


class SupabaseStorage:
    def __init__(
        self,
        *,
        supabase_url: str,
        secret_key: str,
        bucket: str,
        client: httpx.Client | None = None,
    ) -> None:
        self._base_url = supabase_url.rstrip("/")
        self._secret_key = secret_key
        self._bucket = bucket
        self._client = client or httpx.Client(timeout=5.0)

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._secret_key}", "apikey": self._secret_key}

    def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        try:
            response = self._client.request(method, f"{self._base_url}{path}", **kwargs)
        except httpx.HTTPError as error:
            raise StorageUnavailable("Storage request failed") from error
        if response.status_code >= 500:
            raise StorageUnavailable("Storage request failed")
        return response

    def create_signed_upload(self, path: str, content_type: str) -> str:
        encoded_path = quote(path, safe="/")
        response = self._request(
            "POST",
            f"/storage/v1/object/upload/sign/{quote(self._bucket, safe='')}/{encoded_path}",
            headers={**self._headers(), "x-upsert": "false", "Content-Type": content_type},
        )
        if response.status_code >= 400:
            raise StorageUnavailable("Storage signing failed")
        try:
            url = response.json()["url"]
        except (ValueError, KeyError, TypeError) as error:
            raise StorageUnavailable("Storage signing failed") from error
        if not isinstance(url, str) or not url.startswith("/"):
            raise StorageUnavailable("Storage signing failed")
        return f"{self._base_url}/storage/v1{url}"

    sign_upload = create_signed_upload

    def stat(self, path: str) -> StorageObject | None:
        response = self._request(
            "HEAD",
            f"/storage/v1/object/{quote(self._bucket, safe='')}/{quote(path, safe='/')}",
            headers=self._headers(),
        )
        if response.status_code == 404:
            return None
        if response.status_code >= 400:
            raise StorageUnavailable("Storage lookup failed")
        try:
            size = int(response.headers["Content-Length"])
            content_type = response.headers["Content-Type"].split(";", 1)[0].strip().lower()
        except (KeyError, ValueError) as error:
            raise StorageUnavailable("Storage lookup failed") from error
        return StorageObject(size=size, content_type=content_type)

    stat_object = stat

    def read_prefix(self, path: str, length: int = 16) -> bytes:
        response = self._request(
            "GET",
            f"/storage/v1/object/{quote(self._bucket, safe='')}/{quote(path, safe='/')}",
            headers={**self._headers(), "Range": f"bytes=0-{length - 1}"},
        )
        if response.status_code >= 400:
            raise StorageUnavailable("Storage read failed")
        return response.content

    read_object_prefix = read_prefix

    def delete(self, paths: list[str]) -> None:
        response = self._request(
            "DELETE",
            f"/storage/v1/object/{quote(self._bucket, safe='')}",
            headers=self._headers(),
            json={"prefixes": paths},
        )
        if response.status_code >= 400:
            raise StorageUnavailable("Storage deletion failed")

    delete_objects = delete

    def public_url(self, path: str) -> str:
        return (
            f"{self._base_url}/storage/v1/object/public/"
            f"{quote(self._bucket, safe='')}/{quote(path, safe='/')}"
        )
