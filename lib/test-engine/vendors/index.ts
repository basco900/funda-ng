import type { VendorId } from "../types";
import { smeplug } from "./smeplug";
import { absvendor } from "./absvendor";
import { maskawasub } from "./maskawasub";
import { twinsdata } from "./twinsdata";

export const vendors = {
  smeplug,
  absvendor,
  maskawasub,
  twinsdata,
} as const;

export function getVendor(id: VendorId) {
  const vendor = vendors[id];
  if (!vendor) throw new Error(`Unknown vendor: ${id}`);
  return vendor;
}
