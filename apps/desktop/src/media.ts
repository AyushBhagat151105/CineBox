import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { extname } from 'node:path';

export function byteRange(range: string | null, size: number) {
  if (!size) return null;
  if (!range) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end ? [start, end] : null;
}

export async function localVideo(file: string, request: Request) {
  const { size } = await stat(file);
  const range = request.headers.get('range');
  const bounds = byteRange(range, size);
  if (!bounds) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const [start, end] = bounds;
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
    'Content-Type': extname(file).toLowerCase() === '.webm' ? 'video/webm' : 'video/mp4',
  });
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  const stream = createReadStream(file, { start, end, signal: request.signal });
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status: range ? 206 : 200, headers });
}
