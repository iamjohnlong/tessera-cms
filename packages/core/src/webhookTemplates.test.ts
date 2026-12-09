import { describe, expect, it } from "vitest";
import {
  checkWebhookTemplate,
  renderWebhookTemplate,
  WEBHOOK_PRESETS,
  WebhookTemplateError,
} from "./webhookTemplates";

const event = {
  id: "evt_1",
  type: "entry.publish",
  createdAt: "2026-12-09T10:00:00.000Z",
  project: { id: "p1", slug: "demo" },
  environment: "main",
  actor: { type: "member", id: "u1" },
  entry: { id: "e1", model: "Post", stage: "PUBLISHED", locales: ["en", "de"] },
  data: { title: "Hello world", tags: ["a", "b"], views: 3, seo: null },
  links: { studio: "http://localhost:3000/projects/demo/content/Post/e1?env=main" },
};

describe("webhook templates", () => {
  it("interpolates text and keeps the type of whole-string placeholders", () => {
    const body = renderWebhookTemplate(
      JSON.stringify({
        text: "{{ entry.model }} “{{ data.title }}” is {{ entry.stage | lower }}",
        views: "{{ data.views }}",
        tags: "{{ data.tags }}",
        firstTag: "{{ data.tags[0] }}",
        locales: "{{ entry.locales | join: ' + ' }}",
        missing: "{{ data.nope }}",
        fallback: "{{ data.seo | default: data.title | upper }}",
        literal: "{{ 'x' }}{{ 42 }}",
        fixed: [1, true, null],
      }),
      event,
    );
    expect(JSON.parse(body)).toEqual({
      text: "Post “Hello world” is published",
      views: 3,
      tags: ["a", "b"],
      firstTag: "a",
      locales: "en + de",
      missing: null,
      fallback: "HELLO WORLD",
      literal: "x42",
      fixed: [1, true, null],
    });
  });

  it("filters: truncate, json, length, replace, urlencode, first/last, capitalize", () => {
    const body = renderWebhookTemplate(
      JSON.stringify({
        short: "{{ data.title | truncate: 6 }}",
        json: "{{ data.tags | json }}",
        count: "{{ data.tags | length }}",
        replaced: "{{ data.title | replace: ' ', '-' }}",
        encoded: "q={{ data.title | urlencode }}",
        last: "{{ data.tags | last }}",
        cap: "{{ entry.model | lower | capitalize }}",
      }),
      event,
    );
    expect(JSON.parse(body)).toEqual({
      short: "Hello…",
      json: '["a","b"]',
      count: 2,
      replaced: "Hello-world",
      encoded: "q=Hello%20world",
      last: "b",
      cap: "Post",
    });
  });

  it("rejects bad templates with a message", () => {
    expect(checkWebhookTemplate("{not json")).toMatch(/isn't valid JSON/);
    expect(checkWebhookTemplate('{"a":"{{ data.title | shout }}"}')).toMatch(/Unknown filter/);
    expect(checkWebhookTemplate('{"a":"{{ data.title; drop }}"}')).toMatch(/Unexpected/);
    expect(checkWebhookTemplate('{"a":"{{ | upper }}"}')).toMatch(/Expected a value/);
    expect(checkWebhookTemplate('{"a":"{{ x.constructor.prototype }}"}')).toMatch(
      /can't be used in a path/,
    );
    expect(checkWebhookTemplate("x".repeat(20_000))).toMatch(/under 16 KB/);
    expect(checkWebhookTemplate('{"text":"{{ data.title }}"}')).toBeNull();
  });

  it("can't reach prototypes or pollute them", () => {
    expect(checkWebhookTemplate('{"__proto__":{"polluted":true}}')).toMatch(/can't be a key/);
    expect(checkWebhookTemplate('{"a":"{{ __proto__.polluted }}"}')).toMatch(/can't be used/);
    expect(() =>
      renderWebhookTemplate('{"a":{"constructor":{"prototype":{"x":1}}}}', event),
    ).toThrow(WebhookTemplateError);
    // Inherited members aren't readable, only own data.
    const body = renderWebhookTemplate(
      '{"a":"{{ data.toString }}","b":"{{ data.tags.length }}","c":"{{ data.hasOwnProperty }}"}',
      event,
    );
    expect(JSON.parse(body)).toEqual({ a: null, b: 2, c: null });
    // Hostile event data with own `__proto__` keys stays data.
    const hostile = JSON.parse('{"data":{"__proto__":{"polluted":true},"title":"t"}}');
    renderWebhookTemplate('{"t":"{{ data.title }}","all":"{{ data }}"}', hostile);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("caps the rendered body", () => {
    const big = { data: { text: "x".repeat(100_000) } };
    const template = JSON.stringify(Array.from({ length: 50 }, () => "{{ data.text }}"));
    expect(() => renderWebhookTemplate(template, big)).toThrow(/larger than 256 KB/);
    expect(() =>
      renderWebhookTemplate('{"a":"{{ data.text }}{{ data.text }}"}', big, 150_000),
    ).toThrow(/larger than/);
    expect(renderWebhookTemplate('{"a":"{{ data.text | truncate: 10 }}"}', big)).toBe(
      `{"a":"${"x".repeat(9)}…"}`,
    );
  });

  it("presets are valid and render against an event", () => {
    for (const preset of Object.values(WEBHOOK_PRESETS)) {
      if (preset.template === null) continue;
      expect(checkWebhookTemplate(preset.template)).toBeNull();
      expect(() => JSON.parse(renderWebhookTemplate(preset.template ?? "", event))).not.toThrow();
    }
    const slack = JSON.parse(renderWebhookTemplate(WEBHOOK_PRESETS.slack.template ?? "", event));
    expect(slack.text).toBe("entry.publish: Post Hello world");
    expect(slack.blocks[0].text.text).toContain(`<${event.links.studio}|Hello world>`);
  });
});
