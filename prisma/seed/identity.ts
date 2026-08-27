import { createHash } from 'node:crypto';
import type { Rng } from './rng.ts';

/**
 * Identity and network derivations for synthetic records.
 *
 * No raw email address or IP is ever stored: the database keeps a masked display form
 * plus a hashed root for entity resolution, and a hashed address plus its /24 network.
 */

const GIVEN_NAMES = [
  'aarav',
  'aditi',
  'ananya',
  'arjun',
  'devika',
  'farhan',
  'gaurav',
  'ishaan',
  'kavya',
  'meera',
  'nikhil',
  'pooja',
  'rahul',
  'riya',
  'sanjay',
  'shreya',
  'tanvi',
  'varun',
  'yash',
  'zara',
  'ayesha',
  'kabir',
  'lakshmi',
  'manav',
  'neha',
  'omkar',
  'priya',
  'rohit',
  'sneha',
  'vikram',
] as const;

const FAMILY_NAMES = [
  'sharma',
  'verma',
  'patel',
  'reddy',
  'iyer',
  'nair',
  'gupta',
  'mehta',
  'kapoor',
  'chowdhury',
  'desai',
  'joshi',
  'malhotra',
  'rao',
  'singh',
  'banerjee',
  'pillai',
  'bhatt',
  'kulkarni',
  'ghosh',
] as const;

const EMAIL_DOMAINS = [
  'gmail.com',
  'outlook.com',
  'yahoo.in',
  'protonmail.com',
  'rediffmail.com',
] as const;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Dot- and plus-normalised local part, hashed. This is the entity-resolution key. */
export function emailRootHash(localPart: string): string {
  const normalised = localPart.toLowerCase().split('+')[0]?.replaceAll('.', '') ?? '';
  return sha256(normalised);
}

/** "p***@g***" — enough to recognise a record, not enough to contact anyone. */
export function maskEmail(localPart: string, domain: string): string {
  return `${localPart.slice(0, 1)}***@${domain.slice(0, 1)}***`;
}

export interface SyntheticEmail {
  localPart: string;
  domain: string;
  masked: string;
  rootHash: string;
}

export function generateEmail(rng: Rng, suffix: number): SyntheticEmail {
  const localPart = `${rng.pick(GIVEN_NAMES)}.${rng.pick(FAMILY_NAMES)}${suffix}`;
  const domain = rng.pick(EMAIL_DOMAINS);
  return {
    localPart,
    domain,
    masked: maskEmail(localPart, domain),
    rootHash: emailRootHash(localPart),
  };
}

export interface NetworkOrigin {
  ipHash: string;
  ipSubnet: string;
}

/** Address ranges that plausibly belong to Indian consumer ISPs. */
const SUBNET_PREFIXES = [49, 103, 106, 117, 122, 152, 157, 182, 202, 223] as const;

export function generateNetworkOrigin(rng: Rng): NetworkOrigin {
  const a = rng.pick(SUBNET_PREFIXES);
  const b = rng.int(0, 255);
  const c = rng.int(0, 255);
  const d = rng.int(1, 254);
  return {
    ipHash: sha256(`${a}.${b}.${c}.${d}`),
    ipSubnet: `${a}.${b}.${c}.0/24`,
  };
}

/** Another address inside a given /24 — how a shared network actually looks. */
export function originWithinSubnet(rng: Rng, subnet: string): NetworkOrigin {
  const [a, b, c] = subnet.split('.');
  const d = rng.int(1, 254);
  return {
    ipHash: sha256(`${a}.${b}.${c}.${d}`),
    ipSubnet: subnet,
  };
}

export function cardFingerprint(rng: Rng): string {
  return `cf_${rng.hex(12)}`;
}

export function last4(rng: Rng): string {
  return String(rng.int(0, 9999)).padStart(4, '0');
}
