import 'server-only';
import { briefSchema, type BriefOutput, type RenderedBrief } from './schemas/brief';
import { distinctStrings } from '@/lib/refs';
import { BRIEF_PROMPT_VERSION, briefPrompt } from './prompts/brief';
import { findCachedGeneration, runGeneration, type GenerationResult } from './generate';
import type { EvidencePack } from '@/types/evidence';
import type { Claim } from './grounding';

/**
 * The portfolio risk brief (PRD §6.2).
 *
 * The model writes the prose and names which metric each driver is measured by; the
 * server substitutes the figure from the pack. That is why no number in the rendered
 * brief can have originated in the model.
 */

function claimsOf(output: BriefOutput): Claim[] {
  return [
    ...output.drivers.map((driver, index) => ({
      path: `drivers[${index}]`,
      text: driver.claim,
      evidenceRefs: driver.evidenceRefs,
    })),
    // The headline and whatChanged rest on the drivers' evidence; they are checked for
    // invented numbers against the union of what the drivers cite.
    {
      path: 'headline',
      text: output.headline,
      evidenceRefs: output.drivers.flatMap((driver) => driver.evidenceRefs),
    },
    {
      path: 'whatChanged',
      text: output.whatChanged,
      evidenceRefs: output.drivers.flatMap((driver) => driver.evidenceRefs),
    },
  ];
}

function metricRefsOf(output: BriefOutput) {
  return output.drivers.map((driver, index) => ({
    path: `drivers[${index}]`,
    key: driver.metricRef,
  }));
}

function render(pack: EvidencePack) {
  return (output: BriefOutput, dropped: ReadonlySet<string>): RenderedBrief | null => {
    const drivers = output.drivers
      .map((driver, index) => ({ driver, path: `drivers[${index}]` }))
      .filter(({ path }) => !dropped.has(path))
      .map(({ driver }) => {
        const metric = pack.computed.metrics[driver.metricRef];
        return {
          claim: driver.claim,
          evidenceRefs: driver.evidenceRefs.filter((ref) => ref.length > 0),
          metricLabel: metric?.label ?? driver.metricRef,
          // Substituted from the pack, never taken from the model.
          metricValue: metric?.display ?? '—',
          direction: driver.direction,
        };
      });

    // A brief with no surviving driver says nothing; it is withheld rather than shown.
    if (drivers.length === 0) return null;

    return {
      headline: dropped.has('headline') ? (drivers[0]?.claim ?? output.headline) : output.headline,
      drivers,
      whatChanged: dropped.has('whatChanged') ? '' : output.whatChanged,
      recommendedFocus: distinctStrings(output.recommendedFocus),
      insufficientEvidence: distinctStrings(output.insufficientEvidence),
      // Computed from evidence completeness, not chosen by the model (PRD AI-7).
      confidence: pack.confidence,
    };
  };
}

export async function generateRiskBrief(
  pack: EvidencePack,
  options: { allowCache?: boolean } = {},
): Promise<GenerationResult<RenderedBrief>> {
  if (options.allowCache !== false) {
    const cached = await findCachedGeneration<RenderedBrief>('BRIEF', pack.hash, (output) =>
      isRenderedBrief(output) ? output : null,
    );
    if (cached) return { ...cached, confidence: pack.confidence, sourceCount: countSources(pack) };
  }

  return runGeneration({
    kind: 'BRIEF',
    tier: 'SYNTHESIS',
    promptVersion: BRIEF_PROMPT_VERSION,
    pack,
    buildPrompt: briefPrompt,
    schema: briefSchema,
    claimsOf,
    metricRefsOf,
    render: render(pack),
  });
}

function isRenderedBrief(value: unknown): value is RenderedBrief {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RenderedBrief>;
  return typeof candidate.headline === 'string' && Array.isArray(candidate.drivers);
}

function countSources(pack: EvidencePack): number {
  return (
    pack.records.transactions.length +
    pack.records.customers.length +
    pack.records.devices.length +
    pack.records.alerts.length
  );
}
