"""Validation and currency metadata for user localization settings."""

from __future__ import annotations

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import pycountry
from babel.core import Locale, UnknownLocaleError, get_global

_CURRENCIES = frozenset(get_global("all_currencies")) - {"XXX", "XTS"}
_COUNTRIES = frozenset(country.alpha_2 for country in pycountry.countries)


def validate_currency_code(value: str) -> str:
    code = value.strip().upper()
    if code not in _CURRENCIES:
        raise ValueError("Currency must be a valid ISO 4217 currency code.")
    return code


def validate_country_code(value: str) -> str:
    code = value.strip().upper()
    if code not in _COUNTRIES:
        raise ValueError("Country must be a valid ISO 3166-1 alpha-2 code.")
    return code


def validate_locale(value: str) -> str:
    locale = value.strip()
    try:
        Locale.parse(locale.replace("-", "_"))
    except (ValueError, UnknownLocaleError) as exc:
        raise ValueError("Locale must be a valid BCP 47 language tag.") from exc
    return locale


def validate_timezone(value: str) -> str:
    timezone = value.strip()
    try:
        ZoneInfo(timezone)
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise ValueError("Timezone must be a valid IANA timezone.") from exc
    return timezone
