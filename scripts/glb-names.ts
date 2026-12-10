import { readFileSync } from 'node:fs';

const GLB_MAGIC = 0x46546c67; // "glTF"

export function readNodeNames(buf: Uint8Array): string[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB file');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLength))) as {
    nodes?: { name?: string }[];
  };
  return (json.nodes ?? []).map((n) => n.name).filter((n): n is string => typeof n === 'string');
}

export function modelNodeNames(model: string): Set<string> {
  return new Set(readNodeNames(readFileSync(new URL(`../public/models/${model}.glb`, import.meta.url))));
}
