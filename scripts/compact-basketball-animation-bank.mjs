// GLTFExporter writes a separate buffer view, accessor and sampler for each channel, including
// thousands of identical time sequences and constant scale values. Share those by content.
// Quaternion outputs use glTF's normalized signed shorts (max component error 1/65534).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function compactBasketballAnimationBank(buffer) {
  const jsonSize = buffer.readUInt32LE(12);
  const doc = JSON.parse(buffer.subarray(20, 20 + jsonSize));
  const binary = buffer.subarray(28 + jsonSize);
  const accessors = [],
    chunks = [],
    byData = new Map(),
    remapped = new Map();
  let byteLength = 0;
  function accessor(old, rotation) {
    const originalKey = old + ':' + rotation;
    if (remapped.has(originalKey)) return remapped.get(originalKey);
    const a = doc.accessors[old],
      view = doc.bufferViews[a.bufferView];
    assert(!view.byteStride && a.componentType === 5126);
    const count = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const offset = (view.byteOffset || 0) + (a.byteOffset || 0);
    let bytes = binary.subarray(offset, offset + count * 4);
    if (rotation) {
      const compact = Buffer.allocUnsafe(count * 2);
      for (let i = 0; i < count; i++)
        compact.writeInt16LE(
          Math.max(-32767, Math.min(32767, Math.round(bytes.readFloatLE(i * 4) * 32767))),
          i * 2,
        );
      bytes = compact;
    }
    const hash = a.type + rotation + createHash('sha256').update(bytes).digest('hex');
    let index = byData.get(hash);
    if (index === undefined) {
      index = accessors.length;
      byData.set(hash, index);
      const align = (4 - (byteLength % 4)) % 4;
      if (align) {
        chunks.push(Buffer.alloc(align));
        byteLength += align;
      }
      accessors.push({
        bufferView: 0,
        byteOffset: byteLength,
        componentType: rotation ? 5122 : 5126,
        ...(rotation ? { normalized: true } : {}),
        count: a.count,
        type: a.type,
        ...(a.type === 'SCALAR' ? { min: a.min, max: a.max } : {}),
      });
      chunks.push(bytes);
      byteLength += bytes.length;
    }
    remapped.set(originalKey, index);
    return index;
  }
  for (const animation of doc.animations) {
    const samplers = [],
      indices = new Map();
    for (const channel of animation.channels) {
      const old = animation.samplers[channel.sampler],
        input = accessor(old.input, false),
        output = accessor(old.output, channel.target.path === 'rotation'),
        interpolation = old.interpolation ?? 'LINEAR',
        key = input + ':' + output + ':' + interpolation;
      if (!indices.has(key)) {
        indices.set(key, samplers.length);
        samplers.push({ input, output, ...(interpolation === 'LINEAR' ? {} : { interpolation }) });
      }
      channel.sampler = indices.get(key);
    }
    animation.samplers = samplers;
  }
  doc.accessors = accessors;
  doc.bufferViews = [{ buffer: 0, byteOffset: 0, byteLength }];
  doc.buffers = [{ byteLength }];
  const json = Buffer.from(JSON.stringify(doc)),
    jsonLength = Math.ceil(json.length / 4) * 4,
    binLength = Math.ceil(byteLength / 4) * 4;
  const out = Buffer.alloc(28 + jsonLength + binLength);
  out.write('glTF');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jsonLength, 12);
  out.write('JSON', 16);
  out.fill(32, 20, 20 + jsonLength);
  json.copy(out, 20);
  out.writeUInt32LE(binLength, 20 + jsonLength);
  out.write('BIN\0', 24 + jsonLength);
  Buffer.concat(chunks).copy(out, 28 + jsonLength);
  return out;
}
