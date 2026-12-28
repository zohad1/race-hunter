import { coupon } from './coupon.ts';
import { doctors } from './doctors.ts';
import { ticket } from './ticket.ts';
import { transfer } from './transfer.ts';
import type { Scenario } from './types.ts';

export * from './types.ts';
export const SCENARIOS: [Scenario, ...Scenario[]] = [ticket, coupon, doctors, transfer];
