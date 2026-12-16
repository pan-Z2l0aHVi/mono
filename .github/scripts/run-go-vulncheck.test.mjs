// cspell:ignore govulncheck purego stdlib uncalled vulncheck
import assert from 'node:assert/strict'

import { classifyGovulncheckOutput, parseConcatenatedJsonObjects } from './run-go-vulncheck.mjs'

// 1. 解析多行连续 JSON 对象（含字符串内花括号与转义引号）
{
  const stream = `
{
  "config": {
    "protocol_version": "v1.0.0",
    "scanner_name": "govulncheck"
  }
}
{
  "osv": {
    "id": "GO-2026-0001",
    "summary": "brace {inside} and \\"quote\\" and slash \\\\"
  }
}
`
  const objs = parseConcatenatedJsonObjects(stream)
  assert.equal(objs.length, 2)
  assert.equal(objs[0].config.scanner_name, 'govulncheck')
  assert.equal(objs[1].osv.summary, 'brace {inside} and "quote" and slash \\')
}

// 2. 非法 JSON / 截断流 / 尾部垃圾字符必须 fail-closed
{
  assert.throws(() => parseConcatenatedJsonObjects('{"config": {}'), /unexpected end/)
  assert.throws(() => parseConcatenatedJsonObjects('{"config": {}} trailing'), /unexpected character/)
  assert.throws(() => classifyGovulncheckOutput('{"finding": {"osv": "GO-1", "trace": []}}'), /missing required config/)
}

// 3. 准确区分第三方 called / uncalled 与 stdlib called / uncalled，且 called 优先级覆盖同 ID uncalled
{
  const stream = [
    JSON.stringify({ config: { protocol_version: 'v1.0.0' } }),
    JSON.stringify({ osv: { id: 'GO-3P-CALLED', summary: '3p called bug' } }),
    JSON.stringify({ osv: { id: 'GO-3P-IMPORTED', summary: '3p imported only' } }),
    JSON.stringify({ osv: { id: 'GO-STD-CALLED', summary: 'stdlib bug' } }),
    JSON.stringify({
      finding: {
        osv: 'GO-3P-CALLED',
        fixed_version: 'v1.2.3',
        trace: [{ module: 'example.com/vuln', package: 'example.com/vuln' }]
      }
    }),
    JSON.stringify({
      finding: {
        osv: 'GO-3P-CALLED',
        fixed_version: 'v1.2.3',
        trace: [{ module: 'example.com/vuln', package: 'example.com/vuln', function: 'Parse' }]
      }
    }),
    JSON.stringify({
      finding: {
        osv: 'GO-3P-IMPORTED',
        fixed_version: 'v2.0.0',
        trace: [{ module: 'example.com/other', package: 'example.com/other' }]
      }
    }),
    JSON.stringify({
      finding: {
        osv: 'GO-3P-CALLED',
        fixed_version: 'v1.2.3',
        trace: [{ module: 'example.com/vuln', package: 'example.com/vuln' }]
      }
    }),
    JSON.stringify({
      finding: {
        osv: 'GO-STD-CALLED',
        fixed_version: 'go1.26.12',
        trace: [{ module: 'stdlib', package: 'net/http', function: 'ListenAndServe' }]
      }
    }),
    JSON.stringify({
      finding: {
        osv: 'GO-STD-UNCALLED',
        fixed_version: 'go1.26.12',
        trace: [{ module: 'stdlib', package: 'crypto/tls' }]
      }
    })
  ].join('\n')

  const result = classifyGovulncheckOutput(stream)
  assert.equal(result.thirdPartyCalled.length, 1)
  assert.equal(result.thirdPartyCalled[0].id, 'GO-3P-CALLED')
  assert.equal(result.thirdPartyCalled[0].fixedVersion, 'v1.2.3')
  assert.equal(result.thirdPartyUncalled.length, 1)
  assert.equal(result.thirdPartyUncalled[0].id, 'GO-3P-IMPORTED')
  assert.equal(result.stdlibCalled.length, 1)
  assert.equal(result.stdlibCalled[0].id, 'GO-STD-CALLED')
  assert.equal(result.stdlibCalled[0].pkg, 'net/http')
  assert.equal(result.stdlibUncalled.length, 1)
  assert.equal(result.stdlibUncalled[0].id, 'GO-STD-UNCALLED')
}

console.log('.github/scripts/run-go-vulncheck.test.mjs: all assertions passed')
