import type { Command, MenuItem } from './index'

export declare function GetMenu(): Promise<MenuItem[]>
export declare function InvokeMenuItem(command: Command, role: string): Promise<void>
export declare function ReportDisabledCommands(disabled: Command[]): Promise<void>
