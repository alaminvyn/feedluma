from hashlib import sha256
import json
import re
from pathlib import Path
import sys
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
NOW = 1797508800
EXPIRY = NOW + 3600
DECISION = "b" * 64
SAMPLE_PDF = b"%PDF- Feedluma isolated test fixture"
ALL_MATCH = dict.fromkeys(("definition", "methodology", "scope", "units", "intended_use", "lineage"), "MATCH")


@pytest.fixture(params=("adjudicator", "adjudicator_v2"), ids=("v1", "v2"))
def protocol(request, direct_deploy, direct_vm, direct_alice, direct_bob, direct_charlie, monkeypatch):
    version = request.param
    direct_vm.sender = direct_alice
    direct_vm.chain_id = 4221
    direct_vm.warp("2026-12-17T12:00:00Z")
    adjudicator = direct_deploy(str(ROOT / f"contracts/{version}.py"), direct_bob)
    import genlayer as gl
    a_address = gl.Address("0x0000000000000000000000000000000000000101")
    r_address = gl.Address("0x0000000000000000000000000000000000000102")
    policy = json.loads(adjudicator.identity())["policy_digest"]
    # Each GenVM contract has an isolated storage root. Direct mode uses one
    # process, so give the registry a separate VM storage manager.
    from gltest.direct import wasi_mock
    from gltest.direct.loader import deploy_contract
    from gltest.direct.vm import VMContext
    registry_vm = VMContext()
    registry_vm.sender = direct_alice
    registry_vm.warp("2026-12-17T12:00:00Z")
    monkeypatch.setattr(gl.contract, "__known_contract__", None)
    registry = deploy_contract(ROOT / "contracts/activation_registry.py", registry_vm, a_address, policy)
    wasi_mock.set_vm(direct_vm)
    calls = []
    marker = {"grant_final": False, "finalized_decisions": {}}
    module = sys.modules[type(adjudicator).__module__]

    class Proxy:
        def view(self, *, state):
            assert state is gl.contract.StorageView.LATEST_FINALIZED
            return SimpleNamespace(identity=registry.identity, active_route=registry.active_route,
                                   grant=lambda did: registry.grant(did) if marker["grant_final"] else "null",
                                   decision=lambda did: json.dumps(marker["finalized_decisions"].get(did)))

        def emit(self, *, on):
            return SimpleNamespace(receive_grant=lambda *args: calls.append((on, args)))

    monkeypatch.setattr(gl.contract, "get_at", lambda _: Proxy())
    monkeypatch.setattr(gl.message, "contract_address", a_address)
    adjudicator.bind_registry(r_address)
    return SimpleNamespace(
        adjudicator=adjudicator, registry=registry, direct_vm=direct_vm, controller=direct_alice,
        agent=direct_bob, outsider=direct_charlie, calls=calls, marker=marker,
        a_address=a_address, policy=policy, module=module, gl=gl, monkeypatch=monkeypatch,
        v2=version == "adjudicator_v2",
    )


