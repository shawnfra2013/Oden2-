"""Offline prototype for a single scoped access operation; not a live bridge route."""
from dataclasses import dataclass
import re
from threading import Lock
from typing import Callable

OPERATION = "fixture_read"
_ID = re.compile(r"[0-9a-f]{32}")


@dataclass(frozen=True)
class Approval:
    operation: str
    expires_at: int
    state: str


@dataclass(frozen=True)
class Receipt:
    request_id: str
    checked_at: int
    status: str


class AccessFixture:
    """One-process idempotency only; no device, network, or persistent ledger."""

    def __init__(self, clock: Callable[[], int]) -> None:
        self._clock = clock
        self._lock = Lock()
        self._accepted: dict[str, Receipt] = {}

    def run(
        self, request: object, lookup: Callable[[], Approval | None], connector: Callable[[], bool]
    ) -> Receipt:
        with self._lock:
            now = self._clock()
            invalid = Receipt("", now, "invalid")
            if type(request) is not dict or set(request) != {"request_id", "operation", "expires_at"}:
                return invalid
            rid = request["request_id"]
            expiry = request["expires_at"]
            if (
                type(rid) is not str or _ID.fullmatch(rid) is None
                or request["operation"] != OPERATION
                or type(expiry) is not int or not now < expiry <= now + 300
            ):
                return invalid
            if rid in self._accepted:
                return Receipt(rid, now, "duplicate")
            if len(self._accepted) >= 128:
                return Receipt(rid, now, "unavailable")
            try:
                approval = lookup()
            except Exception:
                return Receipt(rid, now, "unavailable")
            if (
                not isinstance(approval, Approval)
                or approval.operation != OPERATION
                or approval.state != "granted"
                or type(approval.expires_at) is not int
                or approval.expires_at <= now
            ):
                return Receipt(rid, now, "denied")
            try:
                status = "complete" if connector() is True else "unavailable"
            except Exception:
                status = "unavailable"
            receipt = Receipt(rid, now, status)
            self._accepted[rid] = receipt
            return receipt


def matches(request_id: str, receipt: Receipt, *, submitted_at: int, now: int) -> bool:
    """Accept only a completed reply for the intended request in its time window."""
    return (
        receipt.status == "complete"
        and receipt.request_id == request_id
        and 0 <= receipt.checked_at - submitted_at <= 300
        and 0 <= now - receipt.checked_at <= 300
        and now - submitted_at <= 300
    )
