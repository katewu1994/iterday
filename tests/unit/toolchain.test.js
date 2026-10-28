// @vitest-environment node
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const pubsubRequire = createRequire(require.resolve('@google-cloud/pubsub'));
const api = pubsubRequire('@opentelemetry/api');
const { W3CBaggagePropagator } = pubsubRequire('@opentelemetry/core');
const telemetry = pubsubRequire('./telemetry-tracing.js');
const { PubSub } = require('@google-cloud/pubsub');

// Pub/Sub 5.3.1 is the sole consumer of the scoped core 2.8.0 override.
// Exercise its actual adapter; remove this compatibility check with the override.
afterEach(() => telemetry.setGloballyEnabled(false));
describe('Firebase CLI telemetry dependency compatibility', () => {
  it('preserves Pub/Sub trace propagation with the patched OpenTelemetry core', async () => {
    const client = new PubSub({ projectId: 'demo-toolchain', apiEndpoint: '127.0.0.1:18685' });
    try {
      expect(client.topic('test-topic').name).toBe('projects/demo-toolchain/topics/test-topic');
      telemetry.setGloballyEnabled(true);
      const spanContext = {
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        traceFlags: api.TraceFlags.SAMPLED,
      };
      const outgoing = { attributes: { label: 'test' } };
      telemetry.injectSpan(api.trace.wrapSpanContext(spanContext), outgoing);
      expect(outgoing.attributes.googclient_traceparent).toBe(
        `00-${spanContext.traceId}-${spanContext.spanId}-01`,
      );
      // Drop the in-process parentSpan to exercise decoding from message attributes.
      const received = telemetry.extractSpan(
        { attributes: { ...outgoing.attributes } },
        'projects/demo-toolchain/subscriptions/test-sub',
      );
      expect(received.spanContext()).toMatchObject(spanContext);
      expect(outgoing.attributes.label).toBe('test');
      const malformed = telemetry.extractSpan(
        { attributes: { googclient_traceparent: 'invalid' } },
        'projects/demo-toolchain/subscriptions/test-sub',
      );
      expect(api.isSpanContextValid(malformed.spanContext())).toBe(false);
    } finally {
      await client.close();
    }
  });

  it('caps inbound baggage entries while retaining normal values', () => {
    const propagator = new W3CBaggagePropagator();
    const incoming = Array.from({ length: 200 }, (_, i) => `k${i}=v`).join(',');
    const context = propagator.extract(
      api.ROOT_CONTEXT,
      { baggage: incoming },
      api.defaultTextMapGetter,
    );
    const baggage = api.propagation.getBaggage(context);
    expect(baggage.getAllEntries()).toHaveLength(180);
    expect(baggage.getEntry('k0')?.value).toBe('v');
    expect(baggage.getEntry('k180')).toBeUndefined();
  });
});
