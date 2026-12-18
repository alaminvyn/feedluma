import { abi, createClient, isSuccessful } from "genlayer-js";
import { testnetClarke } from "genlayer-js/chains";

export const chain = testnetClarke;
export const client = createClient({ chain });
export { abi, isSuccessful };
