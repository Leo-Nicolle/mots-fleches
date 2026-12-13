import { beforeEach, describe, expect, it, vi } from "vitest";

const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("plausible-tracker", () => ({ default: () => ({ trackEvent, trackPageview: vi.fn() }) }));

import type { GridStage } from "../../src/js/gridProgress";
import { trackEditorAction, trackGridOpened, trackGridStages } from "../../src/js/telemetry";

const actions = () => trackEvent.mock.calls.map(([name, o]) => [name, o.props.action]);

beforeEach(() => {
  trackEvent.mockClear();
  trackGridOpened();
});

describe("trackEditorAction", () => {
  it("sends each kind of action once per opened grid", () => {
    trackEditorAction("type-letters");
    trackEditorAction("type-letters");
    trackEditorAction("set-arrow");
    trackGridOpened();
    trackEditorAction("type-letters");
    expect(actions()).toEqual([
      ["editor-action", "type-letters"],
      ["editor-action", "set-arrow"],
      ["editor-action", "type-letters"],
    ]);
  });
});

describe("trackGridStages", () => {
  const track = (...stages: GridStage[]) => trackGridStages(new Set(stages));
  const events = () => trackEvent.mock.calls.map(([name]) => name);

  it("sends what is reached after opening, not what was already done", () => {
    track("filled");
    track("filled");
    track("filled", "arrows");
    expect(events()).toEqual(["grid-arrows"]);
    trackGridOpened();
    track("filled", "arrows");
    expect(events()).toEqual(["grid-arrows"]);
  });

  it("sends a stage again once it was undone", () => {
    track();
    track("filled");
    track();
    track("filled");
    expect(events()).toEqual(["grid-filled", "grid-filled"]);
  });
});
