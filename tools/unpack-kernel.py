"""Prepare Alpine's ARM64 kernel for QEMU direct boot."""

import gzip
import sys
from pathlib import Path


def main():
    source, destination = map(Path, sys.argv[1:])
    image = source.read_bytes()
    if image.startswith(b"\x1f\x8b"):
        image = gzip.decompress(image)
    elif image[4:8] == b"zimg":
        offset = int.from_bytes(image[8:12], "little")
        length = int.from_bytes(image[12:16], "little")
        if image[24:32].rstrip(b"\0") != b"gzip":
            raise SystemExit("Unsupported EFI kernel compression")
        image = gzip.decompress(image[offset : offset + length])

    if image[56:60] != b"ARM\x64":
        raise SystemExit("Expected an ARM64 Linux boot image")
    destination.write_bytes(image)


if __name__ == "__main__":
    main()
