import type { CustomerLookup, VerifiedCustomer } from "./types";
import { ProviderRequestError } from "./utils";
import { absvendor, verifyAbsMeter } from "./vendors/absvendor";
import { verifyVtpassCustomer } from "./vendors/vtpass";

/** Looks up who a meter, smartcard or profile code belongs to. ABS Vendor covers meters when VTpass cannot answer. */
export async function verifyCustomer(input: CustomerLookup): Promise<VerifiedCustomer> {
  try {
    return await verifyVtpassCustomer(input);
  } catch (error) {
    const unknownNumber = error instanceof ProviderRequestError && error.definitive;
    if (unknownNumber || input.service !== "electricity" || !absvendor.isConfigured()) throw error;
    return verifyAbsMeter(input.provider, input.number, input.type ?? "prepaid");
  }
}
