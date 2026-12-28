import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8');

const requiredFiles = [
  'cases/personal-ai-workspace/index.html',
  'cases/personal-ai-workspace/styles.css',
  'demos/personal-ai-workspace/index.html',
  'demos/personal-ai-workspace/styles.css',
  'demos/personal-ai-workspace/app.js',
  'assets/personal-ai-workspace-preview.png',
  'assets/personal-ai-workspace-desktop.png',
  'assets/personal-ai-workspace-mobile.png',
  'assets/personal-ai-workspace-fallback.png',
  'assets/personal-ai-workspace-done.png',
];

const publicFiles = [
  'index.html',
  'README.md',
  'cases/personal-ai-workspace/index.html',
  'demos/personal-ai-workspace/index.html',
  'demos/personal-ai-workspace/styles.css',
  'demos/personal-ai-workspace/app.js',
];

test('個人AI UIの事例・デモ・プレビュー画像が揃っている', () => {
  for (const file of requiredFiles) {
    assert.equal(existsSync(join(root, file)), true, `${file} がありません`);
  }
});

test('トップページから事例とデモへ相対リンクできる', () => {
  const index = read('index.html');
  assert.match(index, /href="cases\/personal-ai-workspace\/"/);
  assert.match(index, /href="demos\/personal-ai-workspace\/"/);
  assert.match(index, /src="assets\/personal-ai-workspace-preview\.png"/);
  assert.match(index, /自主制作（個人開発）/);
  assert.match(index, /個人運用/);
  assert.doesNotMatch(index, /導入前後/);
  assert.doesNotMatch(index, /本番運用中/);
});

test('事例ページとデモが相互に辿れる', () => {
  const casePage = read('cases/personal-ai-workspace/index.html');
  const demoPage = read('demos/personal-ai-workspace/index.html');
  assert.match(casePage, /href="\.\.\/\.\.\/demos\/personal-ai-workspace\/"/);
  assert.match(casePage, /href="\.\.\/\.\.\/"/);
  assert.match(demoPage, /href="\.\.\/\.\.\/"/);
  assert.match(demoPage, /data-quick="research"/);
  assert.match(demoPage, /data-model="auto"/);
  assert.match(read('demos/personal-ai-workspace/app.js'), /Model A → Model B/);
  assert.match(demoPage, /外部へ送信しません/);
  assert.match(casePage, /IP制限/);
  assert.match(casePage, /単一ユーザー/);
});

test('公開ファイルに秘密情報や実在の識別子を含めない', () => {
  const forbidden = [
    /venice/i,
    /日新/,
    /100\.\d{1,3}\.\d{1,3}\.\d{1,3}/,
    /api[_-]?key/i,
    /BEGIN (RSA |OPENSSH )?PRIVATE KEY/,
    /uncensored/i,
  ];

  for (const file of publicFiles) {
    const content = read(file);
    for (const pattern of forbidden) {
      assert.equal(pattern.test(content), false, `${file} に ${pattern} が含まれています`);
    }
  }
});
