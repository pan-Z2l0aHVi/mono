import assert from 'node:assert/strict'
import test from 'node:test'

import { repoRoot } from './repo-root.mjs'
import { collectHazardousWebUiBoolAttrs, findUnsafeVueWebUiBoolBindings } from './vue-web-component-bool-props.mjs'

test('collectHazardousWebUiBoolAttrs includes multi-word and native-colliding boolean props', () => {
  const attrs = collectHazardousWebUiBoolAttrs(repoRoot)
  assert.equal(attrs.has('no-escape-close'), true)
  assert.equal(attrs.has('no-backdrop-close'), true)
  assert.equal(attrs.has('drag-handle-only'), true)
  assert.equal(attrs.has('draggable'), true)
  assert.equal(attrs.has('open'), false)
})

test('findUnsafeVueWebUiBoolBindings flags raw kebab-case or native-colliding boolean bindings', () => {
  const hazardous = new Set(['no-escape-close', 'draggable', 'spellcheck'])
  const unsafe = findUnsafeVueWebUiBoolBindings(
    `<template>
      <web-ui-dialog :no-escape-close="busy" />
      <web-ui-drawer :draggable="mobile" />
      <web-ui-input :spellcheck="enabled" />
    </template>`,
    hazardous
  )
  assert.equal(unsafe.length, 3)
  assert.deepEqual(
    unsafe.map(item => item.attr),
    ['no-escape-close', 'draggable', 'spellcheck']
  )
})

test('findUnsafeVueWebUiBoolBindings allows .camelCase, || undefined, constant true, and non-hazardous props', () => {
  const hazardous = new Set(['no-escape-close', 'draggable'])
  const safe = findUnsafeVueWebUiBoolBindings(
    `<template>
      <web-ui-dialog .noEscapeClose="busy" :open="open" />
      <web-ui-drawer .draggable="mobile" :draggable="mobile || undefined" />
      <web-ui-drawer :draggable="true" draggable />
    </template>`,
    hazardous
  )
  assert.equal(safe.length, 0)
})
