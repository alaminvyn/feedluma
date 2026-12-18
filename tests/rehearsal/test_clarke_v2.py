"""Local GLSim committee and cross-contract rehearsal. No RPC server or credentials."""

from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
from glsim.consensus import run_consensus
from glsim.engine import SimEngine
from glsim.state import StateStore, TxStatus

ROOT = Path(__file__).resolve().parents[2]
CONTROLLER = "0x" + "12" * 20
ADJUDICATOR = ROOT / "contracts/adjudicator_v2.py"
REGISTRY = ROOT / "contracts/activation_registry.py"
FIXTURE_TIME = "2026-12-17T12:00:00Z"
EXPIRY = 1797512400


def test_clarke_v2_committee_and_registry():
    checkpoint = json.loads((ROOT / "docs/live-verification/clarke-2026-12-17.json").read_text())
    recorded = {
        "un-electricity": checkpoint["compatible_proposal"]["read_only_diagnosis"]["leader_consensus_output"],
        "un-cooking": checkpoint["cooking_proposal"]["leader_output"],
        "un-coverage": checkpoint["coverage_proposal"]["finalized_decision"],
    }
    calls = Counter()
    documents = {}
    judgments = iter(())

    def web(request):
        url = request["url"]
        calls[url] += 1
        return {"ok": {"response": {"status": 200, "headers": {}, "body": documents[url]}}}

    def model(request):
        calls["model"] += 1
        methodology = next(judgments)
        return {"ok": json.dumps({"definition": "MATCH", "methodology": methodology,
                                  "diagnostic": f"isolated evaluation {calls['model']}"})}

    engine = SimEngine(StateStore(chain_id=4221, seed="feedluma-v2"), web_handler=web, llm_handler=model)
    engine.activate()
    try:
        engine.vm.warp(FIXTURE_TIME)
        address, adjudicator = engine.deploy(str(ADJUDICATOR), ["0x" + "00" * 20], sender=CONTROLLER)
        from genlayer import Address, calldata, contract, vm

        policy_hash = json.loads(adjudicator.identity())["policy_digest"]
        registry, _ = engine.deploy(str(REGISTRY), [Address(address), policy_hash], sender=CONTROLLER)

        # GLSim drains messages immediately and treats views as one state.
        # Delay delivery until committee acceptance and explicitly model the
        # finalized parent and child views at the real GenVM call boundary.
        drain = engine._drain_post_queue
        engine._drain_post_queue = lambda: None
        hook = engine.vm._gl_call_hook
        parent_final = child_final = False
        phases = []

        def finality_hook(context, request):
            message = request.get("EmitInternalMessage")
            view = request.get("CallContract")
            for call in (message, view):
                if call and "" in call["calldata"]:
                    # GLSim 0.30.2 expects the legacy method key. The V0.4
                    # runner sends the method name under the empty key.
                    call["calldata"]["method"] = call["calldata"].pop("")
            if message:
                phases.append(message["on"])
            if view:
                assert view["storage_view"] == contract.StorageView.LATEST_FINALIZED.value
                method = view["calldata"]["method"]
                if (method == "decision" and not parent_final) or (method == "grant" and not child_final):
                    return b"\x00" + calldata.encode("null")
            return hook(context, request)

        engine.vm._gl_call_hook = finality_hook
        engine.call_method(address, "bind_registry", [Address(registry)], sender=CONTROLLER)
        module = __import__(type(adjudicator).__module__)

        def prepare(source):
            calls.clear()
            history = recorded[source]
            material = dict(history["evidence"])
            data_url, metadata_url = module.urls(source)
            if source == "un-coverage":
                documents[data_url] = b'{"data":[],"totalElements":0,"totalPages":0}'
                return ""
            series, indicator, year, upstream, pin, summary = module.SOURCES[source]
            pdf_dir = os.environ.get("FEEDLUMA_V2_PINNED_PDFS")
            if pdf_dir:
                pdf = (Path(pdf_dir) / (indicator + ".pdf")).read_bytes()
                assert sha256(pdf).hexdigest() == pin
                assert module.digest(material) == history["evidence_digest"]
            else:
                pdf = b"%PDF- isolated GLSim fixture"
                pin = sha256(pdf).hexdigest()
                module.SOURCES[source] = (series, indicator, year, upstream, pin, summary)
                material["metadata_sha256"] = pin
            documents[metadata_url] = pdf
            row = {
                "series": series, "indicator": [indicator], "geoAreaCode": "50",
                "geoAreaName": "Bangladesh", "timePeriodStart": year, "source": upstream,
                "seriesDescription": material["description"], "value": material["value"],
                "attributes": {"Nature": material["nature"], "Units": "PERCENT"},
                "dimensions": {"Location": "ALLAREA", "Reporting Type": "G"},
            }
            documents[data_url] = json.dumps({"data": [row], "totalElements": 1, "totalPages": 1}).encode()
            return module.digest(material)

        def propose(source, nonce, model_results=()):
            nonlocal judgments
            evidence_digest = prepare(source)
            judgments = iter(model_results)

            def execute():
                value = engine.call_method(address, "propose", [source, evidence_digest, 0, EXPIRY, nonce],
                                           sender=CONTROLLER)
                return value, calldata.encode(value)

            result = run_consensus(engine, execute, num_validators=5, max_rotations=1)
            assert calls[module.urls(source)[0]] == 6
            assert calls[module.urls(source)[1]] == (0 if source == "un-coverage" else 6)
            assert calls["model"] == (6 if source == "un-electricity" else 0)
            print(source, result.status.name, result.votes)
            return result

        def decision(proposal_id):
            return json.loads(engine.call_method(address, "decision", [proposal_id]))

        def attempt_activation(proposal_id):
            return engine.call_method(registry, "activate", [proposal_id], sender=CONTROLLER)

        # Different semantic judgments force majority disagreement and rollback.
        positive_nonce = "3" * 32
        failed = propose("un-electricity", positive_nonce, ("MATCH", "UNKNOWN", "UNKNOWN", "MISMATCH", "MATCH", "MATCH"))
        assert failed.status == TxStatus.UNDETERMINED
        assert failed.votes == ["disagree", "disagree", "disagree", "agree", "agree"]
        assert decision(failed.result) is None
        assert json.loads(engine.call_method(address, "recent_decisions", [0])) == []
        assert json.loads(engine.call_method(registry, "grant", [failed.result])) is None
        # GLSim snapshots contract storage but not this auxiliary transport queue.
        assert phases == ["finalized"] and len(engine._post_queue) == 1
        engine._post_queue.clear()
        phases.clear()

        for source, nonce, verdict, code in [
            ("un-coverage", "1" * 32, "INCONCLUSIVE", "NO_OBSERVATION"),
            ("un-cooking", "2" * 32, "INCOMPATIBLE", "POLICY_MISMATCH"),
        ]:
            rejected = propose(source, nonce)
            assert (rejected.status, rejected.error, rejected.votes) == (TxStatus.FINALIZED, None, ["agree"] * 5)
            record = decision(rejected.result)
            assert (record["verdict"], record["code"]) == (verdict, code)
            assert not engine._post_queue
            with pytest.raises(vm.UserError, match="GRANT_NOT_AVAILABLE"):
                attempt_activation(rejected.result)

        # Same nonce after a rolled-back round is valid in the local rehearsal.
        # Three semantic approvals and two dissents reach mock committee majority.
        accepted = propose("un-electricity", positive_nonce, ("MATCH", "MATCH", "MATCH", "UNKNOWN", "MATCH", "MISMATCH"))
        assert (accepted.status, accepted.error) == (TxStatus.FINALIZED, None)
        assert accepted.votes == ["agree", "agree", "disagree", "agree", "disagree"]
        approved_id = accepted.result
        assert decision(approved_id)["verdict"] == "COMPATIBLE"
        assert phases == ["finalized"] and len(engine._post_queue) == 1
        with pytest.raises(vm.UserError, match="GRANT_NOT_AVAILABLE"):
            attempt_activation(approved_id)

        # Inspect the actual child message and exercise the Registry before
        # the parent is visible at finalized state.
        grant_message = engine._post_queue[0]
        with pytest.raises(vm.UserError, match="GRANT_DECISION_NOT_FINALIZED_OR_ELIGIBLE"):
            engine.call_method(registry, "receive_grant", grant_message["args"], sender=grant_message["sender"])
        parent_final = True
        drain()
        grant = json.loads(engine.call_method(registry, "grant", [approved_id]))
        assert grant["evidence_digest"] == decision(approved_id)["evidence_digest"]
        with pytest.raises(vm.UserError, match="GRANT_NOT_FINALIZED"):
            attempt_activation(approved_id)
        assert json.loads(engine.call_method(registry, "active_route"))["source"] == "world-bank"
        child_final = True
        attempt_activation(approved_id)
        route = json.loads(engine.call_method(registry, "active_route"))
        assert (route["version"], route["source"], route["decision_id"]) == (1, "un-electricity", approved_id)
        assert json.loads(engine.call_method(registry, "grant", [approved_id]))["consumed"]
        with pytest.raises(vm.UserError, match="GRANT_NOT_AVAILABLE"):
            attempt_activation(approved_id)
    finally:
        engine.deactivate()
