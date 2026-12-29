import "server-only";

import type { ServiceType, VendorId } from "../test-engine/types";
import { getVendor, vendors } from "../test-engine/vendors";

const offStatuses = new Set(["disabled", "down", "maintenance"]);

/** An admin turned this supplier off, so nothing automatic may use it or turn it back on. */
export function isSupplierOff(status: string): boolean {
  return offStatuses.has(status);
}

export function isVendorId(slug: string): slug is VendorId {
  return Object.hasOwn(vendors, slug);
}

/** Whether Funda can send this supplier an order now: it is switched on, sells the service, and has its API keys. */
export function isVendorActive(provider: { status: string } | null | undefined, slug: string, service: ServiceType): boolean {
  if (!provider || isSupplierOff(provider.status) || !isVendorId(slug)) return false;
  const vendor = getVendor(slug);
  return vendor.services.includes(service) && vendor.isConfigured();
}
