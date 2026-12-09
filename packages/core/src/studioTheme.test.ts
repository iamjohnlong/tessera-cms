import { describe, expect, it } from "vitest";
import { accentCss, accentTheme, contrastRatio, MIN_CONTRAST, signInPanel } from "./studioTheme";

describe("accent theme", () => {
  it("keeps colours that already have contrast", () => {
    const theme = accentTheme("#4F46E5");
    expect(theme.light.primary).toBe("#4f46e5");
    expect(theme.adjusted.light).toBe(false);
  });

  it.each(["#ffff00", "#22c55e", "#000033", "#ffffff", "#000000", "#0000ff", "#ff5a1f"])(
    "reaches AA contrast in light and dark for %s",
    (color) => {
      const theme = accentTheme(color);
      expect(contrastRatio(theme.light.primary, "#ffffff")).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(
        contrastRatio(theme.light.primaryForeground, theme.light.primary),
      ).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(contrastRatio(theme.dark.primary, "#141416")).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(
        contrastRatio(theme.dark.primaryForeground, theme.dark.primary),
      ).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(theme.light.primary).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.dark.primary).toMatch(/^#[0-9a-f]{6}$/);
    },
  );

  it("keeps the hue when adjusting", () => {
    const { light } = accentTheme("#ffff00");
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(light.primary.slice(i, i + 2), 16));
    // A darker yellow: red and green dominate blue.
    expect(r).toBeGreaterThan(b ?? 0);
    expect(g).toBeGreaterThan(b ?? 0);
  });

  it("writes CSS for both themes", () => {
    const css = accentCss("#e11d48");
    expect(css).toMatch(/^:root\{--ui-primary:#[0-9a-f]{6};/);
    expect(css).toContain('[data-theme="dark"]{--ui-primary:');
    expect(css).toContain("--tessera-brand-soft:");
  });
});

describe("sign-in panel", () => {
  it.each(["#ffff00", "#e11d48", "#0d9488", "#ffffff", "#000033", "#a855f7"])(
    "keeps its text at AA contrast for %s",
    (color) => {
      const panel = signInPanel(color);
      expect(panel.mutedContrast).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(panel.mutedAlpha).toBeGreaterThanOrEqual(0.6);
      expect(panel.mutedAlpha).toBeLessThanOrEqual(1);
      // White text on the glow at full strength: the light accent already passes.
      expect(contrastRatio("#ffffff", panel.glow)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    },
  );
});
