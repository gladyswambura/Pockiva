from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, StrictInt, field_validator, model_validator


class EnvelopeCreateIn(BaseModel):
    name_enc: str          # base64 ciphertext from client
    group_code: str | None = None
    color: str | None = None
    icon: str | None = None
    plan_cents: int = 0
    goal_cents: int = 0
    kind: str = "bill"     # bill | goal | system
    sort_order: int = 0

    @field_validator("plan_cents", "goal_cents")
    @classmethod
    def non_negative(cls, v: int) -> int:
        if v < 0:
            raise ValueError("Must be non-negative.")
        return v


class EnvelopePatchIn(BaseModel):
    name_enc: str | None = None
    group_code: str | None = None
    color: str | None = None
    icon: str | None = None
    plan_cents: int | None = None
    goal_cents: int | None = None
    sort_order: int | None = None
    rollover_mode: Literal["carry", "savings_goal"] | None = None
    rollover_target_id: str | None = None


class EnvelopeOut(BaseModel):
    id: str
    kind: str
    group_code: str | None
    name_enc: str | None      # hex-encoded ciphertext
    color: str | None
    icon: str | None
    sort_order: int
    plan_cents: int
    goal_cents: int
    balance_cents: int
    funded_cents: int
    spent_cents: int
    rollover_mode: str
    rollover_target_id: str | None
    lock_until: str | None
    archived_at: str | None

    model_config = {"from_attributes": True}


class ReorderIn(BaseModel):
    ordered_ids: list[str]


class TemplateEnvelopeIn(BaseModel):
    name_enc: str
    group_code: str | None = None
    color: str | None = None
    icon: str | None = None
    plan_cents: int = 0
    sort_order: int | None = None


class TemplateApplyIn(BaseModel):
    envelopes: list[TemplateEnvelopeIn]
    replace_existing: bool = False


class StarterTemplateItem(BaseModel):
    preset: Literal[
        "rent", "groceries", "transport", "utilities", "lifestyle", "debt", "emergency"
    ] | None = None
    existing_id: str | None = None
    expected_name_enc: str | None = None
    name_enc: str | None = None
    group_code: str = "other"
    color: str | None = None
    icon: str | None = None
    amount_cents: StrictInt = Field(ge=0, le=9_007_199_254_740_991)

    @model_validator(mode="after")
    def validate_identity(self) -> StarterTemplateItem:
        if self.existing_id:
            if not self.expected_name_enc or self.name_enc:
                raise ValueError("Existing envelopes need their current encrypted name.")
        elif not self.name_enc or self.expected_name_enc:
            raise ValueError("New envelopes need an encrypted name.")
        for value in (self.name_enc, self.expected_name_enc):
            if value:
                try:
                    decoded = bytes.fromhex(value)
                except ValueError as exc:
                    raise ValueError("Envelope names must be hex-encoded ciphertext.") from exc
                if len(decoded) < 28:
                    raise ValueError("Envelope name ciphertext is invalid.")
        return self


class StarterTemplateApplyIn(BaseModel):
    assign_funds: bool
    items: list[StarterTemplateItem] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def validate_items(self) -> StarterTemplateApplyIn:
        existing_ids = [item.existing_id for item in self.items if item.existing_id]
        presets = [item.preset for item in self.items if item.preset]
        if len(existing_ids) != len(set(existing_ids)) or len(presets) != len(set(presets)):
            raise ValueError("Each existing envelope and preset can only be used once.")
        if sum(item.amount_cents for item in self.items) > 9_007_199_254_740_991:
            raise ValueError("The total is too large.")
        return self
