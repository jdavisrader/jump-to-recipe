/**
 * @jest-environment node
 */
import http from 'http';
import type { AddressInfo } from 'net';
import { readCappedBytes, safeFetch } from '../safe-fetch';

describe('safeFetch caller signal', () => {
  it('stops a download that stalls after the headers arrive', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.write('partial');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    // Loopback is blocked by design, so send a public address to the test server
    const realFetch = global.fetch;
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation((_url, init) => realFetch(`http://127.0.0.1:${port}`, init));

    try {
      const controller = new AbortController();
      const response = await safeFetch('http://8.8.8.8/photo.jpg', { signal: controller.signal });
      const download = readCappedBytes(response);
      setTimeout(() => controller.abort(new Error('too slow')), 50);
      await expect(download).rejects.toThrow('too slow');
    } finally {
      fetchSpy.mockRestore();
      server.closeAllConnections();
      server.close();
    }
  });
});
