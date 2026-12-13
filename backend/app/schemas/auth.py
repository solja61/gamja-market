import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

ASCII_EDGE_WHITESPACE = " \t\r\n"
EMAIL_RE = re.compile(
    r"^(?=.{1,254}$)(?=.{1,64}@)[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$"
)


def normalize_email(value: str) -> str:
    if len(value) > 320:
        raise ValueError("올바른 이메일을 입력해 주세요.")
    email = value.strip(ASCII_EDGE_WHITESPACE)
    if not email.isascii() or not EMAIL_RE.fullmatch(email):
        raise ValueError("올바른 이메일을 입력해 주세요.")
    return email.lower()


def codepoint_len(value: str) -> int:
    return sum(1 for _ in value)


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    email: str
    password: str

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return normalize_email(value)


class SignupCredentials(Credentials):
    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        length = codepoint_len(value)
        if not 12 <= length <= 128:
            raise ValueError("비밀번호는 12자 이상 128자 이하여야 합니다.")
        return value


class LoginCredentials(Credentials):
    @field_validator("password")
    @classmethod
    def validate_login_password(cls, value: str) -> str:
        if not value or codepoint_len(value) > 128:
            raise ValueError("입력 내용을 확인해 주세요.")
        return value


class UserOut(BaseModel):
    id: uuid.UUID
    email: str = Field(validation_alias="email_normalized")
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserEnvelope(BaseModel):
    user: UserOut


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: dict[str, list[str]] = Field(default_factory=dict)


class ErrorEnvelope(BaseModel):
    error: ErrorDetail
