import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function until(predicate, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return;
    await delay(70);
  }
  throw new Error('Timed out: ' + description);
}

async function connect(child) {
  let info = '';
  let failure;
  child.stderr.on('data', chunk => { info += chunk; });
  child.once('error', error => { failure = error; });
  await until(() => {
    if (failure) throw failure;
    return info.includes('DevTools listening on ws://127.0.0.1:');
  }, 'local browser started');
  const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(info)[1];
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const socket = new WebSocket(tabs.find(item => item.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data);
    if (pending.has(result.id)) pending.get(result.id)(result);
  });
  async function send(method, params = {}) {
    const id = ++sequence;
    let timer;
    const reply = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Browser request timed out: ' + method)), 8_000);
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    }).finally(() => {
      clearTimeout(timer);
      pending.delete(id);
    });
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  }
  return {
    close: () => socket.close(), send,
    async evaluate(action) {
      const outcome = await send('Runtime.evaluate', {
        expression: '(' + action.toString() + ')()', returnByValue: true, awaitPromise: true,
      });
      if (outcome.exceptionDetails) throw new Error(outcome.exceptionDetails.exception?.description ?? outcome.exceptionDetails.text);
      return outcome.result.value;
    },
  };
}

const directory = await mkdtemp(join(tmpdir(), 'joinery-browser-'));
const server = spawn(process.execPath, ['serve.mjs'], {
  stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
});
let address = '', serverLog = '';
server.stdout.on('data', chunk => { address += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });
const serverClosed = new Promise(resolve => server.once('close', resolve));
let browser, closed, page;
try {
  await until(() => address.includes('JoineryPlan at'), 'Node service');
  const origin = address.trim().split(' ').at(-1);
  browser = spawn(process.env.CHROMIUM_BIN ?? 'chromium', [
    '--headless', '--disable-gpu', '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1', '--window-size=1190,1000',
    '--user-data-dir=' + join(directory, 'profile'), 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  closed = new Promise(resolve => browser.once('close', resolve));
  page = await connect(browser);
  const evaluate = page.evaluate;
  await page.send('Page.navigate', { url: origin });
  await until(() => evaluate(() => !!document.querySelector('#run button[data-move="S"]')), 'rehearsal initialized');
  await evaluate(() => {
    document.querySelector('#run button[data-move="S"]').click();
    window.verifyInstalled = () => document.querySelector('#canvas [data-joint="S"] .wire').classList.contains('installed');
    window.shop = document.querySelector('#shop-desk');
    window.panel = key => shop.querySelector('[data-shop-room="' + key + '"]').click();
    window.press = text => [...shop.querySelectorAll('button')].find(button => button.textContent === text).click();
    window.see = text => shop.textContent.includes(text);
    window.fill = (name, value) => {
      const control = shop.querySelector('[name="' + name + '"]');
      control.value = value;
      control.dispatchEvent(new Event('change', { bubbles: true }));
    };
    document.querySelector('#shop').click();
    press('试用合成料单');
    panel('saw');
  });
  await until(() => evaluate(() => see('毛坯排料') && !!shop.querySelector('.shop-plot svg')), 'cut sheets generated from live sample');
  assert.ok(await evaluate(() => verifyInstalled()));
  await evaluate(() => {
    press('下载排料和落锯图');
    panel('take');
    fill('person', '网页仓管员');
    press('登记领用');
  });
  await until(() => evaluate(() => see('网页仓管员') && !!shop.querySelector('[name="id"]')), 'stock issue persists');
  await evaluate(() => { press('登记返库'); });
  await until(() => evaluate(() => see('返还已登记')), 'stock return accepted');
  await evaluate(() => { panel('quality'); fill('worker', '验收人'); press('登记量测'); });
  await until(() => evaluate(() => see('验收人') && see('实际读数已记录')), 'measurement uses genuine baseline');
  await evaluate(() => { panel('buying'); press('加入询价试算'); });
  await until(() => evaluate(() => see('模拟以到货全长')), 'purchase is simulated');
  await evaluate(() => {
    panel('counts');
    fill('observed', 5);
    fill('place', '临时复核架');
    fill('note', '实数与仓位均现场核对');
    press('记录本批实存');
    shop.querySelector('[aria-label="确认改账 A-1500"]').click();
    fill('operator', '班组签收');
    press('确认勾选并更新库存');
  });
  await until(() => evaluate(() => see('班组签收') && see('已经改账')), 'receipt saved after signed count');
  await evaluate(() => { press('关闭'); document.querySelector('#shop').click(); panel('counts'); });
  assert.ok(await evaluate(() => see('班组签收') && verifyInstalled()));
  console.log('JoineryPlan Edge PASS: rehearsal state, generated diagram, loan and return, measured QA, purchase and signed stock count');
} catch (error) {
  if (page) console.error(await page.evaluate(() => document.querySelector('#shop-desk')?.innerText ?? document.body.innerText));
  if (serverLog) console.error(serverLog);
  throw error;
} finally {
  page?.close();
  if (browser) { browser.kill(); await closed; }
  server.kill();
  await serverClosed;
  await rm(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
}