def mock_observation(p, source, *, value="99.4", findings=None, status=200, empty=False,
                     observation=None, pdf=SAMPLE_PDF, pin_override=None, model=True):
    series, indicator, year, upstream, _, summary = p.module.SOURCES[source]
    metadata = pin_override or sha256(pdf).hexdigest()
    p.monkeypatch.setitem(p.module.SOURCES, source, (series, indicator, year, upstream, metadata, summary))
    data_url, metadata_url = p.module.urls(source)
    description = "Population with electricity access" if "cooking" not in source else "Clean cooking"
    observation = observation or {
        "area": "50", "description": description, "indicator": indicator, "lineage": upstream,
        "location": "ALLAREA", "metadata_sha256": metadata, "nature": "C", "series": series,
        "units": "PERCENT", "value": value, "year": year,
    }
    row = {
        "series": observation["series"], "indicator": [observation["indicator"]],
        "geoAreaCode": observation["area"], "geoAreaName": "Bangladesh",
        "timePeriodStart": observation["year"], "source": observation["lineage"],
        "attributes": {"Units": observation["units"], "Nature": observation["nature"]},
        "dimensions": {"Location": observation["location"], "Reporting Type": "G"},
        "seriesDescription": observation["description"], "value": observation["value"],
    }
    p.direct_vm.mock_web(re.escape(data_url), {
        "response": {"status": status, "headers": {}, "body": json.dumps({
            "totalPages": 0 if empty else 1, "totalElements": 0 if empty else 1,
            "data": [] if empty else [row],
        }).encode()}, "method": "GET",
    })
    if status == 200 and not empty:
        p.direct_vm.mock_web(re.escape(metadata_url), {
            "response": {"status": 200, "headers": {}, "body": pdf}, "method": "GET",
        })
        if model and (not p.v2 or source == "un-electricity"):
            if findings is None:
                findings = {key: "MATCH" for key in p.module.SEMANTIC_CHECKS} if p.v2 else ALL_MATCH
            p.direct_vm.mock_llm("Classify a proposed data source", json.dumps(json.dumps(findings)))
    return p.module.digest(observation)


def submit(p, source, expected, nonce="a" * 32, version=0, expiry=EXPIRY):
    return p.adjudicator.propose(source, expected, version, expiry, nonce)


def read_decision(p, decision):
    return json.loads(p.adjudicator.decision(decision))


def revert(p, message):
    return p.direct_vm.expect_revert(message)


def registry_grant(p, decision=DECISION, **fields):
    fields = {"policy_digest": p.policy, "source": "un-electricity", "evidence_digest": "c" * 64,
              "expected_version": 0, "expiry": EXPIRY, **fields}
    p.marker["finalized_decisions"][decision] = {"id": decision, "verdict": "COMPATIBLE", **fields}
    p.registry.receive_grant(decision, **fields)


def test_compatible_grant_releases_only_after_finalized_message(protocol):
    p = protocol
    p.direct_vm.sender = p.agent
    expected = mock_observation(p, "un-electricity")
    decision = submit(p, "un-electricity", expected)
    assert read_decision(p, decision)["verdict"] == "COMPATIBLE"
    assert p.direct_vm.run_validator()
    assert len(p.calls) == 1
    phase, args = p.calls[0]
    assert phase == "finalized"
    assert args == (decision, p.policy, "un-electricity", expected, 0, EXPIRY)

    p.direct_vm.sender = p.controller
    with revert(p, "GRANT_NOT_AVAILABLE"):
        p.registry.activate(decision)
    p.direct_vm.sender = p.a_address
    with revert(p, "GRANT_DECISION_NOT_FINALIZED_OR_ELIGIBLE"):
        p.registry.receive_grant(*args)
    p.marker["finalized_decisions"][decision] = {**read_decision(p, decision), "verdict": "INCONCLUSIVE"}
    with revert(p, "GRANT_DECISION_NOT_FINALIZED_OR_ELIGIBLE"):
        p.registry.receive_grant(*args)
    p.marker["finalized_decisions"][decision] = read_decision(p, decision)
    p.registry.receive_grant(*args)
    p.direct_vm.sender = p.controller
    with revert(p, "GRANT_NOT_FINALIZED"):
        p.registry.activate(decision)
    assert json.loads(p.registry.active_route())["source"] == "world-bank"
    p.marker["grant_final"] = True
    p.registry.activate(decision)
    route = json.loads(p.registry.active_route())
    assert (route["source"], route["version"], route["decision_id"]) == ("un-electricity", 1, decision)
    assert json.loads(p.registry.grant(decision))["consumed"]
    assert [item["version"] for item in json.loads(p.registry.recent_routes(0))] == [1, 0]
    with revert(p, "GRANT_NOT_AVAILABLE"):
        p.registry.activate(decision)


