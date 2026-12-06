const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/spotify.html'), 'utf8');
const code = html.slice(html.indexOf('function scrollNpTitle('), html.indexOf('function renderNP()'));

test('only overflowing titles scroll and adapt when the panel resizes', () => {
  let observer;
  const classes = new Set();
  const properties = new Map();
  const text = {
    scrollWidth: 350,
    classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) },
    style: { setProperty: (name, value) => properties.set(name, value) }
  };
  const title = { clientWidth: 200, querySelector: () => text };
  const context = vm.createContext({
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; observer = this; }
      observe() {}
    }
  });
  vm.runInContext('let npTitleObserver=null;\n' + code, context);

  context.scrollNpTitle(title);
  assert.equal(classes.has('scrolling'), true);
  assert.equal(properties.get('--title-shift'), '-150px');
  assert.ok(parseFloat(properties.get('--title-duration')) >= 10);

  title.clientWidth = 0;
  observer.callback();
  assert.equal(classes.has('scrolling'), false);
  title.clientWidth = 400;
  observer.callback();
  assert.equal(classes.has('scrolling'), false);
  title.clientWidth = 300;
  observer.callback();
  assert.equal(classes.has('scrolling'), true);
  assert.equal(properties.get('--title-shift'), '-50px');
});
