import re
import uuid
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

CATEGORY_VALUES = ("DIGITAL", "APPLIANCE", "FURNITURE", "FASHION", "BOOK", "SPORTS", "ETC")
STATUS_VALUES = ("OPEN", "MATCHED", "CLOSED")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _trim(value: str) -> str:
    return value.strip()


def _no_controls(value: str) -> str:
    if CONTROL_RE.search(value):
        raise ValueError("입력 내용을 확인해 주세요.")
    return value


class PurchaseRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, populate_by_name=True)

    title: str
    category: Literal["DIGITAL", "APPLIANCE", "FURNITURE", "FASHION", "BOOK", "SPORTS", "ETC"]
    specs: list[str] = Field(default_factory=list)
    price_min: int = Field(validation_alias="priceMin", serialization_alias="priceMin")
    price_max: int = Field(validation_alias="priceMax", serialization_alias="priceMax")
    location: str
    description: str = ""

    @field_validator("title", "location", "description", mode="before")
    @classmethod
    def string_only(cls, value: object) -> object:
        if not isinstance(value, str):
            raise ValueError("입력 내용을 확인해 주세요.")
        return _trim(value)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        _no_controls(value)
        if not 2 <= len(value) <= 50:
            raise ValueError("제목은 2~50자로 입력해 주세요.")
        return value

    @field_validator("location")
    @classmethod
    def validate_location(cls, value: str) -> str:
        _no_controls(value)
        if not 1 <= len(value) <= 50:
            raise ValueError("거래 희망 지역을 입력해 주세요.")
        return value

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        _no_controls(value)
        if len(value) > 1000:
            raise ValueError("설명은 1000자 이하로 입력해 주세요.")
        return value

    @field_validator("specs", mode="before")
    @classmethod
    def validate_specs(cls, value: object) -> list[str]:
        if not isinstance(value, list) or len(value) > 10:
            raise ValueError("스펙은 최대 10개, 각 50자 이하로 입력해 주세요.")
        normalized: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("스펙은 최대 10개, 각 50자 이하로 입력해 주세요.")
            item = _trim(item)
            if not 1 <= len(item) <= 50 or CONTROL_RE.search(item):
                raise ValueError("스펙은 최대 10개, 각 50자 이하로 입력해 주세요.")
            normalized.append(item)
        if len(set(normalized)) != len(normalized):
            raise ValueError("스펙은 중복 없이 입력해 주세요.")
        return normalized

    @field_validator("price_min", "price_max", mode="before")
    @classmethod
    def strict_integer(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("0원 이상 10억 원 이하의 정수로 입력해 주세요.")
        return value

    @field_validator("price_min", "price_max")
    @classmethod
    def price_bounds(cls, value: int) -> int:
        if not 0 <= value <= 1_000_000_000:
            raise ValueError("0원 이상 10억 원 이하의 정수로 입력해 주세요.")
        return value

    @model_validator(mode="after")
    def validate_prices(self):
        if self.price_max < self.price_min:
            raise ValueError("상한은 하한 이상이어야 합니다.")
        return self


class PurchaseRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: uuid.UUID
    title: str
    category: str
    description: str
    specs: list[str]
    price_min: int = Field(serialization_alias="priceMin")
    price_max: int = Field(serialization_alias="priceMax")
    location: str
    status: str
    buyer_nickname: str = Field(serialization_alias="buyerNickname")
    application_count: int = Field(serialization_alias="applicationCount")
    created_at: datetime = Field(serialization_alias="createdAt")

    @field_validator("created_at", mode="after")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class PurchaseRequestEnvelope(BaseModel):
    request: PurchaseRequestOut


class PurchaseRequestPage(BaseModel):
    items: list[PurchaseRequestOut]
    total: int
    limit: int
    offset: int
