// cspell:ignore maximised

import { Command } from '../stubs/bindings'
import type { MenuItem } from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu'

import { formatPlatformAccelerator } from './runtime'

export interface MenuCommandHandlers {
  addResource(): void
  importFromClipboard(): void
  importFromLink(): void
  toggleSidebar(): void
  toggleFilterBar(): void
  focusSearch(): void
  navigateBack(): void
  navigateForward(): void
  openSettings(): void
  openDocumentation(): void
  copyAsPlainText(): void
  pasteAsPlainText(): void
}

export function isMenuCommand(_value: unknown): _value is { command: Command } {
  return false
}

export function dispatchMenuCommand(_value: unknown, _handlers: MenuCommandHandlers): boolean {
  return false
}

export function onMenuCommand(_handlers: MenuCommandHandlers): () => void {
  return () => {}
}

export interface MenuStateRuntime {
  readonly isAvailable: boolean
  reportDisabled(disabled: Command[]): Promise<void>
}

export interface MenuAvailabilityInput {
  path: string
  canGoBack: boolean
  canGoForward: boolean
}

const LIBRARY_COMMANDS: readonly Command[] = [Command.CommandToggleFilterBar, Command.CommandFocusSearch]

export function computeDisabledCommands(input: MenuAvailabilityInput): Command[] {
  const disabled: Command[] = []
  if (input.path !== '/library') disabled.push(...LIBRARY_COMMANDS)
  if (!input.canGoBack) disabled.push(Command.CommandNavigateBack)
  if (!input.canGoForward) disabled.push(Command.CommandNavigateForward)
  return disabled
}

const demoMenuStateRuntime: MenuStateRuntime = {
  isAvailable: false,
  async reportDisabled(_disabled: Command[]): Promise<void> {}
}

export function createMenuStateRuntime(): MenuStateRuntime {
  return demoMenuStateRuntime
}

export function createMenuStateReporter(_report: (disabled: Command[]) => Promise<void>) {
  return async function sync(_input: MenuAvailabilityInput): Promise<void> {}
}

export interface MenuTreeRuntime {
  readonly isAvailable: boolean
  getMenu(): Promise<MenuItem[]>
  onMenuChanged(listener: (items: MenuItem[]) => void): () => void
  invokeItem(command: Command, role: string): Promise<void>
  minimiseWindow(): Promise<void>
  toggleMaximiseWindow(): Promise<void>
  isWindowMaximised(): Promise<boolean>
  closeWindow(): Promise<void>
}

const demoMenuTreeRuntime: MenuTreeRuntime = {
  isAvailable: false,
  async getMenu() {
    return []
  },
  onMenuChanged() {
    return () => {}
  },
  async invokeItem() {},
  async minimiseWindow() {},
  async toggleMaximiseWindow() {},
  async isWindowMaximised() {
    return false
  },
  async closeWindow() {}
}

export function createMenuTreeRuntime(): MenuTreeRuntime {
  return demoMenuTreeRuntime
}

const WEBVIEW_EDIT_ROLE_COMMAND: Record<string, string> = {
  undo: 'undo',
  redo: 'redo',
  cut: 'cut',
  copy: 'copy',
  delete: 'delete',
  'select-all': 'selectAll'
}

export function isWebViewEditRole(role?: string): boolean {
  return !!role && role in WEBVIEW_EDIT_ROLE_COMMAND
}

export function executeWebViewEditRole(role: string): boolean {
  const execName = WEBVIEW_EDIT_ROLE_COMMAND[role]
  if (!execName || typeof document.execCommand !== 'function') return false
  return document.execCommand(execName)
}

export function formatMenuAccelerator(accelerator?: string): string {
  return formatPlatformAccelerator(accelerator)
}

export function formatWindowsAccelerator(accelerator?: string): string {
  return formatPlatformAccelerator(accelerator, false)
}

export function matchWindowsAccelerator(_event: KeyboardEvent, _item: MenuItem): boolean {
  return false
}

export function findMenuItemByShortcut(_items: readonly MenuItem[], _event: KeyboardEvent): MenuItem | null {
  return null
}
