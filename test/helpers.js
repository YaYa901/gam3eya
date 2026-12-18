import { createApp } from '../server.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function startApp(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gam3eya-'));
  const dbUrl = options.dbUrl ?? `file:${join(dir, 'test.db')}`;
  const app = await createApp({ dbUrl, limits: { signup: 1000, login: 1000, join: 1000, api: 10000 } });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    server,
    base,
    db: app.locals.db,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function makeClient(base) {
  const jar = new Map();
  const client = {
    jar,
    get csrf() {
      return jar.get('csrf') ?? '';
    },
    async request(path, { method = 'GET', body, form, headers = {} } = {}) {
      const requestHeaders = { ...headers };
      if (jar.size) {
        requestHeaders.cookie = [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
      }
      let payload;
      if (form) {
        requestHeaders['content-type'] = 'application/x-www-form-urlencoded';
        payload = new URLSearchParams(form).toString();
      } else if (body !== undefined) {
        requestHeaders['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const response = await fetch(`${base}${path}`, {
        method,
        headers: requestHeaders,
        body: payload,
        redirect: 'manual',
      });
      const setCookies = response.headers.getSetCookie?.() ?? [];
      for (const cookie of setCookies) {
        const [pair] = cookie.split(';');
        const index = pair.indexOf('=');
        jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
      }
      return response;
    },
    async api(path, { method = 'GET', body } = {}) {
      const response = await client.request(path, {
        method,
        body,
        headers: { 'x-csrf-token': client.csrf, accept: 'application/json' },
      });
      const data = await response.json().catch(() => ({}));
      return { response, data };
    },
    async signup({ name, email, password = 'password123' }) {
      const response = await client.request('/signup', {
        method: 'POST',
        form: { _csrf: client.csrf, name, email, password },
      });
      return response;
    },
  };
  return client;
}

export async function signedUpClient(base, name, email) {
  const client = makeClient(base);
  await client.request('/');
  await client.signup({ name, email });
  return client;
}
