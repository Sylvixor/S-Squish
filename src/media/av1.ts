// AV1 in MP4 (AV1-ISOBMFF): samples are the encoder's OBUs minus temporal delimiters, and the
// av1C box carries the sequence header. Browsers don't always hand that box over, so it is built here.

type Obu = { type: number; start: number; end: number; payload: number; sized: boolean };

const OBU_SEQUENCE_HEADER = 1;
const OBU_TEMPORAL_DELIMITER = 2;

function leb128(d: Uint8Array, o: number) {
  let value = 0;
  for (let i = 0; i < 8; i++) {
    const b = d[o + i];
    value += (b & 0x7f) * 2 ** (7 * i);
    if (!(b & 0x80)) return { value, length: i + 1 };
  }
  throw new Error('bad AV1 OBU size');
}

function obus(d: Uint8Array) {
  const list: Obu[] = [];
  for (let o = 0; o < d.length; ) {
    const h = d[o];
    const head = 1 + ((h >> 2) & 1); // header byte, plus the extension byte if present
    const sized = !!((h >> 1) & 1);
    const size = sized ? leb128(d, o + head) : { value: d.length - o - head, length: 0 };
    const payload = o + head + size.length;
    list.push({ type: (h >> 3) & 15, start: o, end: payload + size.value, payload, sized });
    o = payload + size.value;
  }
  return list;
}

export function stripTemporalDelimiters(d: Uint8Array) {
  const keep = obus(d).filter(o => o.type !== OBU_TEMPORAL_DELIMITER);
  const length = keep.reduce((n, o) => n + o.end - o.start, 0);
  if (length === d.length) return d;
  const out = new Uint8Array(length);
  let at = 0;
  for (const o of keep) out.set(d.subarray(o.start, o.end), at), (at += o.end - o.start);
  return out;
}

// The av1C record for a stream of 8-bit 4:2:0 frames, from the sequence header in a keyframe
export function av1Config(keyframe: Uint8Array) {
  const seq = obus(keyframe).find(o => o.type === OBU_SEQUENCE_HEADER);
  if (!seq) return null;
  let bit = 0;
  const p = keyframe.subarray(seq.payload, seq.end);
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = v * 2 + ((p[bit >> 3] >> (7 - (bit & 7))) & 1);
    return v;
  };
  const profile = read(3);
  read(1); // still_picture
  let level: number;
  let tier = 0;
  if (read(1)) {
    level = read(5); // reduced_still_picture_header
  } else {
    if (read(1)) {
      // timing_info
      read(32), read(32);
      if (read(1)) {
        let zeros = 0;
        while (!read(1)) zeros++;
        read(zeros); // num_ticks_per_picture, uvlc
      }
      if (read(1)) read(5), read(32), read(5), read(5); // decoder_model_info
    }
    read(1); // initial_display_delay_present_flag: only matters after the level and tier read here
    read(5); // operating_points_cnt_minus_1
    read(12); // operating_point_idc[0]
    level = read(5);
    if (level > 7) tier = read(1);
  }
  // The sequence header OBU as stored in av1C must carry its size field
  let header = keyframe.subarray(seq.start, seq.end);
  if (!seq.sized) {
    const size = seq.end - seq.payload;
    const sizeBytes: number[] = [];
    for (let v = size; ; v = Math.floor(v / 128)) {
      sizeBytes.push((v & 0x7f) | (v >= 128 ? 0x80 : 0));
      if (v < 128) break;
    }
    const head = keyframe.subarray(seq.start, seq.payload);
    header = new Uint8Array([head[0] | 2, ...head.subarray(1), ...sizeBytes, ...keyframe.subarray(seq.payload, seq.end)]);
  }
  const out = new Uint8Array(4 + header.length);
  out[0] = 0x81; // marker, version 1
  out[1] = (profile << 5) | level;
  out[2] = (tier << 7) | (1 << 3) | (1 << 2); // 8-bit, colour, 4:2:0 subsampling, unknown sample position
  out[3] = 0; // no initial presentation delay
  out.set(header, 4);
  return out;
}
