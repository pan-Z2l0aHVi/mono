import type { AxeResults, ElementContext, RunOptions } from 'axe-core'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const axeRunMock = vi.hoisted(() =>
  vi.fn<(context: ElementContext, options?: RunOptions) => Promise<Pick<AxeResults, 'violations'>>>()
)

vi.mock('axe-core', () => ({
  default: {
    run: axeRunMock
  }
}))

import { assertNoA11yViolations, flushWebComponents } from '../index'

describe('monorepo-kit/a11y', () => {
  beforeEach(() => {
    axeRunMock.mockReset()
  })

  it('defaults to component profile and disables landmark and color-contrast rules', async () => {
    axeRunMock.mockResolvedValue({ violations: [] })
    const root = {} as never

    await expect(assertNoA11yViolations(root)).resolves.toBeUndefined()

    expect(axeRunMock).toHaveBeenCalledWith(root, {
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
        'page-has-heading-one': { enabled: false },
        'landmark-one-main': { enabled: false }
      }
    })
  })

  it('keeps landmark rules enabled for page profile and merges custom disabledRules and runOptions', async () => {
    axeRunMock.mockResolvedValue({ violations: [] })
    const root = {} as never

    await expect(
      assertNoA11yViolations(root, {
        profile: 'page',
        disabledRules: ['heading-order'],
        runOptions: { iframes: false }
      })
    ).resolves.toBeUndefined()

    expect(axeRunMock).toHaveBeenCalledWith(root, {
      iframes: false,
      rules: {
        'color-contrast': { enabled: false },
        'heading-order': { enabled: false }
      }
    })
  })

  it('formats violation impact, rule metadata, nested shadow targets, and normalized summaries', async () => {
    axeRunMock.mockResolvedValue({
      violations: [
        {
          id: 'aria-valid-attr',
          impact: 'critical',
          tags: [],
          description: '',
          help: 'ARIA attributes must conform to valid names',
          helpUrl: 'https://dequeuniversity.com/rules/axe/aria-valid-attr',
          nodes: [
            {
              any: [],
              all: [],
              none: [],
              html: '<dialog></dialog>',
              target: [['web-ui-dialog', 'dialog']],
              failureSummary: 'Fix any of the following:\n  Invalid ARIA attribute'
            }
          ]
        }
      ]
    })

    await expect(assertNoA11yViolations({} as never, { profile: 'page' })).rejects.toThrow(
      [
        'Expected 0 axe-core violations (profile="page"), found 1:',
        '',
        '[critical] aria-valid-attr: ARIA attributes must conform to valid names (https://dequeuniversity.com/rules/axe/aria-valid-attr)',
        '    - web-ui-dialog >> dialog — Fix any of the following: Invalid ARIA attribute'
      ].join('\n')
    )
  })

  it('awaits updateComplete across light DOM and nested open shadow roots until settled', async () => {
    const settled: string[] = []
    const shadowChildren: object[] = []
    const host = {
      shadowRoot: {
        querySelectorAll: () => shadowChildren
      },
      updateComplete: Promise.resolve().then(() => {
        settled.push('host')
        shadowChildren.push({
          updateComplete: Promise.resolve().then(() => {
            settled.push('shadow-child')
          })
        })
      })
    }
    const root = {
      querySelectorAll: () => [{}, { updateComplete: 'not-a-promise' }, host]
    }

    await flushWebComponents(root)
    expect(settled).toEqual(['host', 'shadow-child'])
  })
})
