#!/usr/bin/env python3
"""Minimal Nordic SDK11 legacy serial DFU client (Adafruit nRF52 bootloader)."""
import struct
import sys
import time

import serial

DFU_INIT_PACKET, DFU_START_PACKET, DFU_DATA_PACKET, DFU_END_PACKET = 1, 3, 4, 5
PAGE_ERASE_S = 0.0897
PAGE_WRITE_S = 0.1024
CHUNK = 512


def crc16(data, crc=0xFFFF):
    for b in data:
        crc = ((crc >> 8) & 0xFF) | ((crc << 8) & 0xFF00)
        crc ^= b
        crc ^= (crc & 0xFF) >> 4
        crc ^= (crc << 8) << 4
        crc ^= ((crc & 0xFF) << 4) << 1
        crc &= 0xFFFF
    return crc


def slip_escape(data):
    out = bytearray()
    for b in data:
        if b == 0xC0:
            out += b"\xdb\xdc"
        elif b == 0xDB:
            out += b"\xdb\xdd"
        else:
            out.append(b)
    return bytes(out)


class Dfu:
    def __init__(self, port):
        self.ser = serial.Serial(port, 115200, timeout=1)
        self.seq = 0

    def frame(self, payload):
        self.seq = (self.seq + 1) % 8
        h = [0] * 4
        h[0] = self.seq | (((self.seq + 1) % 8) << 3) | (1 << 6) | (1 << 7)
        h[1] = 14 | ((len(payload) & 0x0F) << 4)
        h[2] = (len(payload) & 0xFF0) >> 4
        h[3] = (~sum(h[:3]) + 1) & 0xFF
        body = bytes(h) + payload
        body += struct.pack("<H", crc16(body))
        return b"\xc0" + slip_escape(body) + b"\xc0"

    def read_ack(self):
        deadline = time.time() + 5
        buf = bytearray()
        while time.time() < deadline:
            b = self.ser.read(1)
            if not b:
                continue
            buf += b
            if buf.count(0xC0) >= 2:
                start = buf.index(0xC0)
                return (buf[start + 1] >> 3) & 0x07
        raise TimeoutError("no ACK")

    def send(self, payload):
        data = self.frame(payload)
        expected = (self.seq + 1) % 8
        for _ in range(3):
            self.ser.write(data)
            if self.read_ack() == expected:
                return
        raise RuntimeError("bad ACK")


def main():
    port, image = sys.argv[1], sys.argv[2]
    app = open(image, "rb").read()
    init = struct.pack("<HHIHH", 0x0052, 0xFFFF, 0xFFFFFFFF, 1, 0xFFFE) + struct.pack("<H", crc16(app))

    d = Dfu(port)
    d.send(struct.pack("<II", DFU_START_PACKET, 4) + struct.pack("<III", 0, 0, len(app)))
    time.sleep(max(0.5, (len(app) // 4096 + 1) * PAGE_ERASE_S))
    d.send(struct.pack("<I", DFU_INIT_PACKET) + init + b"\x00\x00")
    for i in range(0, len(app), CHUNK):
        d.send(struct.pack("<I", DFU_DATA_PACKET) + app[i:i + CHUNK])
        if (i // CHUNK) % 8 == 7:
            time.sleep(PAGE_WRITE_S)
        print(f"\r{min(i + CHUNK, len(app))}/{len(app)}", end="", flush=True)
    time.sleep(PAGE_WRITE_S)
    d.send(struct.pack("<I", DFU_END_PACKET))
    print("\nDone")


if __name__ == "__main__":
    main()
