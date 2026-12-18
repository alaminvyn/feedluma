# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }

from datetime import datetime, timezone
import json

import genlayer as gl
from genlayer.storage import DynArray, TreeMap
from genlayer.types import Address, u256

ZERO = Address("0x0000000000000000000000000000000000000000")


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def is_digest(value: str) -> bool:
    return len(value) == 64 and all(c in "0123456789abcdef" for c in value)


def now_seconds() -> int:
    moment = datetime.fromisoformat(gl.message.raw["datetime"].replace("Z", "+00:00"))
    delta = moment - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return delta.days * 86400 + delta.seconds


class ActivationRegistry(gl.contract.Contract):
    adjudicator: Address
    controller: Address
    policy_digest: str
    version: u256
    source: str
    grants: TreeMap[str, str]
    consumed: TreeMap[str, bool]
    routes: DynArray[str]

    def __init__(self, adjudicator: Address, policy_digest: str):
        if adjudicator == ZERO or not is_digest(policy_digest):
            raise gl.vm.UserError("INVALID_REGISTRY_IDENTITY")
        self.adjudicator = adjudicator
        self.controller = gl.message.sender_address
        self.policy_digest = policy_digest
        self.version = u256(0)
        self.source = "world-bank"
        self.routes.append(canonical({
            "version": 0, "source": self.source, "decision_id": "", "evidence_digest": "",
            "policy_digest": policy_digest, "time": now_seconds(), "kind": "GENESIS",
        }))

    @gl.public.view
    def identity(self) -> str:
        return canonical({
            "adjudicator": str(self.adjudicator), "controller": str(self.controller),
            "policy_digest": self.policy_digest,
        })

    @gl.public.write
    def receive_grant(self, decision_id: str, policy_digest: str, source: str,
                      evidence_digest: str, expected_version: u256, expiry: u256) -> None:
        if gl.message.sender_address != self.adjudicator:
            raise gl.vm.UserError("GRANT_SENDER_NOT_ADJUDICATOR")
        if decision_id in self.grants or not is_digest(decision_id) or not is_digest(evidence_digest):
            raise gl.vm.UserError("INVALID_OR_DUPLICATE_GRANT")
        if policy_digest != self.policy_digest or source != "un-electricity":
            raise gl.vm.UserError("GRANT_POLICY_MISMATCH")
        if expected_version != self.version or source == self.source or expiry <= now_seconds():
            raise gl.vm.UserError("GRANT_STALE_OR_EXPIRED")
        decision = json.loads(gl.contract.get_at(self.adjudicator).view(
            state=gl.contract.StorageView.LATEST_FINALIZED
        ).decision(decision_id))
        if not decision or (
            decision["id"], decision["verdict"], decision["policy_digest"], decision["source"],
            decision["evidence_digest"], decision["expected_version"], decision["expiry"],
        ) != (
            decision_id, "COMPATIBLE", policy_digest, source,
            evidence_digest, int(expected_version), int(expiry),
        ):
            raise gl.vm.UserError("GRANT_DECISION_NOT_FINALIZED_OR_ELIGIBLE")
        self.grants[decision_id] = canonical({
            "id": decision_id, "policy_digest": policy_digest, "source": source,
            "evidence_digest": evidence_digest, "expected_version": int(expected_version),
            "expiry": int(expiry),
        })

    @gl.public.write
    def activate(self, decision_id: str) -> None:
        if gl.message.sender_address != self.controller:
            raise gl.vm.UserError("CONTROLLER_REQUIRED")
        if decision_id not in self.grants or decision_id in self.consumed:
            raise gl.vm.UserError("GRANT_NOT_AVAILABLE")
        # A grant visible only in decided state cannot authorize activation.
        if gl.contract.get_at(gl.message.contract_address).view(
            state=gl.contract.StorageView.LATEST_FINALIZED
        ).grant(decision_id) == "null":
            raise gl.vm.UserError("GRANT_NOT_FINALIZED")
        grant = json.loads(self.grants[decision_id])
        timestamp = now_seconds()
        if grant["expiry"] <= timestamp or grant["expected_version"] != self.version:
            raise gl.vm.UserError("GRANT_STALE_OR_EXPIRED")
        if grant["policy_digest"] != self.policy_digest or grant["source"] == self.source:
            raise gl.vm.UserError("ROUTE_POLICY_MISMATCH")
        self.consumed[decision_id] = True
        self.version = u256(int(self.version) + 1)
        self.source = grant["source"]
        self.routes.append(canonical({
            "version": int(self.version), "source": self.source, "decision_id": decision_id,
            "policy_digest": self.policy_digest, "evidence_digest": grant["evidence_digest"],
            "time": timestamp, "kind": "ACTIVATION",
        }))

    @gl.public.view
    def grant(self, decision_id: str) -> str:
        if decision_id not in self.grants:
            return "null"
        return canonical({**json.loads(self.grants[decision_id]), "consumed": decision_id in self.consumed})

    @gl.public.view
    def active_route(self) -> str:
        return self.routes[int(self.version)]

    @gl.public.view
    def recent_routes(self, offset: u256) -> str:
        end = max(0, len(self.routes) - int(offset))
        return "[" + ",".join(self.routes[i] for i in range(end - 1, max(-1, end - 13), -1)) + "]"
