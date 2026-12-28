import wasmUrl from '../generated/maplayout.wasm?url'
import GoRuntime from '../generated/wasm_exec.js'

export interface MaplayoutWasmOrbit {
  Kind: string
  SemiMajor: number
  SemiMinor: number
  FocusShift: number
  Rotation: number
  InitialPhase: number
  AngularSpeed: number
}

export interface MaplayoutWasmSystem {
  ID: number
  MultiStar: boolean
  ArmIndex: number
  SpiralT: number
  CenterX: number
  CenterY: number
  OrbitRadius: number
  InitialAngle: number
  AngularSpeed: number
  CoreAngularSpeed: number
  BoundingRadius: number
  StarIDs: string[]
}

export interface MaplayoutWasmStar {
  TagID: string
  NodeID: string
  SystemID: number
  X: number
  Y: number
  LocalX: number
  LocalY: number
  Radius: number
  EnvelopeRadius: number
  TiltAngle: number
  Degree: number
  ResourceCount: number
  TopPriority: boolean
}

export interface MaplayoutWasmNode {
  ID: string
  SystemID: number
  ParentID: string
  Kind: string
  StarID: string
  LeftID: string
  RightID: string
  Mass: number
  EnvelopeRadius: number
  LocalX: number
  LocalY: number
  AngularSpeed: number
  X: number
  Y: number
}

export interface MaplayoutWasmPlanet {
  ResourceID: string
  SystemID: number
  AnchorNodeID: string
  StarIDs: string[]
  Shared: boolean
  X: number
  Y: number
  Radius: number
  Orbit: MaplayoutWasmOrbit
}

export interface MaplayoutWasmComet {
  ResourceID: string
  X: number
  Y: number
  Radius: number
  TailAngle: number
  Orbit: MaplayoutWasmOrbit
}

export interface MaplayoutWasmGravityLink {
  SourceTagID: string
  TargetTagID: string
  SystemID: number
  Weight: number
}

export interface MaplayoutWasmBounds {
  MinX: number
  MaxX: number
  MinY: number
  MaxY: number
}

export interface MaplayoutWasmLayout {
  Systems: MaplayoutWasmSystem[]
  Stars: MaplayoutWasmStar[]
  Nodes: MaplayoutWasmNode[]
  Planets: MaplayoutWasmPlanet[]
  Comets: MaplayoutWasmComet[]
  GravityLinks: MaplayoutWasmGravityLink[]
  SystemsEnvelopeRadius: number
  MaxSpiralT: number
  GalacticAngularSpeed: number
  Bounds: MaplayoutWasmBounds
  TopologyHash: string
}

export interface MaplayoutWasmInput {
  stars?: { tag_id: string }[]
  resources: { resource_id: string; created_at: number; tag_ids: string[] }[]
}

interface GoRuntimeInstance {
  importObject: WebAssembly.Imports
  run(instance: WebAssembly.Instance): Promise<void>
}

type GoRuntimeCtor = new () => GoRuntimeInstance

interface NodeProcessScope {
  process?: {
    versions?: { node?: string }
    cwd?: () => string
  }
}

interface MaplayoutWasmScope {
  __maplayoutCompute?: (input: string) => unknown
}

let readyPromise: Promise<(input: string) => unknown> | null = null

function nodeCwd(): string | null {
  const proc = (globalThis as NodeProcessScope).process
  if (typeof proc?.versions?.node !== 'string' || typeof proc.cwd !== 'function') return null
  return proc.cwd()
}

async function readWasmBytes(): Promise<Uint8Array | ArrayBuffer> {
  const cwd = nodeCwd()
  if (cwd) {
    const fsModule = 'node:fs/promises'
    const pathModule = 'node:path'
    const fs = (await import(/* @vite-ignore */ fsModule)) as { readFile(file: string): Promise<Uint8Array> }
    const path = (await import(/* @vite-ignore */ pathModule)) as { resolve(...parts: string[]): string }
    const candidates = [
      path.resolve(cwd, 'src/generated/maplayout.wasm'),
      path.resolve(cwd, 'apps/interweave-demo/src/generated/maplayout.wasm')
    ]
    let lastError: unknown = null
    for (const candidate of candidates) {
      try {
        return await fs.readFile(candidate)
      } catch (error) {
        lastError = error
      }
    }
    throw new Error(`maplayout-wasm: 找不到 wasm 产物（请先运行 demo 的 scripts/build-wasm.mjs）：${String(lastError)}`)
  }
  const response = await fetch(wasmUrl)
  if (!response.ok) {
    throw new Error(`maplayout-wasm: 加载 wasm 失败（HTTP ${response.status}）`)
  }
  return response.arrayBuffer()
}

async function initMaplayoutWasm(): Promise<(input: string) => unknown> {
  const Go = GoRuntime as unknown as GoRuntimeCtor
  const go = new Go()
  const bytes = await readWasmBytes()
  const { instance } = (await WebAssembly.instantiate(bytes as unknown as BufferSource, go.importObject)) as {
    instance: WebAssembly.Instance
    module: WebAssembly.Module
  }
  void go.run(instance)
  const compute = (globalThis as MaplayoutWasmScope).__maplayoutCompute
  if (typeof compute !== 'function') {
    throw new Error('maplayout-wasm: Go 运行时未导出 __maplayoutCompute')
  }
  return compute
}

export async function computeUniverseLayout(input: MaplayoutWasmInput): Promise<MaplayoutWasmLayout> {
  if (!readyPromise) {
    const pending = initMaplayoutWasm()
    readyPromise = pending
    pending.catch(() => {
      if (readyPromise === pending) readyPromise = null
    })
  }
  const compute = await readyPromise
  const result = compute(JSON.stringify(input))
  if (result instanceof Error) throw result
  if (typeof result !== 'string') {
    throw new Error('maplayout-wasm: computeUniverse 返回了非字符串结果')
  }
  return JSON.parse(result) as MaplayoutWasmLayout
}
