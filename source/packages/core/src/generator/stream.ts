// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export async function* parseSSE(
  chunks: AsyncIterable<Buffer | string>,
): AsyncGenerator<any> {
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    let dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith(':')) continue;
      if (line === '') {
        if (dataLines.length > 0) {
          const data = dataLines.join('\n');
          dataLines = [];
          if (data === '[DONE]') continue;
          try {
            yield JSON.parse(data);
          } catch {
            /* skip malformed payload */
          }
        }
        continue;
      }
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
  }
}
