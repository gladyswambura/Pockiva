"""Encryption helpers for opt-in recovery-key escrow."""

from __future__ import annotations

import base64
import binascii
import hashlib
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings


class RecoveryEscrowUnavailable(Exception):
    pass


def is_local_recovery_environment() -> bool:
    return settings.app_env.strip().lower() in {"local", "development", "dev", "test"}


def _encryption_key() -> bytes:
    secret = settings.recovery_escrow_key
    if not secret and is_local_recovery_environment():
        secret = settings.jwt_secret
    if not secret or (not is_local_recovery_environment() and len(secret.encode("utf-8")) < 32):
        raise RecoveryEscrowUnavailable
    return hashlib.sha256(b"pockiva-recovery-escrow-v1:" + secret.encode("utf-8")).digest()


def encrypt_recovery_code(user_id: str, recovery_code: str) -> bytes:
    try:
        raw_key = base64.b64decode(recovery_code, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Recovery code must be valid base64.") from exc
    if len(raw_key) != 32:
        raise ValueError("Recovery code must contain a 256-bit key.")

    nonce = os.urandom(12)
    ciphertext = AESGCM(_encryption_key()).encrypt(nonce, raw_key, user_id.encode("utf-8"))
    return nonce + ciphertext


def decrypt_recovery_code(user_id: str, encrypted_key: bytes) -> str:
    if len(encrypted_key) < 29:
        raise InvalidTag
    nonce, ciphertext = encrypted_key[:12], encrypted_key[12:]
    raw_key = AESGCM(_encryption_key()).decrypt(nonce, ciphertext, user_id.encode("utf-8"))
    return base64.b64encode(raw_key).decode("ascii")
