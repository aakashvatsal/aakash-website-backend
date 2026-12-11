import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import axios from 'axios';
import { WealthService } from './wealth.service';

describe('IndianAPI HTTP request contract', () => {
  it('sends name only in the URL query, even with inherited Axios data', async () => {
    const requests: { method?: string; url?: string; body: string; key?: string }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        requests.push({ method: req.method, url: req.url, body, key: req.headers['x-api-key'] as string });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ companyName: 'IDBI Bank' }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const previous = axios.defaults.data;
    axios.defaults.data = { name: 'IDBI' };
    const interceptor = axios.interceptors.request.use(config => {
      config.data = { name: 'IDBI' };
      return config;
    });
    try {
      const service = new WealthService({} as never, {} as never, {} as never);
      const provider = service as unknown as { provider(url: string, params: Record<string, string>, headers: Record<string, string>, label: string): Promise<unknown> };
      const response = await provider.provider(`http://127.0.0.1:${(server.address() as AddressInfo).port}/stock`, { name: 'IDBI' }, { 'X-API-Key': 'test-only' }, 'IndianAPI');
      expect(response).toEqual({ companyName: 'IDBI Bank' });
      expect(requests).toEqual([{ method: 'GET', url: '/stock?name=IDBI', body: '', key: 'test-only' }]);
    } finally {
      axios.defaults.data = previous;
      axios.interceptors.request.eject(interceptor);
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  });
});
