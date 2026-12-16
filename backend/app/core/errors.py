class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, list[str]] | None = None,
        *,
        clear_session_cookie: bool = False,
    ):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields or {}
        self.clear_session_cookie = clear_session_cookie
        self.retry_after: str | None = None
