import type { Rng, IdFactory } from '../rng.ts';
import type { SeedCustomer, SeedDevice } from '../types.ts';
import { BROWSERS, DEVICE_TYPES, ID_SHAPES, MS_PER_DAY, VOLUMES } from '../world.ts';

export interface DeviceAssignment {
  devices: SeedDevice[];
  devicesByCustomer: Map<string, string[]>;
}

/**
 * Devices, and which customers use them.
 *
 * Sharing is deliberately capped at two customers per device. Real households and small
 * offices do share a device, so a flat one-device-per-customer world would make the
 * device-sharing rule trivially correct; three or more customers on one device stays
 * genuinely unusual, which is what the rule keys on.
 */
export function assignDevices(
  rng: Rng,
  ids: IdFactory,
  anchor: Date,
  customers: SeedCustomer[],
): DeviceAssignment {
  const typeWeights = DEVICE_TYPES.map((entry) => [entry, entry.weight] as const);
  const devices: SeedDevice[] = [];

  for (let index = 0; index < VOLUMES.devices; index += 1) {
    const kind = rng.weighted(typeWeights);
    const firstSeenDaysAgo = rng.int(1, VOLUMES.days + 200);
    const firstSeenAt = new Date(anchor.getTime() - firstSeenDaysAgo * MS_PER_DAY);
    const lastSeenAt = new Date(
      anchor.getTime() - rng.int(0, Math.max(0, firstSeenDaysAgo - 1)) * MS_PER_DAY,
    );

    devices.push({
      id: ids.next(ID_SHAPES.device.prefix, ID_SHAPES.device.hex),
      fingerprint: `fp_${rng.hex(16)}`,
      type: kind.type,
      os: rng.pick(kind.os),
      browser: rng.pick(BROWSERS),
      firstSeenAt,
      lastSeenAt,
    });
  }

  const devicesByCustomer = new Map<string, string[]>();
  const shuffledCustomers = rng.shuffle(customers);
  const soleOwnerCount = VOLUMES.devices * 2 - customers.length;

  shuffledCustomers.forEach((customer, index) => {
    const deviceIndex =
      index < soleOwnerCount ? index : soleOwnerCount + Math.floor((index - soleOwnerCount) / 2);
    const device = devices[deviceIndex % devices.length];
    if (!device) return;
    devicesByCustomer.set(customer.id, [device.id]);
  });

  return { devices, devicesByCustomer };
}
