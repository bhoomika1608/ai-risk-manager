import type { Scenario } from '../types.ts';
import { scenarioA } from './a-velocity-spike.ts';
import { scenarioB } from './b-new-device-high-value.ts';
import { scenarioC } from './c-linked-accounts.ts';
import { scenarioD } from './d-geo-anomaly.ts';
import { scenarioE } from './e-failure-surge.ts';
import { scenarioF } from './f-chargeback-cluster.ts';

/**
 * The six patterns planted inside normal traffic. Order is fixed: scenario E samples
 * from customers that already exist, so it must run after the account-creating ones.
 */
export const SCENARIOS: readonly Scenario[] = [
  scenarioA,
  scenarioB,
  scenarioC,
  scenarioD,
  scenarioF,
  scenarioE,
] as const;
