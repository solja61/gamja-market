import re
import uuid
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _trimmed_string(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("입력 내용을 확인해 주세요.")
    return value.strip()


class SellerApplicationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, populate_by_name=True)

    offered_price: int = Field(validation_alias="offeredPrice", serialization_alias="offeredPrice")
    item_condition: str = Field(validation_alias="itemCondition", serialization_alias="itemCondition")
    message: str = ""

    @field_validator("offered_price", mode="before")
    @classmethod
    def strict_integer(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("0원 이상 10억 원 이하의 정수로 입력해 주세요.")
        return value

    @field_validator("offered_price")
    @classmethod
    def price_bounds(cls, value: int) -> int:
        if not 0 <= value <= 1_000_000_000:
            raise ValueError("0원 이상 10억 원 이하의 정수로 입력해 주세요.")
        return value

    @field_validator("item_condition", "message", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> str:
        return _trimmed_string(value)

    @field_validator("item_condition")
    @classmethod
    def item_condition_bounds(cls, value: str) -> str:
        if not 1 <= len(value) <= 100 or CONTROL_RE.search(value):
            raise ValueError("물건 상태를 100자 이하로 입력해 주세요.")
        return value

    @field_validator("message")
    @classmethod
    def message_bounds(cls, value: str) -> str:
        if len(value) > 500 or CONTROL_RE.search(value):
            raise ValueError("메시지는 500자 이하로 입력해 주세요.")
        return value


ApplicationCreate = SellerApplicationCreate


class SellerApplicationOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: uuid.UUID
    request_id: uuid.UUID = Field(serialization_alias="requestId")
    seller_nickname: str = Field(serialization_alias="sellerNickname")
    offered_price: int = Field(serialization_alias="offeredPrice")
    item_condition: str = Field(serialization_alias="itemCondition")
    message: str
    chat_room_id: uuid.UUID | None = Field(serialization_alias="chatRoomId")
    created_at: datetime = Field(serialization_alias="createdAt")

    @field_validator("created_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class ViewerOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    role: Literal["ANONYMOUS", "BUYER", "APPLICANT", "MEMBER"]
    can_apply: bool = Field(serialization_alias="canApply")
    my_application_id: uuid.UUID | None = Field(serialization_alias="myApplicationId")


class ApplicationListOut(BaseModel):
    viewer: ViewerOut
    total: int
    items: list[SellerApplicationOut]


class ChatRoomCreatedOut(BaseModel):
    id: uuid.UUID


class ApplicationCreatedOut(BaseModel):
    application: SellerApplicationOut
    chat_room: ChatRoomCreatedOut = Field(serialization_alias="chatRoom")


class ChatRoomRequestOut(BaseModel):
    id: uuid.UUID
    title: str
    status: str


class ChatRoomApplicationOut(BaseModel):
    offered_price: int = Field(serialization_alias="offeredPrice")
    item_condition: str = Field(serialization_alias="itemCondition")
    message: str


class ChatRoomOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: uuid.UUID
    application_id: uuid.UUID = Field(serialization_alias="applicationId")
    request: ChatRoomRequestOut
    buyer_nickname: str = Field(serialization_alias="buyerNickname")
    seller_nickname: str = Field(serialization_alias="sellerNickname")
    my_role: Literal["BUYER", "SELLER"] = Field(serialization_alias="myRole")
    application: ChatRoomApplicationOut
    created_at: datetime = Field(serialization_alias="createdAt")

    @field_validator("created_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class ChatRoomEnvelope(BaseModel):
    chat_room: ChatRoomOut = Field(serialization_alias="chatRoom")
