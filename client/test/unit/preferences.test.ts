import { describe, it, expect, beforeEach } from "vitest";
import { Prefs, PREFERENCES_VERSION } from "../../src/js/preferences";

const KEY = "motsflex-preferences";

describe("preferences", () => {
  beforeEach(() => localStorage.clear());

  it("turns definition auto-wrap on by default", () => {
    expect(new Prefs().get("editing.autoLayoutDefinitions")).toBe(true);
  });

  it("switches auto-wrap on once for preferences stored before it was the default", () => {
    localStorage.setItem(KEY, JSON.stringify({
      shortcuts: { toggleDefinition: "Esc" },
      editing: { autoLayoutDefinitions: false },
    }));
    const prefs = new Prefs();
    expect(prefs.get("editing.autoLayoutDefinitions")).toBe(true);
    expect(prefs.get("shortcuts.toggleDefinition")).toBe("Esc");
    expect(JSON.parse(localStorage.getItem(KEY)!).meta.version).toBe(PREFERENCES_VERSION);
  });

  it("keeps auto-wrap off when the user turned it off after the migration", () => {
    const prefs = new Prefs();
    prefs.set("editing.autoLayoutDefinitions", false);
    expect(new Prefs().get("editing.autoLayoutDefinitions")).toBe(false);
  });
});
