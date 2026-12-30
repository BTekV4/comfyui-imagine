/**
 * The few globals the client's modules read while they load, for the tests
 * that import one: the page's language comes from its address and is written
 * on its document. Import it before the client.
 * @module test/helpers/page-globals
 */

Object.assign(globalThis, {
  location: { search: '', href: 'http://studio.test/', origin: 'http://studio.test' },
  document: { cookie: '', documentElement: {} },
})
