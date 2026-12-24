// cspell:ignore maximised

function isMacChromeQuery(): boolean {
  if (typeof window === 'undefined') return false
  const value = new URLSearchParams(window.location.search).get('chrome')?.trim().toLowerCase()
  return value === 'macos' || value === 'mac'
}

export const System = {
  IsMac: () => isMacChromeQuery(),
  IsWindows: () => false,
  IsLinux: () => false,
  ClipboardText: async () => '',
  SetClipboardText: async (_text: string) => {}
}

export const Window = {
  SetZoom: async (_zoom: number) => {},
  Minimise: async () => {},
  ToggleMaximise: async () => {},
  IsMaximised: async () => false,
  Close: async () => {}
}

// oxlint-disable-next-line no-redeclare -- merges with Events namespace for Wails eventdata.d.ts module augmentation
export const Events = {
  On: (_eventName: string, _callback: (event: { data: unknown }) => void) => () => {},
  Emit: (_eventName: string, _data?: unknown) => {}
}

// oxlint-disable-next-line typescript/no-namespace -- required for Wails eventdata.d.ts module augmentation
export namespace Events {
  // oxlint-disable-next-line typescript/no-empty-object-type -- augmented by generated Wails bindings
  export interface CustomEvents {}
}

export const Dialogs = {
  OpenFile: async (_options?: unknown) => '',
  SaveFile: async (_options?: unknown) => ''
}

export const Call = {
  ByID: async <T = unknown>(_id: number, ..._args: unknown[]): Promise<T> => undefined as never
}

export class CancellablePromise<T> extends Promise<T> {}

export const Create = {
  // oxlint-disable-next-line typescript/no-explicit-any -- matches @wailsio/runtime Create.Any signature for generated bindings
  Any: (v: any) => v,
  Array:
    <T>(fn: (v: unknown) => T) =>
    (v: unknown): T[] =>
      Array.isArray(v) ? v.map(fn) : [],
  Nullable:
    <T>(fn: (v: unknown) => T) =>
    (v: unknown): T | null =>
      v == null ? null : fn(v),
  Map:
    <K, V>(_keyFn: (v: unknown) => K, _valueFn: (v: unknown) => V) =>
    (v: unknown): Record<string, V> =>
      v && typeof v === 'object' ? (v as Record<string, V>) : {},
  Events: {} as Record<string, unknown>
}
