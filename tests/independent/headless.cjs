'use strict';
require('../hosted-only.cjs');

// Runs one exact local editor in a temporary, offline context.
// The executable is the standalone headless shell, never a user's browser.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function runEditor(filename, expected, run, { downloads = false } = {}) {
  assert.match(expected || '', /^[0-9a-f]{64}$/, 'Expected the editor SHA-256');
  const local = fs.realpathSync(filename);
  const digest = sha256(fs.readFileSync(local));
  assert.equal(digest, expected, 'Wrong editor selected');
  const endpoint = pathToFileURL(local).href;
  const bin = fs.realpathSync(process.env.LA_HEADLESS_SHELL);
  assert.match(path.basename(bin), /^(chrome-headless-shell|headless_shell)(\.exe)?$/);
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({
    executablePath: bin, headless: true, chromiumSandbox: true, timeout: 10000,
    args: ['--disable-background-networking', '--disable-extensions',
      '--disable-component-update', '--disable-sync', '--no-first-run']
  });
  try {
    const errors = [];
    const ctx = await browser.newContext({
      offline: true, serviceWorkers: 'block', acceptDownloads: downloads,
      locale: 'zh-CN', viewport: { width: 1440, height: 980 }
    });
    ctx.setDefaultTimeout(7500);
    await ctx.route('**/*', route => {
      const url = route.request().url();
      if (url === endpoint || /^(data|blob):/.test(url)) return route.continue();
      errors.push('unexpected request');
      return route.abort();
    });
    ctx.on('page', page => {
      page.on('pageerror', e => errors.push(e.name));
      page.on('websocket', () => errors.push('unexpected socket'));
      page.on('popup', () => errors.push('unexpected popup'));
      page.on('dialog', dialog => {
        if (['confirm', 'beforeunload'].includes(dialog.type())) return dialog.accept();
        errors.push('unexpected ' + dialog.type());
        return dialog.dismiss();
      });
      if (!downloads) page.on('download', d => {
        errors.push('unexpected download');
        return d.cancel();
      });
    });
    const page = await ctx.newPage();
    await page.goto(endpoint, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof filing === 'object' && typeof photoDrafts === 'object');
    const result = await run(page);
    assert.deepEqual(errors, []);
    assert.equal(sha256(fs.readFileSync(local)), digest, 'Editor changed during inspection');
    return { sha256: digest, engine: browser.version(), synthetic: true, hostWord: false, result };
  } finally {
    await browser.close();
  }
}

// Designed to run through page.evaluate. No files, stored profiles or external images.
function makeLetter({ large = false, offset = 0 } = {}) {
  function picture(number) {
    const w = large ? 410 : 80, h = large ? 306 : 48;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(w, h);
    let x = 7096 + number;
    for (let k = 0; k < pixels.data.length; k += 4) {
      for (let j = 0; j < 3; j++) {
        x = (Math.imul(1664525, x) + 1013904223) >>> 0;
        pixels.data[k + j] = x >>> 24;
      }
      pixels.data[k + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return { url: canvas.toDataURL('image/png'), w, h };
  }
  return {
    version: 1, template: 'legacy', mode: 'both', footerMode: 'standard',
    subject: '关于测试图注关联的函', to: '示例收文单位',
    date: '2026-01-01', signDate: '2026-01-01', seq: '015', numberYear: '', numberMonth: '',
    body: '请复核所附四幅示意图及相应图注。\n本件仅用于测试。', closing: '请予核对。',
    org: '合成服务中心', branch: '', stem: 'DEMO', agent: '', receiver: '', salute: 'auto',
    embed: false, sync: false, attachment: '', level: '普通',
    blocks: [0, 1, 2, 3].map(n => ({
      kind: 'photo', trade: '', drawing: '', place: '', problem: '', advice: '',
      caption: '合成图注' + (n + 1), pics: [picture(n + offset)]
    }))
  };
}

module.exports = { runEditor, makeLetter, sha256 };
