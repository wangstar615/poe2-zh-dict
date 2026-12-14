import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CACHE_DIR = path.resolve(process.cwd(), 'scripts/.cache');

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
};

/**
 * 并发控制器
 * @param {number} concurrency
 */
export function createLimiter(concurrency = 6) {
  let active = 0;
  const queue = [];

  const next = () => {
    if (active >= concurrency || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };

  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

function getCacheFilePath(key) {
  const hash = crypto.createHash('sha1').update(key).digest('hex');
  return path.join(CACHE_DIR, `${hash}.cache`);
}

async function readCache(cacheFile, ttlMs) {
  try {
    const stat = await fs.stat(cacheFile);
    if (ttlMs > 0 && Date.now() - stat.mtimeMs > ttlMs) {
      return null;
    }
    return await fs.readFile(cacheFile, 'utf8');
  } catch {
    return null;
  }
}

async function writeCache(cacheFile, text) {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cacheFile, text, 'utf8');
  } catch {
    // 忽略缓存写入错误
  }
}

async function curlText(url, { method = 'GET', headers = {}, body = '', timeoutMs = 15000 } = {}) {
  const args = [
    '-sL',
    '--compressed',
    '--max-time',
    String(Math.ceil(timeoutMs / 1000)),
    '-X',
    method,
    '-w',
    '\n__HTTP_STATUS__:%{http_code}'
  ];

  const merged = { ...DEFAULT_HEADERS, ...headers };
  for (const [k, v] of Object.entries(merged)) {
    args.push('-H', `${k}: ${v}`);
  }
  if (body && method !== 'GET') {
    args.push('--data', body);
  }
  args.push(url);

  const { stdout } = await execFileAsync('curl', args, {
    maxBuffer: 64 * 1024 * 1024
  });

  const markerIdx = stdout.lastIndexOf('\n__HTTP_STATUS__:');
  if (markerIdx === -1) {
    throw new Error(`curl failed without status marker for ${url}`);
  }
  const status = Number(stdout.slice(markerIdx + '\n__HTTP_STATUS__:'.length).trim());
  const text = stdout.slice(0, markerIdx);
  return { status, text };
}

/**
 * 带缓存、重试与 curl 回退的文本请求
 */
export async function fetchText(
  url,
  {
    method = 'GET',
    headers = {},
    body = '',
    cacheKey = '',
    ttlMs = 24 * 60 * 60 * 1000,
    timeoutMs = 15000,
    retries = 2,
    allow404 = false
  } = {}
) {
  const key = cacheKey || `${method}:${url}:${body}`;
  const cacheFile = getCacheFilePath(key);

  const cached = await readCache(cacheFile, ttlMs);
  if (cached !== null) {
    if (cached === '__404__' && allow404) return '';
    if (cached !== '__404__') return cached;
  }

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const mergedHeaders = { ...DEFAULT_HEADERS, ...headers };
      const res = await fetch(url, {
        method,
        headers: mergedHeaders,
        body: method !== 'GET' && body ? body : undefined,
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (res.status === 404 && allow404) {
        await writeCache(cacheFile, '__404__');
        return '';
      }

      if (res.ok) {
        const text = await res.text();
        if (text && !isBlockedChallenge(text)) {
          await writeCache(cacheFile, text);
          return text;
        }
      }

      // 若遇 403/503/TLS 指纹校验，回退使用系统 curl
      const curlRes = await curlText(url, { method, headers, body, timeoutMs });
      if (curlRes.status === 404 && allow404) {
        await writeCache(cacheFile, '__404__');
        return '';
      }
      if (curlRes.status >= 200 && curlRes.status < 300) {
        if (isBlockedChallenge(curlRes.text)) {
          throw new Error(`CAPTCHA_CHALLENGE on ${url}`);
        }
        await writeCache(cacheFile, curlRes.text);
        return curlRes.text;
      }
      lastErr = new Error(`HTTP ${curlRes.status} for ${url}`);
    } catch (err) {
      lastErr = err;
      try {
        const curlRes = await curlText(url, { method, headers, body, timeoutMs });
        if (curlRes.status === 404 && allow404) {
          await writeCache(cacheFile, '__404__');
          return '';
        }
        if (curlRes.status >= 200 && curlRes.status < 300) {
          if (isBlockedChallenge(curlRes.text)) {
            throw new Error(`CAPTCHA_CHALLENGE on ${url}`);
          }
          await writeCache(cacheFile, curlRes.text);
          return curlRes.text;
        }
        lastErr = new Error(`HTTP ${curlRes.status} for ${url}`);
      } catch (curlErr) {
        lastErr = curlErr;
      }
    }

    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }

  throw lastErr || new Error(`Failed to fetch ${url}`);
}

export async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options);
  if (!text) return null;
  return JSON.parse(text);
}

/**
 * 下载二进制 Buffer（用于离线图标同步），支持 curl 自动回退
 */
export async function fetchBuffer(url, { timeoutMs = 12000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': DEFAULT_HEADERS['User-Agent'],
          Accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (res.status === 404) return null;
      if (res.ok) {
        const ab = await res.arrayBuffer();
        return Buffer.from(ab);
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }

    try {
      const { stdout } = await execFileAsync(
        'curl',
        [
          '-sL',
          '--fail',
          '--max-time',
          String(Math.ceil(timeoutMs / 1000)),
          '-A',
          DEFAULT_HEADERS['User-Agent'],
          url
        ],
        { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }
      );
      if (stdout && stdout.length > 0) return stdout;
    } catch (curlErr) {
      lastErr = curlErr;
    }

    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  return null;
}

function isBlockedChallenge(text) {
  if (!text || text.length > 40000) return false;
  return (
    text.includes('cf-turnstile') ||
    text.includes('challenge-platform') ||
    (text.includes('Just a moment...') && text.includes('Cloudflare'))
  );
}
