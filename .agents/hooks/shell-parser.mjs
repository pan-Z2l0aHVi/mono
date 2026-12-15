import path from 'node:path'

/**
 * Lightweight shell tokenizer that splits commands on \n, ;, &&, ||, |, (, )
 * while preserving quoted token text and skipping heredoc bodies.
 */
export function tokenizeShellCommands(commandText) {
  const commands = []
  let current = []
  let token = ''
  let tokenQuoted = false
  let seenUnquotedEq = false
  let quotedOrEscapedBeforeEq = false
  let inSingle = false
  let inDouble = false
  let escaping = false
  const pendingHeredocs = []
  let inHeredocBody = false
  let activeHeredoc = null

  const pushToken = () => {
    if (token.length > 0 || tokenQuoted) {
      const envAssignment = seenUnquotedEq && !quotedOrEscapedBeforeEq && /^[A-Za-z_][A-Za-z0-9_]*=/.test(token)
      current.push({ value: token, quoted: tokenQuoted, envAssignment })
      token = ''
      tokenQuoted = false
    }
    seenUnquotedEq = false
    quotedOrEscapedBeforeEq = false
  }

  const pushCommand = () => {
    pushToken()
    if (current.length > 0) {
      commands.push(current)
      current = []
    }
  }

  const lines = commandText.split(/\r?\n/)
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]

    if (inHeredocBody && activeHeredoc) {
      const candidate = activeHeredoc.stripTabs ? line.replace(/^\t+/, '') : line
      if (candidate === activeHeredoc.delimiter) {
        activeHeredoc = pendingHeredocs.shift() ?? null
        inHeredocBody = activeHeredoc !== null
      }
      continue
    }

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      const next = line[i + 1]

      if (escaping) {
        token += ch
        escaping = false
        continue
      }

      if (inSingle) {
        if (ch === "'") {
          inSingle = false
        } else {
          token += ch
        }
        continue
      }

      if (inDouble) {
        if (ch === '\\' && (next === '"' || next === '\\' || next === '$' || next === '`')) {
          escaping = true
        } else if (ch === '"') {
          inDouble = false
        } else {
          token += ch
        }
        continue
      }

      if (ch === '\\') {
        if (!seenUnquotedEq) quotedOrEscapedBeforeEq = true
        escaping = true
        continue
      }
      if (ch === "'") {
        if (!seenUnquotedEq) quotedOrEscapedBeforeEq = true
        inSingle = true
        tokenQuoted = true
        continue
      }
      if (ch === '"') {
        if (!seenUnquotedEq) quotedOrEscapedBeforeEq = true
        inDouble = true
        tokenQuoted = true
        continue
      }
      if (ch === '#' && token.length === 0 && !tokenQuoted) {
        break
      }

      if (ch === '<' && next === '<' && line[i + 2] !== '<') {
        pushToken()
        let j = i + 2
        let stripTabs = false
        if (line[j] === '-') {
          stripTabs = true
          j += 1
        }
        while (j < line.length && /\s/.test(line[j])) j += 1
        let delim = ''
        let quoteChar = null
        if (line[j] === "'" || line[j] === '"') {
          quoteChar = line[j]
          j += 1
        }
        while (j < line.length) {
          if (quoteChar) {
            if (line[j] === quoteChar) {
              j += 1
              break
            }
          } else if (/[\s;&|()]/.test(line[j])) {
            break
          }
          delim += line[j]
          j += 1
        }
        if (delim) {
          pendingHeredocs.push({ delimiter: delim, stripTabs })
        }
        i = j - 1
        continue
      }

      if (ch === '&' && next === '>') {
        pushToken()
        if (line[i + 2] === '>') {
          current.push({ value: '&>>', quoted: false, isRedirect: true })
          i += 2
        } else {
          current.push({ value: '&>', quoted: false, isRedirect: true })
          i += 1
        }
        continue
      }
      if (ch === '>') {
        let redirectOp = '>'
        if (next === '>' || next === '|' || next === '&') {
          redirectOp = `>${next}`
          i += 1
        }
        if (token.length > 0 && !tokenQuoted && /^\d+$/.test(token)) {
          current.push({ value: `${token}${redirectOp}`, quoted: false, isRedirect: true })
          token = ''
          seenUnquotedEq = false
          quotedOrEscapedBeforeEq = false
        } else {
          pushToken()
          current.push({ value: redirectOp, quoted: false, isRedirect: true })
        }
        continue
      }
      if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
        pushCommand()
        i += 1
        continue
      }
      if (ch === ';' || ch === '|' || ch === '(' || ch === ')') {
        pushCommand()
        continue
      }
      if (/\s/.test(ch)) {
        pushToken()
        continue
      }
      if (ch === '=' && !seenUnquotedEq) {
        seenUnquotedEq = true
      }
      token += ch
    }

    if (!inSingle && !inDouble) {
      escaping = false
      pushCommand()
      if (pendingHeredocs.length > 0) {
        activeHeredoc = pendingHeredocs.shift()
        inHeredocBody = true
      }
    } else {
      token += '\n'
    }
  }

  pushCommand()
  return commands
}

const PNPM_WRAPPER_VALUE_FLAGS = new Set([
  '-F',
  '--filter',
  '-C',
  '--dir',
  '--loglevel',
  '--reporter',
  '--workspace-concurrency',
  '--config',
  '--store-dir',
  '--cache-dir',
  '--virtual-store-dir'
])

const NPX_VALUE_FLAGS = new Set(['-p', '--package', '--cache', '--userconfig', '--registry'])
const PNPM_DLX_VALUE_FLAGS = new Set(['-p', '--package'])

