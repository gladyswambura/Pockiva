import re
from typing import Literal

from babel.numbers import get_currency_precision
from pydantic import BaseModel, computed_field, field_validator, model_validator

from app.core.localization import (
    validate_country_code,
    validate_currency_code,
    validate_locale,
    validate_timezone,
)


class OtpRequestIn(BaseModel):
    identifier: str  # phone (E.164) or email
    intent: Literal["sign_in", "sign_up"] | None = None

    @field_validator("identifier")
    @classmethod
    def validate_identifier(cls, v: str) -> str:
        return _normalize_identifier(v)


class OtpVerifyIn(BaseModel):
    identifier: str
    code: str
    intent: Literal["sign_in", "sign_up"] | None = None

    @field_validator("identifier")
    @classmethod
    def validate_identifier(cls, v: str) -> str:
        return _normalize_identifier(v)

    @field_validator("code")
    @classmethod
    def validate_code(cls, v: str) -> str:
        v = v.strip()
        if not re.fullmatch(r"[0-9]{6}", v):
            raise ValueError("Verification code must contain six digits.")
        return v


def _normalize_identifier(v: str) -> str:
    v = v.strip()
    if re.match(r"^\+\d{7,15}$", v):
        return v
    if re.match(r"^[^@]+@[^@]+\.[^@]+$", v):
        return v.lower()
    raise ValueError("Must be a phone number (+254...) or email address.")


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshIn(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    id: str
    phone_e164: str | None
    email: str | None
    display_name: str | None = None
    country: str
    locale: str
    currency: str
    base_currency: str
    timezone: str
    plan_tier: str

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def currency_minor_unit_digits(self) -> int:
        return get_currency_precision(self.base_currency)


class UserPatchIn(BaseModel):
    display_name: str | None = None
    country: str | None = None
    locale: str | None = None
    currency: str | None = None
    base_currency: str | None = None
    timezone: str | None = None

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str | None) -> str | None:
        return validate_country_code(value) if value is not None else None

    @field_validator("locale")
    @classmethod
    def validate_language(cls, value: str | None) -> str | None:
        return validate_locale(value) if value is not None else None

    @field_validator("currency", "base_currency")
    @classmethod
    def validate_currency(cls, value: str | None) -> str | None:
        return validate_currency_code(value) if value is not None else None

    @field_validator("timezone")
    @classmethod
    def validate_timezone_name(cls, value: str | None) -> str | None:
        return validate_timezone(value) if value is not None else None

    @model_validator(mode="after")
    def validate_currency_aliases(self) -> "UserPatchIn":
        if (
            self.currency is not None
            and self.base_currency is not None
            and self.currency != self.base_currency
        ):
            raise ValueError("currency and base_currency must match when both are provided.")
        return self
