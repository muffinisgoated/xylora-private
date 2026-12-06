"""Reproduce the empty-table lookup fix for the exact 26.3 client WASM build."""

import hashlib
import sys

EXPECTED_HASH = "1faa4717c2e941a2f1e68912c3217c2cefa3ae4875a70cfe5bd60b739e6bffcf"
PATCHED_HASH = "dc295787cdd04d78dc67f6014e85e0c4a62fd7ed1f873df1da77395465f0d501"
OFFSET = 0x7A432A


def read_uleb(data, offset):
    value = 0
    for shift in range(0, 35, 7):
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
    raise ValueError("Invalid LEB128")


def uleb(value):
    result = bytearray()
    while value >= 128:
        result.append((value & 127) | 128)
        value >>= 7
    result.append(value)
    return bytes(result)


def main(source, destination):
    with open(source, "rb") as input_file:
        data = input_file.read()
    if hashlib.sha256(data).hexdigest() != EXPECTED_HASH:
        raise ValueError("Unexpected client binary")
    if data[OFFSET - 6:OFFSET + 1] != bytes.fromhex("fb020c02fb0f6f"):
        raise ValueError("Unexpected lookup instruction sequence")

    pos = 8
    while pos < len(data):
        section_start = pos
        section_id = data[pos]
        length, content = read_uleb(data, pos + 1)
        end = content + length
        if section_id == 10:
            break
        pos = end
    else:
        raise ValueError("Code section missing")

    count, body_pos = read_uleb(data, content)
    for index in range(count):
        body_header = body_pos
        body_size, body_start = read_uleb(data, body_header)
        body_end = body_start + body_size
        if body_start <= OFFSET < body_end:
            break
        body_pos = body_end
    else:
        raise ValueError("Crash offset is not in a function")

    # An empty table has no matching entry; use the lookup's existing null result.
    guard = bytes.fromhex("2206450440d00b0f0b2006")
    new_body = data[body_start:OFFSET] + guard + data[OFFSET:body_end]
    new_section = data[content:body_header] + uleb(len(new_body)) + new_body + data[body_end:end]
    patched = data[:section_start + 1] + uleb(len(new_section)) + new_section + data[end:]
    if hashlib.sha256(patched).hexdigest() != PATCHED_HASH:
        raise ValueError("Unexpected patched binary")
    with open(destination, "xb") as output:
        output.write(patched)
    print("Patched code-body index", index, "input bytes", len(data), "output bytes", len(patched))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python patch-xc-empty-lookup.py INPUT.wasm OUTPUT.wasm")
    main(sys.argv[1], sys.argv[2])
