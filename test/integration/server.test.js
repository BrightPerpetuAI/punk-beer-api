import { spawn } from 'node:child_process';
import { expect } from 'chai';

describe('server process', () => {
  it('starts, serves /health, and shuts down on SIGTERM', async function () {
    this.timeout(8000);

    const child = spawn(process.execPath, ['src/server.js'], {
      env: {
        ...process.env,
        PORT: '34567',
        DATABASE_PATH: ':memory:',
        NODE_ENV: 'test',
        SERVE_CLIENT: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const started = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes('listening')) {
          clearTimeout(timer);
          resolve(true);
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`server exited early with ${code}`));
      });
    });

    expect(started).to.equal(true);

    const response = await fetch('http://127.0.0.1:34567/health');
    expect(response.status).to.equal(200);
    expect(await response.json()).to.deep.equal({ status: 'ok' });

    const exited = new Promise((resolve) => child.on('exit', resolve));
    child.kill('SIGTERM');
    const code = await exited;
    expect(code).to.equal(0);
  });
});