export function unwrapCommandTokens(tokens) {
  const envAssignments = []
  let idx = 0

  while (idx < tokens.length) {
    const t = tokens[idx]
    const isEnvAssignment = t.envAssignment ?? (!t.quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t.value))
    if (isEnvAssignment) {
      envAssignments.push(t.value)
      idx += 1
      continue
    }
    const base = path.basename(t.value)
    if (base === 'env' || base === 'command' || base === 'exec') {
      idx += 1
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) idx += 1
      continue
    }
    if (base === 'mise' && tokens[idx + 1]?.value === 'exec') {
      const sep = tokens.findIndex((tok, pos) => pos > idx + 1 && tok.value === '--')
      if (sep !== -1) {
        idx = sep + 1
        continue
      }
    }
    if (base === 'npx') {
      let nextIdx = idx + 1
      let aborted = false
      while (nextIdx < tokens.length && tokens[nextIdx].value.startsWith('-')) {
        const flag = tokens[nextIdx].value
        if (flag === '--') {
          nextIdx += 1
          break
        }
        if (flag === '-c' || flag === '--call') {
          aborted = true
          break
        }
        nextIdx += NPX_VALUE_FLAGS.has(flag) ? 2 : 1
      }
      if (!aborted && nextIdx < tokens.length) {
        idx = nextIdx
        continue
      }
    }
    if (base === 'pnpm') {
      let nextIdx = idx + 1
      while (nextIdx < tokens.length && tokens[nextIdx].value.startsWith('-')) {
        const flag = tokens[nextIdx].value
        if (flag === '--') break
        nextIdx += PNPM_WRAPPER_VALUE_FLAGS.has(flag) ? 2 : 1
      }
      const sub = tokens[nextIdx]?.value
      if (sub === 'exec' || sub === 'dlx') {
        let innerIdx = nextIdx + 1
        const subValueFlags = sub === 'dlx' ? PNPM_DLX_VALUE_FLAGS : null
        while (innerIdx < tokens.length && tokens[innerIdx].value.startsWith('-')) {
          const flag = tokens[innerIdx].value
          if (flag === '--') {
            innerIdx += 1
            break
          }
          innerIdx += subValueFlags?.has(flag) ? 2 : 1
        }
        if (innerIdx < tokens.length) {
          idx = innerIdx
          continue
        }
      }
    }
    break
  }

  return { envAssignments, cmdTokens: tokens.slice(idx) }
}

export function parseGitInvocation(cmdTokens) {
  let idx = 1
  let targetDir = null
  const configPairs = []

  while (idx < cmdTokens.length) {
    const val = cmdTokens[idx].value
    if (val === '-C' && idx + 1 < cmdTokens.length) {
      targetDir = cmdTokens[idx + 1].value
      idx += 2
      continue
    }
    if (val.startsWith('-C') && val.length > 2) {
      targetDir = val.slice(2)
      idx += 1
      continue
    }
    if (val === '-c' && idx + 1 < cmdTokens.length) {
      configPairs.push(cmdTokens[idx + 1].value)
      idx += 2
      continue
    }
    if (val.startsWith('-c') && val.length > 2) {
      configPairs.push(val.slice(2))
      idx += 1
      continue
    }
    if (val.startsWith('-')) {
      idx += 1
      continue
    }
    break
  }

  return {
    targetDir,
    configPairs,
    subcommand: cmdTokens[idx]?.value ?? null,
    subArgs: cmdTokens.slice(idx + 1).map(t => t.value)
  }
}

const POSIX_SHELL_NAMES = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])

export function extractShellInlineScript(cmdTokens) {
  if (!cmdTokens || cmdTokens.length < 3) return null
  const cmdName = path.basename(cmdTokens[0].value)
  if (!POSIX_SHELL_NAMES.has(cmdName)) return null

  for (let i = 1; i < cmdTokens.length; i += 1) {
    const val = cmdTokens[i].value
    if (val === '--') break
    if (/^-[A-Za-z]*c[A-Za-z]*$/.test(val)) {
      const nextIdx = cmdTokens[i + 1]?.value === '--' ? i + 2 : i + 1
      const script = cmdTokens[nextIdx]?.value
      return typeof script === 'string' && script.trim() ? script : null
    }
    if (/^[-+][A-Za-z]*o$/.test(val)) {
      i += 1
      continue
    }
    if (!val.startsWith('-') && !val.startsWith('+')) break
  }
  return null
}

export function extractShellWriteTargets(rawTokens, cmdTokens) {
  const targets = []
  const addTarget = candidate => {
    if (!candidate || candidate === '/dev/null' || candidate.startsWith('&') || candidate.startsWith('-')) return
    targets.push(candidate)
  }

  for (let i = 0; i < rawTokens.length; i += 1) {
    const t = rawTokens[i]
    if (t.isRedirect) {
      const next = rawTokens[i + 1]
      if (next && !next.isRedirect) {
        const isFdDup = t.value.endsWith('>&') && /^\d+$/.test(next.value)
        if (!isFdDup) {
          addTarget(next.value)
        }
        i += 1
      }
    }
  }

  if (cmdTokens.length > 1 && path.basename(cmdTokens[0].value) === 'tee') {
    let stopFlags = false
    for (let i = 1; i < cmdTokens.length; i += 1) {
      if (cmdTokens[i].isRedirect) {
        i += 1
        continue
      }
      const val = cmdTokens[i].value
      if (!stopFlags && val === '--') {
        stopFlags = true
        continue
      }
      if (!stopFlags && val.startsWith('-')) continue
      addTarget(val)
    }
  }

  return targets
}
