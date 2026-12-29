import type { CustomerLookup, VerifiedCustomer } from "./types";
import { ProviderRequestError } from "./utils";
import { absvendor, verifyAbsMeter } from "./vendors/absvendor";

/** Looks up who a meter belongs to. No connected supplier can name a smartcard or profile code yet, so those are refused. */
export async function verifyCustomer(input: CustomerLookup): Promise<VerifiedCustomer> {
  if (input.service !== "electricity" || !absvendor.isConfigured()) {
    throw new ProviderRequestError("We can't verify numbers right now. Please try again later.");
  }
  return verifyAbsMeter(input.provider, input.number, input.type ?? "prepaid");
}
