import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as http from 'node:http';
import * as https from 'node:https';
import { readFileSync } from 'node:fs';
import { makeRequest } from '../../src/api/client.js';

/**
 * Run `run` against a local HTTPS server that answers with `respond`.
 * The self-signed test certificate is trusted for the duration of the call.
 */
async function withLocalHttpsServer(
  respond: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  run: (port: number) => Promise<void>
): Promise<void> {
  const key = readFileSync('tests/fixtures/test-key.pem', 'utf-8');
  const cert = readFileSync('tests/fixtures/test-cert.pem', 'utf-8');
  const server = https.createServer({ key, cert }, respond);

  await new Promise<void>((resolve) => {
    server.listen(0, 'localhost', () => resolve());
  });

  // Wait for server to be fully ready (increased from 50ms to avoid ECONNREFUSED)
  await new Promise((resolve) => setTimeout(resolve, 200));

  const address = server.address() as { port: number };

  // Temporarily trust the test certificate for this process
  const originalCa = https.globalAgent.options.ca;
  https.globalAgent.options.ca = cert;

  try {
    await run(address.port);
  } finally {
    https.globalAgent.options.ca = originalCa;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('makeRequest', () => {
  test('sends auth header and parses JSON response', async () => {
    const authToken = 'test-token';
    const responseBody = { limits: [] };

    await withLocalHttpsServer(
      (req, res) => {
        // Assert auth header is present and sent raw, without a "Bearer" prefix
        assert.ok(req.headers.authorization, 'Should have Authorization header');
        assert.strictEqual(req.headers.authorization, authToken, 'Auth header should match token');

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(responseBody));
      },
      async (port) => {
        const result = await makeRequest({
          url: `https://localhost:${port}/api/monitor/usage/quota/limit`,
          authToken
        });

        assert.deepStrictEqual(result, responseBody);
      }
    );
  });

  test('rejects a 200 response whose envelope reports success: false', async () => {
    await withLocalHttpsServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 401, msg: 'Invalid API key', success: false }));
      },
      async (port) => {
        await assert.rejects(
          () => makeRequest({
            url: `https://localhost:${port}/api/monitor/usage/quota/limit`,
            authToken: 'test-token'
          }),
          (error: unknown) => {
            assert.ok(error instanceof Error, 'Rejection should be an Error');
            assert.ok(error.message.includes('### ⚠️ API Returned Error'), `Unexpected title: ${error.message}`);
            assert.ok(error.message.includes('- **Code**: 401'), 'Envelope code should be reported');
            assert.ok(error.message.includes('Invalid API key'), 'Envelope message should be reported');
            return true;
          }
        );
      }
    );
  });

  test('sanitizes the token from an envelope error message', async () => {
    const authToken = 'sk-envelope-secret';

    await withLocalHttpsServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 403, msg: `Token ${authToken} is blocked`, success: false }));
      },
      async (port) => {
        await assert.rejects(
          () => makeRequest({
            url: `https://localhost:${port}/api/monitor/usage/quota/limit`,
            authToken
          }),
          (error: unknown) => {
            assert.ok(error instanceof Error, 'Rejection should be an Error');
            assert.ok(!error.message.includes(authToken), 'Token must not leak into the error');
            return true;
          }
        );
      }
    );
  });

  test('decodes a multi-byte character split across two response chunks', async () => {
    const body = Buffer.from(
      JSON.stringify({ code: 1000, msg: '身份验证失败。', success: false }),
      'utf8'
    );
    // Cut inside the first character of the message: its first byte travels in
    // one chunk, the remaining bytes in the next.
    const splitAt = body.indexOf(Buffer.from('身')) + 1;

    await withLocalHttpsServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.write(body.subarray(0, splitAt));
        setTimeout(() => res.end(body.subarray(splitAt)), 10);
      },
      async (port) => {
        await assert.rejects(
          () => makeRequest({
            url: `https://localhost:${port}/api/monitor/usage/quota/limit`,
            authToken: 'test-token'
          }),
          (error: unknown) => {
            assert.ok(error instanceof Error, 'Rejection should be an Error');
            assert.ok(
              error.message.includes('身份验证失败'),
              `The message must survive the chunk boundary: ${error.message}`
            );
            assert.ok(!error.message.includes('\uFFFD'), 'No replacement characters');
            return true;
          }
        );
      }
    );
  });
});
