import pytest
from babel.numbers import get_currency_precision

from app.core.localization import validate_currency_code


@pytest.mark.parametrize(
    ("currency", "digits"),
    [("KES", 2), ("JPY", 0), ("KWD", 3)],
)
def test_currency_minor_units_follow_iso_metadata(currency: str, digits: int) -> None:
    assert get_currency_precision(validate_currency_code(currency)) == digits


def test_rejects_non_currency_codes() -> None:
    with pytest.raises(ValueError, match="ISO 4217"):
        validate_currency_code("ZZZ")