def test_negatives_fail_closed_even_with_model_approval(protocol):
    p = protocol
    expected = mock_observation(p, "un-cooking", value="27")
    decision = submit(p, "un-cooking", expected)
    record = read_decision(p, decision)
    assert record["verdict"] == "INCOMPATIBLE"
    assert record["findings"]["definition"] == "MISMATCH"
    assert p.direct_vm.run_validator()
    assert p.calls == []


def test_genuine_empty_envelope(protocol):
    p = protocol
    mock_observation(p, "un-coverage", empty=True)
    result = read_decision(p, submit(p, "un-coverage", ""))
    assert result["verdict"] == "INCONCLUSIVE"
    assert result["code"] == "NO_OBSERVATION"
    assert p.direct_vm.run_validator()
    assert p.calls == []


def test_digest_drift_cannot_grant(protocol):
    p = protocol
    mock_observation(p, "un-electricity")
    result = read_decision(p, submit(p, "un-electricity", "e" * 64))
    assert result["code"] == "EVIDENCE_CHANGED"
    assert result["verdict"] == "INCONCLUSIVE"
    assert p.calls == []


def test_malformed_model_cannot_grant(protocol):
    p = protocol
    expected = mock_observation(p, "un-electricity", findings={"definition": "MATCH"})
    result = read_decision(p, submit(p, "un-electricity", expected))
    assert result["code"] == ("INSUFFICIENT_MATCH" if p.v2 else "MODEL_OUTPUT_INVALID")
    assert p.calls == []


def test_validator_independently_rejects_different_judgment_and_evidence(protocol):
    p = protocol
    expected = mock_observation(p, "un-electricity")
    decision = submit(p, "un-electricity", expected)
    actual = read_decision(p, decision)
    keys = ("evidence_status", "evidence", "findings") if p.v2 else (
        "verdict", "code", "findings", "evidence", "evidence_digest")
    forged = {key: actual[key] for key in keys}
    forged["findings"] = {**forged["findings"], "methodology": "UNKNOWN"}
    assert not p.direct_vm.run_validator(leader_result=p.module.canonical(forged))
    p.direct_vm.clear_mocks()
    mock_observation(p, "un-electricity", value="99.3")
    assert not p.direct_vm.run_validator()


def test_failed_consensus_cannot_write_or_emit(protocol):
    p = protocol
    def fail(*_):
        raise p.gl.vm.UserError("CONSENSUS_FAILED")
    p.monkeypatch.setattr(p.gl.vm, "run_nondet", fail)
    with revert(p, "CONSENSUS_FAILED"):
        submit(p, "un-electricity", "b" * 64)
    assert json.loads(p.adjudicator.recent_decisions(0)) == []
    assert p.calls == []


def test_proposal_authorization_stale_expiry_and_replay(protocol):
    p = protocol
    p.direct_vm.sender = p.outsider
    with revert(p, "PROPOSER_NOT_AUTHORIZED"):
        submit(p, "un-electricity", "b" * 64)
    p.direct_vm.sender = p.controller
    with revert(p, "ROUTE_VERSION_CHANGED"):
        submit(p, "un-electricity", "b" * 64, version=1)
    with revert(p, "INVALID_EXPIRY"):
        submit(p, "un-electricity", "b" * 64, expiry=NOW)
    mock_observation(p, "un-coverage", empty=True)
    submit(p, "un-coverage", "")
    with revert(p, "NONCE_USED"):
        submit(p, "un-coverage", "")
    assert len(json.loads(p.adjudicator.recent_decisions(0))) == 1
    with revert(p, "BIND_NOT_ALLOWED"):
        p.adjudicator.bind_registry(p.a_address)


@pytest.mark.parametrize(("fields", "error"), [
    ({"policy_digest": "e" * 64}, "GRANT_POLICY_MISMATCH"),
    ({"source": "un-cooking"}, "GRANT_POLICY_MISMATCH"),
    ({"expected_version": 1}, "GRANT_STALE_OR_EXPIRED"),
    ({"expiry": NOW}, "GRANT_STALE_OR_EXPIRED"),
])
def test_registry_rejects_invalid_grants(protocol, fields, error):
    p = protocol
    p.direct_vm.sender = p.a_address
    with revert(p, error):
        registry_grant(p, **fields)
    assert p.registry.grant(DECISION) == "null"


