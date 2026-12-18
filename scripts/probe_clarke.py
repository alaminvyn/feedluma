"""Read-only Clarke RPC probes for source validation and fee-profile collection."""

import argparse
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
import re
import urllib.request

import rlp
from genlayer_py.abi import calldata
from genlayer_py.abi.transactions import serialize
from genlayer_py.contracts.utils import make_calldata_object
from genlayer_py.types import CalldataAddress

RPC = "https://rpc.clarke.genlayer.com"
GENESIS = "0x17d89764d4f4f963158fc4c5e8f2cb670c2837740b35f37081c12860c3df97e4"
ACCOUNT = "0x" + ("00" * 19) + "01"
ZERO = "0x" + "00" * 20
CONTROLLER_PROBE = "0x" + ("00" * 19) + "02"
ROOT = Path(__file__).resolve().parents[1]


def rpc(method, params):
    request = urllib.request.Request(
        RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
        {"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
    )
    with urllib.request.urlopen(request, timeout=18) as response:
        answer = json.load(response)
    if "error" in answer:
        raise ValueError(answer["error"])
    return answer["result"]


def verify_network():
    if rpc("eth_chainId", []) != "0x107d" or rpc("eth_getBlockByNumber", ["0x0", False])["hash"] != GENESIS:
        raise ValueError("Unexpected Clarke chain identity")


def dry_run():
    for filename, args in [
        ("adjudicator.py", [CalldataAddress(ZERO)]),
        ("activation_registry.py", [CalldataAddress(CONTROLLER_PROBE), "f" * 64]),
    ]:
        code = (ROOT / "contracts" / filename).read_bytes()
        arguments = calldata.encode(make_calldata_object(args=args))
        result = rpc("gen_call", [{
            "type": "deploy", "from": ACCOUNT, "to": ZERO,
            "data": serialize([code, arguments, b"\x00"]),
        }])
        print(filename, result["status"], sha256(code).hexdigest())
        if result["status"]["code"] != 0:
            print(result.get("stderr", ""))
            raise ValueError("Clarke GenVM simulation failed")


def transaction_id(value):
    if not re.fullmatch(r"0x[\da-fA-F]{64}", value):
        raise argparse.ArgumentTypeError("Expected a GenLayer transaction ID")
    return value


def address(value):
    if not re.fullmatch(r"0x[\da-fA-F]{40}", value) or value == ZERO:
        raise argparse.ArgumentTypeError("Expected an Intelligent Contract address")
    return value.lower()


def measure_profile(args):
    from gltest.fees.profile import FeeProfileCollector

    methods = {"bind_registry": args.adjudicator, "propose": args.adjudicator,
               "receive_grant": args.registry, "activate": args.registry}
    collector = FeeProfileCollector()
    source_hashes = {}
    for role, contract in (("adjudicator", args.adjudicator), ("registry", args.registry)):
        code = rpc("gen_getContractCode", [{"address": contract, "status": "finalized"}])
        source = bytes.fromhex(code[2:]) if code.startswith("0x") else b64decode(code, validate=True)
        actual = sha256(source).hexdigest()
        filename = "adjudicator.py" if role == "adjudicator" else "activation_registry.py"
        if actual != sha256((ROOT / "contracts" / filename).read_bytes()).hexdigest():
            raise ValueError(f"{role} deployed code differs from the inspected source")
        source_hashes[role] = actual
    seen = {method: [] for method in methods}
    funded = {method: {"executionBudgetPerRound": 0, "totalMessageFees": 0} for method in methods}
    for tx_id in dict.fromkeys(args.tx):
        result = rpc("gen_getTransactionReceipt", [{"txId": tx_id}])
        if result["status"] != 7 or result["txExecutionResult"] != 1 or result["result"] != 1:
            raise ValueError(f"Receipt lacks finalized successful execution: {tx_id}")
        call = calldata.decode(rlp.decode(bytes.fromhex(result["txCallData"].removeprefix("0x")))[0])
        method = call.get("method", call.get(""))
        if method not in methods or result["recipient"].lower() != methods[method]:
            raise ValueError(f"Receipt does not match a configured Feedluma method: {tx_id}")
        collector.record_method(method, result)
        seen[method].append(tx_id)
        for field in funded[method]:
            funded[method][field] = max(funded[method][field], int(result["fees"]["distribution"][field]))
    profile = collector.build_profile("testnet-clarke", 1.25, 4221)
    if any(not profile["methods"].get(method) for method in methods):
        raise ValueError("A finalized measurement is required for binding, proposal, grant and activation")
    if int(profile["methods"]["propose"]["totalMessageFees"]) <= 0:
        raise ValueError("No successful internal grant cost was measured")
    for method, budgets in funded.items():
        for field, budget in budgets.items():
            profile["methods"][method][field] = str(max(budget, int(profile["methods"][method][field])))
    profile.update({"adjudicator": args.adjudicator, "registry": args.registry,
                    "source_hashes": source_hashes, "receipts": seen})
    print(json.dumps(profile, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("dry-run")
    profile = commands.add_parser("profile")
    profile.add_argument("--adjudicator", type=address, required=True)
    profile.add_argument("--registry", type=address, required=True)
    profile.add_argument("--tx", type=transaction_id, action="append", required=True)
    arguments = parser.parse_args()
    verify_network()
    if arguments.command == "dry-run":
        dry_run()
    else:
        measure_profile(arguments)
