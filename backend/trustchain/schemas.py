from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


Outcome = Literal["APPROVE", "REVIEW", "REJECT"]


class EvidenceInput(BaseModel):
    claim: str = Field(min_length=2, max_length=240)
    value: str = Field(min_length=1, max_length=240)
    source: str = Field(min_length=2, max_length=160)
    verification: Literal["verified", "unverified", "stale"]
    reliability: float = Field(ge=0, le=1)
    observed_at: str | None = Field(default=None, max_length=40)

    @field_validator("claim", "value", "source")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned

    @field_validator("observed_at")
    @classmethod
    def validate_observed_at(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        normalized = cleaned.replace("Z", "+00:00")
        try:
            datetime.fromisoformat(normalized)
        except ValueError as exc:
            raise ValueError("observed_at must be a valid ISO-8601 date or timestamp (e.g. 2026-11-01).") from exc
        return cleaned


class DecisionInput(BaseModel):
    monthly_income: float = Field(gt=0, le=1_000_000)
    monthly_debt: float = Field(ge=0, le=1_000_000)
    requested_loan: float = Field(gt=0, le=10_000_000)
    employment_months: int = Field(ge=0, le=1200)
    payment_history: Literal["good", "mixed", "poor", "unknown"]
    evidence: list[EvidenceInput] = Field(default_factory=list, max_length=30)
    scenario: str | None = None

    @model_validator(mode="after")
    def debt_cannot_exceed_income_by_extreme_amount(self):
        if self.monthly_debt > self.monthly_income * 5:
            raise ValueError("Monthly debt cannot exceed five times monthly income.")
        return self


class ReplayInput(BaseModel):
    evidence: list[EvidenceInput] = Field(default_factory=list, max_length=30)
    note: str = Field(default="", max_length=500)


class FeedbackInput(BaseModel):
    actual_outcome: Outcome
    note: str = Field(default="", max_length=1000)


class PolicyUpdate(BaseModel):
    minimum_income: float = Field(gt=0, le=1_000_000)
    maximum_debt_to_income: float = Field(gt=0, le=1)
    minimum_employment_months: int = Field(ge=0, le=1200)
    reject_on_poor_payment_history: bool
    max_evidence_age_days: int = Field(default=90, ge=1, le=3650)
    note: str = Field(default="", max_length=300)


class LoginInput(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    remember: bool = True


class RegisterInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    role: str = Field(default="Decision auditor", min_length=2, max_length=64)
    remember: bool = True

    @model_validator(mode="after")
    def validate_fields(self):
        cleaned_email = self.email.strip().lower()
        if "@" not in cleaned_email or "." not in cleaned_email.split("@", 1)[-1]:
            raise ValueError("Enter a valid email address.")
        if not self.name.strip():
            raise ValueError("Name cannot be blank.")
        return self


class ProfileUpdateInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    role: str = Field(min_length=2, max_length=64)

    @field_validator("name", "role")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Must be at least 2 characters.")
        return cleaned


class PasswordChangeInput(BaseModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