def test_registry_denies_replay_other_caller_stale_and_expired(protocol):
    p = protocol
    with revert(p, "GRANT_SENDER_NOT_ADJUDICATOR"):
        registry_grant(p)
    p.direct_vm.sender = p.a_address
    registry_grant(p)
    with revert(p, "INVALID_OR_DUPLICATE_GRANT"):
        registry_grant(p)
    still_pending = "f" * 64
    expired = "d" * 64
    registry_grant(p, still_pending)
    registry_grant(p, expired, expiry=NOW + 200)
    p.marker["grant_final"] = True
    p.direct_vm.sender = p.outsider
    with revert(p, "CONTROLLER_REQUIRED"):
        p.registry.activate(DECISION)
    p.direct_vm.sender = p.controller
    p.direct_vm.warp("2026-12-17T12:05:00Z")
    with revert(p, "GRANT_STALE_OR_EXPIRED"):
        p.registry.activate(expired)
    p.registry.activate(DECISION)
    with revert(p, "GRANT_STALE_OR_EXPIRED"):
        p.registry.activate(still_pending)
    assert len(json.loads(p.registry.recent_routes(0))) == 2


@pytest.mark.parametrize("protocol", ["adjudicator_v2"], indirect=True)
@pytest.mark.parametrize(("case", "source", "verdict"), [
    ("compatible_proposal", "un-electricity", "COMPATIBLE"),
    ("cooking_proposal", "un-cooking", "INCOMPATIBLE"),
    ("coverage_proposal", "un-coverage", "INCONCLUSIVE"),
])
def test_v2_replays_clarke_scenarios_with_five_independent_validators(protocol, case, source, verdict, monkeypatch):
    import os

    p = protocol
    checkpoint = json.loads((ROOT / "docs/live-verification/clarke-2026-12-17.json").read_text())
    prior = checkpoint[case]
    historical = prior.get("leader_output") or prior["read_only_diagnosis"]["leader_consensus_output"]
    observation = historical["evidence"]
    empty = source == "un-coverage"
    model_judgment = {"definition": "MATCH", "methodology": "MATCH"}

    if empty:
        def inputs(_):
            mock_observation(p, source, empty=True)
            return ""
    else:
        assert p.module.digest(observation) == historical["evidence_digest"]
        pdf_dir = os.environ.get("FEEDLUMA_V2_PINNED_PDFS")
        pdf = (Path(pdf_dir) / (observation["indicator"] + ".pdf")).read_bytes() if pdf_dir else SAMPLE_PDF
        if pdf_dir:
            assert sha256(pdf).hexdigest() == observation["metadata_sha256"]
        material = {**observation, "metadata_sha256": sha256(pdf).hexdigest()}

        def inputs(index):
            return mock_observation(p, source, observation=material, pdf=pdf,
                                    findings={**model_judgment, "diagnostic": f"independent response {index}"})

    if source != "un-electricity":
        monkeypatch.setattr(p.gl.nondet, "exec_prompt",
                            lambda *args, **kwargs: pytest.fail("deterministic path invoked the model"))
    existing_verdict = historical["verdict"]
    if source == "un-electricity":
        assert existing_verdict == "INCONCLUSIVE"
    expected = inputs(0)
    decision = read_decision(p, submit(p, source, expected))
    assert decision["verdict"] == verdict
    assert "diagnostic" not in decision and "independent response" not in json.dumps(decision)
    if empty or os.environ.get("FEEDLUMA_V2_PINNED_PDFS"):
        assert decision["evidence_digest"] == historical["evidence_digest"]
    if source == "un-electricity":
        assert decision["findings"]["lineage"] == decision["findings"]["intended_use"] == "MATCH"
    if empty:
        assert decision["code"] == "NO_OBSERVATION"

    for validator_index in range(1, 6):
        p.direct_vm.clear_mocks()
        assert inputs(validator_index) == expected
        assert p.direct_vm.run_validator(), f"validator {validator_index} disagreed"
    assert len(p.calls) == (1 if verdict == "COMPATIBLE" else 0)


