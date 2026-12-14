import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createLimiter, fetchBuffer } from './utils/http.js';

/**
 * 校验二进制魔数，防止把 404 HTML 错误页或空文件写入图标目录
 */
function detectImageExt(buf) {
  if (!buf || buf.length < 16) return '';
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // GIF
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') {
    return 'gif';
  }
  return '';
}

function buildLocalFileName(url, ext = 'webp') {
  const hash = crypto.createHash('sha1').update(url.toLowerCase()).digest('hex').slice(0, 8);
  let base = 'icon';
  try {
    const u = new URL(url);
    const rawBase = path.basename(u.pathname, path.extname(u.pathname));
    base = rawBase.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase().slice(0, 24) || 'icon';
  } catch {
    base = 'icon';
  }
  return `${base}-${hash}.${ext}`;
}

/**
 * 去重并发下载所有图标至 public/icons/，返回 remoteUrl -> relativePath 映射
 */
export async function downloadAllIcons(urls, iconsDir) {
  await fs.mkdir(iconsDir, { recursive: true });
  const existingFiles = new Set(await fs.readdir(iconsDir));

  const uniqueUrls = Array.from(new Set(urls.filter((u) => typeof u === 'string' && u.startsWith('http'))));
  console.log(`[icons] 待同步去重图标总数: ${uniqueUrls.length}`);

  const urlToLocal = new Map();
  const limiter = createLimiter(16);
  let completed = 0;
  let downloaded = 0;
  let cachedHit = 0;
  let failed = 0;

  await Promise.all(
    uniqueUrls.map((url) =>
      limiter(async () => {
        try {
          // 优先检查本地是否已有同 hash 图标（支持多扩展名复用）
          const defaultName = buildLocalFileName(url, 'webp');
          const prefix = defaultName.replace(/\.webp$/, '');
          let matchedExisting = '';
          for (const ext of ['webp', 'png', 'jpg', 'gif']) {
            const candidate = `${prefix}.${ext}`;
            if (existingFiles.has(candidate)) {
              matchedExisting = candidate;
              break;
            }
          }

          if (matchedExisting) {
            urlToLocal.set(url, `icons/${matchedExisting}`);
            cachedHit++;
            return;
          }

          const buf = await fetchBuffer(url, { timeoutMs: 12000, retries: 2 });
          const ext = detectImageExt(buf);
          if (!ext) {
            failed++;
            return;
          }

          const fileName = `${prefix}.${ext}`;
          await fs.writeFile(path.join(iconsDir, fileName), buf);
          existingFiles.add(fileName);
          urlToLocal.set(url, `icons/${fileName}`);
          downloaded++;
        } catch {
          failed++;
        } finally {
          completed++;
          if (completed % 250 === 0 || completed === uniqueUrls.length) {
            console.log(
              `[icons] 进度 ${completed}/${uniqueUrls.length} (新下载: ${downloaded}, 复用本地: ${cachedHit}, 不可用: ${failed})`
            );
          }
        }
      })
    )
  );

  return {
    urlToLocal,
    stats: {
      total: uniqueUrls.length,
      valid: urlToLocal.size,
      downloaded,
      cachedHit,
      failed
    }
  };
}
