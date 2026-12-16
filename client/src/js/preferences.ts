
import EventEmmiter from 'eventemitter3';

export type Preferences = {
  shortcuts: {
    toggleDefinition: string;
    exitDefinition: string;
    horizontalSplit: string;
    verticalSplit: string;
    changeMode: string;
  };
  editing: {
    autoLayoutDefinitions: boolean;
  };
  tips:{
    hasSeenAutoLayoutTip: boolean;
    /** the "you can now undo" toast was shown once */
    hasSeenUndoTip: boolean;
  };
  meta: {
    /** version of the stored preferences, see PREFERENCES_VERSION */
    version: number;
  };
};
/**
 * Version of the stored preferences format.
 * 2: auto line wrap of definitions became on by default. Preferences stored
 *    before (no version) get it switched on once: until then `false` was only
 *    the default value, written back with every other preference.
 */
export const PREFERENCES_VERSION = 2;
const STORAGE_KEY = "motsflex-preferences";
type Events = {
  update: [Preferences];
};

const defaults: Preferences = {
  shortcuts: {
    toggleDefinition: "Esc",
    exitDefinition: "Ctrl + Enter",
    horizontalSplit: "_",
    verticalSplit: "|",
    changeMode: "Space",
  },
  editing: {
    autoLayoutDefinitions: true,
  },
  tips: {
    hasSeenAutoLayoutTip: false,
    hasSeenUndoTip: false,
  },
  meta: {
    version: PREFERENCES_VERSION,
  },
};

export class Prefs extends EventEmmiter<Events> {
  private preferences: Preferences = this.load();
  constructor() {
    super();
  }
  load(): Preferences {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return structuredClone(defaults);
    const parsed = JSON.parse(stored);
    // Merge one level deep so preferences saved before a new category (e.g.
    // "editing") existed don't leave it missing and crash `get`.
    const merged = structuredClone(defaults);
    for (const key of Object.keys(merged) as (keyof Preferences)[]) {
      Object.assign(merged[key], parsed[key]);
    }
    const version = parsed.meta?.version ?? 1;
    if (version < 2) {
      merged.editing.autoLayoutDefinitions = true;
    }
    if (version < PREFERENCES_VERSION) {
      merged.meta.version = PREFERENCES_VERSION;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    }
    return merged;
  }
  save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.preferences));
  }
  get(str: string) {
    return str.split('.').reduce((acc, cur) => acc[cur], this.preferences);
  }
  set(str: string | Partial<Preferences>, value?: any) {
    if (typeof str === 'object') {
      this.preferences = { ...this.preferences, ...str };
    } else if (value !== undefined) {
      const keys = str.split('.');
      const lastKey = keys.pop()!;
      const parent = keys.reduce((acc, cur) => acc[cur], this.preferences);
      parent[lastKey] = value;
    }
    this.emit('update', this.preferences);
    this.save();
  }

}

export default new Prefs();