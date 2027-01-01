/**
 * The home's grid: every card has one type, «All» is a section per type with
 * the user's workflows last, and a chip keeps one type.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATES } from '../shared/imagine-templates.ts'
import { JOB_CARDS } from '../web/vendor-imagine/client/job-cards.ts'
import {
  FILTER_LABEL, FLOW_GROUP, HOME_GROUPS, homeOrder, homeSections, isHomeFilter,
} from '../web/vendor-imagine/client/home-groups.ts'

const OWN = [{ id: 'a' }, { id: 'b' }]

test('the types are images, video, audio, 3D and the user\'s own, and every chip has its words', () => {
  assert.deepEqual([...HOME_GROUPS], ['image', 'video', 'audio', 'threeD', 'custom'])
  for (const chip of ['all', ...HOME_GROUPS] as const) assert.ok(FILTER_LABEL[chip].startsWith('imagine.home.group.'))
  assert.deepEqual(Object.keys(FLOW_GROUP).sort(), JOB_CARDS.map(card => card.id).sort())
})

test('the grid holds each card once, one type after the other', () => {
  const all = homeOrder(OWN)
  assert.equal(all.length, JOB_CARDS.length + TEMPLATES.length + OWN.length)
  assert.equal(new Set(all.map(entry => `${entry.kind}:${entry.id}`)).size, all.length)
  const places = all.map(entry => HOME_GROUPS.indexOf(entry.group))
  assert.deepEqual(places, [...places].sort((a, b) => a - b))
  assert.deepEqual(all.slice(0, 3).map(entry => entry.id), ['generate', 'remix', 'style'])
})

test('a model that renders a clip is under Video, the others under Images', () => {
  const models = homeOrder().filter(entry => entry.kind === 'model')
  assert.deepEqual(models.filter(entry => entry.group === 'video').map(entry => entry.id), ['hero-reveal'])
  assert.ok(models.every(entry => entry.group === 'video' || entry.group === 'image'))
})

test('«All» shows the types that have cards, and the user\'s own even when empty', () => {
  assert.deepEqual(homeSections(homeOrder(), 'all').map(section => section.group), ['image', 'video', 'audio', 'threeD', 'custom'])
  const sections = homeSections(homeOrder(OWN), 'all')
  assert.deepEqual(sections.at(-1)?.entries.map(entry => entry.id), ['a', 'b'])
  assert.equal(sections.flatMap(section => section.entries).length, homeOrder(OWN).length)
})

test('a chip shows its type alone, even with nothing in it', () => {
  for (const group of HOME_GROUPS) assert.deepEqual(homeSections(homeOrder(OWN), group).map(section => section.group), [group])
  assert.deepEqual(homeSections(homeOrder(), 'threeD')[0]?.entries.map(entry => entry.id), ['model3d'])
  assert.deepEqual(homeSections([], 'threeD'), [{ group: 'threeD', entries: [] }])
  assert.ok(homeSections(homeOrder(OWN), 'audio')[0]?.entries.every(entry => entry.group === 'audio'))
})

test('only a chip is a stored filter, and one of the earlier chips is not', () => {
  assert.ok(isHomeFilter('all'))
  assert.ok(isHomeFilter('threeD'))
  assert.ok(!isHomeFilter('people'))
  assert.ok(!isHomeFilter(null))
})
