/** Local wallet journal for the explicitly enabled, capped Clarke verification run. */
export const stageAccount = import.meta.env.VITE_FEEDLUMA_LOCAL_CONTROLLER ?? "";
export const stageBudget = 250000000000000000n;
export const deploymentDeposits = 6000000000036858n;
const stageJournalKey = "feedluma-clarke-deposits-v1";

type Journal = Record<string, { deposit: string; evm: string }>;

function readJournal(): Journal {
  return JSON.parse(localStorage.getItem(stageJournalKey) ?? "{}") as Journal;
}

export function stageRemaining(): bigint {
  return Object.values(readJournal()).reduce((balance, row) => balance - BigInt(row.deposit),
    stageBudget - deploymentDeposits);
}

export function recordStageDeposit(evm: string, deposit: bigint) {
  const journal = readJournal();
  if (journal[evm]) {
    if (BigInt(journal[evm].deposit) !== deposit) throw Error("Existing wallet hash has a different quoted deposit.");
    return;
  }
  journal[evm] = { evm, deposit: deposit.toString() };
  localStorage.setItem(stageJournalKey, JSON.stringify(journal));
}

export const commissioningActivation = import.meta.env.DEV &&
  import.meta.env.VITE_FEEDLUMA_LOCAL_ACTIVATION_QUOTE === "1" && /^0x[0-9a-f]{40}$/i.test(stageAccount);