@pytest.mark.parametrize("protocol", ["adjudicator_v2"], indirect=True)
@pytest.mark.parametrize("changed", ["definition", "methodology", "publisher_timeout", "metadata", "lineage"])
def test_v2_independent_validator_rejects_material_disagreement(protocol, changed):
    p = protocol
    expected = mock_observation(p, "un-electricity")
    submit(p, "un-electricity", expected)
    p.direct_vm.clear_mocks()
    if changed in p.module.SEMANTIC_CHECKS:
        findings = dict.fromkeys(p.module.SEMANTIC_CHECKS, "MATCH")
        findings[changed] = "UNKNOWN"
        mock_observation(p, "un-electricity", findings=findings)
    elif changed == "publisher_timeout":
        mock_observation(p, "un-electricity", status=503)
    elif changed == "metadata":
        mock_observation(p, "un-electricity", pdf=b"%PDF- changed metadata", pin_override=sha256(SAMPLE_PDF).hexdigest(),
                         model=False)
    else:
        mock_observation(p, "un-electricity", model=False)
        data_url, _ = p.module.urls("un-electricity")
        p.direct_vm.clear_mocks()
        p.direct_vm.mock_web(re.escape(data_url), {"status": 200, "body": json.dumps({
            "totalPages": 1, "totalElements": 1, "data": [{
                "dimensions": {"Location": "ALLAREA", "Reporting Type": "G"},
                "series": "EG_ACS_ELEC", "indicator": ["7.1.1"], "geoAreaCode": "50",
                "geoAreaName": "Bangladesh", "timePeriodStart": 2022, "source": "unverified publisher",
                "attributes": {"Units": "PERCENT", "Nature": "C"},
            }],
        })})
    assert not p.direct_vm.run_validator()


@pytest.mark.parametrize("protocol", ["adjudicator_v2"], indirect=True)
@pytest.mark.parametrize("response", [
    {"definition": "MATCH", "methodology": ["MATCH"]},
    {"definition": "MATCH", "methodology": "MATCH", "lineage": "MATCH"},
    {"definition": "MATCH", "methodology": "MATCH", "diagnostic": "x" * 513},
])
def test_v2_invalid_model_cannot_override_or_grant(protocol, response):
    p = protocol
    expected = mock_observation(p, "un-electricity", findings=response)
    decision = read_decision(p, submit(p, "un-electricity", expected))
    assert decision["verdict"] == "INCONCLUSIVE"
    assert decision["findings"]["definition"] == decision["findings"]["methodology"] == "UNKNOWN"
    assert p.calls == []


@pytest.mark.parametrize("protocol", ["adjudicator_v2"], indirect=True)
def test_v2_rejects_tampering_with_any_canonical_finding_or_evidence(protocol):
    p = protocol
    confirmed = read_decision(p, submit(p, "un-electricity", mock_observation(p, "un-electricity")))
    canonical = {key: confirmed[key] for key in ("evidence_status", "evidence", "findings")}
    for key in p.module.CHECKS:
        changed = {**canonical, "findings": {**canonical["findings"], key: "UNKNOWN"}}
        assert not p.direct_vm.run_validator(leader_result=p.module.canonical(changed)), key
    changed = {**canonical, "evidence_status": "EVIDENCE_UNVERIFIED"}
    assert not p.direct_vm.run_validator(leader_result=p.module.canonical(changed))
    changed = {**canonical, "evidence": {**canonical["evidence"], "value": "99.3"}}
    assert not p.direct_vm.run_validator(leader_result=p.module.canonical(changed))
    assert p.direct_vm.run_validator()
