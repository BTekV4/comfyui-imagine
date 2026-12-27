/**
 * An action's cover: one decision, for the home page and for the panel.
 *
 * On 2026-11-04 the two surfaces each resolved it their own way: the
 * "Make video" card played the repo clip while the panel showed the image the
 * user had picked, so the same action had two different covers. Now there is
 * one table, and both surfaces mount the same component. Fixed cards draw the
 * repository's covers only: a personal cover belongs to a custom workflow.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { coverChoiceOf } from '../web/vendor-imagine/client/cover-plan.ts'

/** The repo clip for the animated cards (`CARD_MOTION` in job-cards.ts). */
const MOTION = '/imagine/video'

test('repo cover where the repo has a clip: the clip, with the image as the poster', () => {
  assert.deepEqual(coverChoiceOf('/imagine/video.webp', MOTION, false), {
    kind: 'video',
    src: '/imagine/video.webm',
    poster: '/imagine/video.webp',
    sources: [
      { src: '/imagine/video.webm', type: 'video/webm' },
      { src: '/imagine/video.mp4', type: 'video/mp4' },
    ],
  })
})

test('repo cover with no clip: the image', () => {
  assert.deepEqual(coverChoiceOf('/imagine/generate.webp', undefined, false), {
    kind: 'image',
    src: '/imagine/generate.webp',
  })
})

test('reduced motion: always an image, never a clip', () => {
  assert.deepEqual(coverChoiceOf('/imagine/video.webp', MOTION, true), {
    kind: 'image',
    src: '/imagine/video.webp',
  })
  assert.deepEqual(coverChoiceOf('/imagine/generate.webp', undefined, true), {
    kind: 'image',
    src: '/imagine/generate.webp',
  })
})

test('both surfaces mount the same component and do not resolve the cover themselves', () => {
  const surfaces = ['web/vendor-imagine/client/HomeView.tsx', 'web/vendor-imagine/client/WorkflowPanel.tsx'] as const
  for (const file of surfaces) {
    const source = readFileSync(file, 'utf8')
    const name = file.slice(file.lastIndexOf('/') + 1)
    assert.ok(source.includes("from './cover-media.tsx'"), `${name}: does not mount CoverMedia`)
    assert.ok(!source.includes('coverChoiceOf'), `${name}: chooses the cover itself`)
    assert.ok(!source.includes('?repo=1'), `${name}: builds a repo address itself`)
    assert.ok(!source.includes('?poster=1'), `${name}: asks for a personal poster`)
    assert.ok(!source.includes('/comfy-cover'), `${name}: asks the host for personal covers`)
  }
  const media = readFileSync('web/vendor-imagine/client/cover-media.tsx', 'utf8')
  assert.ok(media.includes('coverChoiceOf'), 'CoverMedia does not use the single decision')
})

test('the list of repo clips lives in one place', () => {
  // `coverChoiceOf` does not discover clips by trying a <video>: it is given
  // them. If someone added an animated card without passing it, this fails.
  const cards = readFileSync('web/vendor-imagine/client/job-cards.ts', 'utf8')
  const motion = cards.slice(cards.indexOf('CARD_MOTION'))
  const block = motion.slice(0, motion.indexOf('\n}'))
  for (const key of ['video', 'loop', 'objectSwap', 'relight', 'recreate']) {
    assert.ok(block.includes(`  ${key}: '/imagine/${key}',`), `CARD_MOTION does not name ${key}`)
  }
  const home = readFileSync('web/vendor-imagine/client/HomeView.tsx', 'utf8')
  assert.ok(home.includes('CARD_MOTION[card.id]'), 'the card grid does not pass the repo clip')
  assert.ok(home.includes('motion={motion}'), 'the card does not pass `motion` to CoverMedia')
  assert.ok(home.includes('CARD_MOTION[panelCard]'), 'the panel does not receive the repo clip')
})

test('fixed workflows no longer carry personal covers', () => {
  // The client no longer asks who has a personal cover, the settings no
  // longer upload one, and the host neither stores nor serves them: a cover
  // on the home page is always the repository's own file.
  assert.equal(existsSync('web/vendor-imagine/client/cover-kind.ts'), false, 'cover-kind.ts still exists')
  assert.equal(existsSync('server/src/covers.ts'), false, 'server covers.ts still exists')
  const settings = readFileSync('web/vendor-imagine/client/settings-workflow-tab.tsx', 'utf8')
  assert.ok(!settings.includes('/comfy-cover'), 'the workflow settings still upload covers')
  assert.ok(!settings.includes('imagine.settings.cover'), 'the workflow settings still label the cover field')
  const host = readFileSync('server/src/main.ts', 'utf8')
  assert.ok(!host.includes('/comfy-cover'), 'the host still serves the fixed-cover routes')
  const files = readFileSync('server/src/static.ts', 'utf8')
  assert.ok(!files.includes('coversDir'), 'the file service still applies a personal cover')
})
