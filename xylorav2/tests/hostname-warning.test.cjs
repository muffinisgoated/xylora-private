const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../public/js/hostname-warning.js'), 'utf8');

function visit(hostname, pathname = '/') {
  let redirect;
  let ready;
  const body = { hidden: true };
  vm.runInNewContext(script, {
    location: { hostname, pathname, replace: target => { redirect = target; } },
    document: { body, addEventListener: (event, handler) => { if (event === 'DOMContentLoaded') ready = handler; } }
  });
  if (ready) ready();
  return { redirect, hidden: body.hidden };
}

test('only subdomains of the two domains see the warning', () => {
  for (const host of ['foo.point2.cloud', 'a.b.duclinh.net', 'FOO.POINT2.CLOUD.']) {
    assert.equal(visit(host).redirect, '/hostname-warning.html');
    assert.equal(visit(host, '/hostname-warning.html').hidden, false);
  }
  for (const host of ['point2.cloud', 'duclinh.net', 'notpoint2.cloud', 'foo.point2.cloud.example', 'security.hellohealthiness.co.uk', 'xylora.org']) {
    assert.equal(visit(host).redirect, undefined);
    assert.equal(visit(host, '/hostname-warning.html').hidden, true);
    assert.equal(visit(host, '/hostname-warning.html').redirect, '/');
  }
});

test('normal entry pages do not load a warning script or redirect unrelated hosts', () => {
  for (const page of ['index.html', 'home.html']) {
    const html = fs.readFileSync(path.join(__dirname, '../public', page), 'utf8');
    const guard = html.match(/<script data-xylora-hostname-guard>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(guard, `${page} must check the hostname inline`);
    assert.doesNotMatch(html, /<script src="\/js\/hostname-warning\.js/);
    for (const [hostname, expected] of [
      ['xylora.org', undefined],
      ['other.example', undefined],
      ['point2.cloud', undefined],
      ['foo.point2.cloud', '/hostname-warning.html'],
      ['a.b.duclinh.net', '/hostname-warning.html']
    ]) {
      let redirect;
      vm.runInNewContext(guard, { location: { hostname, replace: target => { redirect = target; } } });
      assert.equal(redirect, expected, `${page}: ${hostname}`);
    }
  }
});
