// cspell:ignore maximised

export const System = {
  IsMac: () => false,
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

export const Events = {
  On: (_eventName: string, _callback: (event: { data: unknown }) => void) => () => {},
  Emit: (_eventName: string, _data?: unknown) => {}
}

export const Dialogs = {
  OpenFile: async (_options?: unknown) => '',
  SaveFile: async (_options?: unknown) => ''
}
