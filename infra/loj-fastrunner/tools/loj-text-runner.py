#!/usr/bin/env python3
import argparse
from pathlib import Path
import sys


def main() -> int:
    parser = argparse.ArgumentParser(description="Run text submissions as output-only programs.")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("source")
    args = parser.parse_args()

    source_path = Path(args.source)
    data = source_path.read_bytes()
    if args.check:
        return 0
    sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
