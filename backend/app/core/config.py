from functools import lru_cache

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://gamja:!test123@127.0.0.1:5432/gamja_market"
    frontend_origins: list[str] | str = ["http://localhost:3000"]
    app_env: str = "development"
    session_ttl_seconds: int = 604800
    supabase_url: str | None = None
    supabase_secret_key: SecretStr | None = None
    photo_bucket: str | None = None

    @field_validator("frontend_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return list(value)  # type: ignore[arg-type]

    @property
    def production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def session_cookie_name(self) -> str:
        return "__Host-gamja_session" if self.production else "gamja_session"


@lru_cache
def get_settings() -> Settings:
    return Settings()
