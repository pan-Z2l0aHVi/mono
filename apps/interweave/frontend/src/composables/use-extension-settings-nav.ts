import type { InjectionKey } from 'vue'

export type OpenExtensionSettingsFn = (extensionId: string) => void

export const OPEN_EXTENSION_SETTINGS_KEY: InjectionKey<OpenExtensionSettingsFn> = Symbol('open-extension-settings')
