import 'server-only';
import type { EvidencePack } from '@/types/evidence';

/**
 * Serialises an evidence pack for the prompt (Architecture.md §8, Rules.md §7.8).
 *
 * Every field that originates in the data — a city name, a merchant category, an alert
 * title — is free text somebody else controls, so all of it is wrapped in
 * `<untrusted_data>` and the system prompt states that its contents are never
 * instructions. Wrapping only the "obviously risky" fields would leave the gap that
 * matters.
 */

const OPEN = '<untrusted_data>';
const CLOSE = '</untrusted_data>';

/** Neutralises an attempt to close the wrapper from inside the data. */
function wrap(value: string): string {
  return `${OPEN}${value.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')}${CLOSE}`;
}

export function serialiseEvidencePack(pack: EvidencePack): string {
  const lines: string[] = [];

  lines.push(`SCOPE: ${pack.scope.type}${pack.scope.id ? ` ${pack.scope.id}` : ''}`);
  lines.push(`WINDOW: ${pack.window.label} (${pack.window.start} to ${pack.window.end})`);
  lines.push(`PACK_CONFIDENCE: ${pack.confidence}`);
  if (pack.truncated) {
    lines.push('NOTE: evidence was truncated to fit the budget; say so if it matters.');
  }

  lines.push('', 'COMPUTED METRICS — quote these by naming the key, never by writing a figure:');
  for (const [key, metric] of Object.entries(pack.computed.metrics)) {
    lines.push(`  ${key} = ${metric.display}  (${wrap(metric.label)})`);
  }

  if (pack.computed.topSignals.length > 0) {
    lines.push('', 'SIGNALS THE ENGINE FIRED:');
    for (const signal of pack.computed.topSignals) {
      lines.push(
        `  ${signal.ruleId} — ${wrap(signal.label)} [observed ${signal.observedValue}, threshold ${signal.threshold}, baseline ${signal.baseline ?? 'n/a'}]`,
      );
    }
  }

  if (pack.computed.anomalies.length > 0) {
    lines.push('', 'ANOMALIES:');
    for (const anomaly of pack.computed.anomalies) {
      lines.push(
        `  ${anomaly.type} (${anomaly.classification}) scope=${wrap(anomaly.scope ?? 'portfolio')} observed ${anomaly.observedValue} vs baseline ${anomaly.baseline}`,
      );
    }
  }

  lines.push('', 'CITABLE RECORDS — cite by identifier, exactly as written:');

  for (const record of pack.records.transactions) {
    lines.push(
      `  ${record.id} · payment ${record.amountDisplay} · ${record.status} · score ${record.score ?? 'unscored'} · ${wrap(record.geoCity)} · ${wrap(record.merchantCategory)} · customer ${record.customerId}${record.deviceId ? ` · device ${record.deviceId}` : ''}`,
    );
  }
  for (const record of pack.records.customers) {
    lines.push(
      `  ${record.id} · customer ${wrap(record.emailMasked)} · ${wrap(record.city)} · ${wrap(record.segment)} · ${record.tenureDays} days old · ${record.transactionCount} payments`,
    );
  }
  for (const record of pack.records.devices) {
    lines.push(
      `  ${record.id} · device ${wrap(record.type)} ${wrap(record.os)} · first seen ${record.firstSeenAt} · used by ${record.distinctCustomers} customers`,
    );
  }
  for (const record of pack.records.alerts) {
    lines.push(
      `  ${record.id} · alert ${record.severity} · ${wrap(record.title)} · about ${record.entityType} ${record.entityId}`,
    );
  }
  for (const link of pack.records.links) {
    lines.push(`  link ${link.fromId} <-> ${link.toId} (${link.linkType})`);
  }

  return lines.join('\n');
}

/** Metric keys the model may name. Anything else is rejected by the grounding validator. */
export function metricKeys(pack: EvidencePack): string[] {
  return Object.keys(pack.computed.metrics);
}
