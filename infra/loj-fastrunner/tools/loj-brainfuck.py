#!/usr/bin/env python3
import argparse
from pathlib import Path
import sys


COMMANDS = set("><+-.,[]")
TAPE_LIMIT = 1_000_000


def load_program(path: str) -> str:
    return "".join(ch for ch in Path(path).read_text(encoding="utf-8") if ch in COMMANDS)


def build_jumps(program: str) -> dict[int, int]:
    stack: list[int] = []
    jumps: dict[int, int] = {}
    for index, command in enumerate(program):
        if command == "[":
            stack.append(index)
        elif command == "]":
            if not stack:
                raise SyntaxError(f"unmatched ] at instruction {index}")
            start = stack.pop()
            jumps[start] = index
            jumps[index] = start
    if stack:
        raise SyntaxError(f"unmatched [ at instruction {stack[-1]}")
    return jumps


def run(program: str, jumps: dict[int, int]) -> int:
    tape = bytearray(30_000)
    pointer = 0
    pc = 0
    input_data = sys.stdin.buffer.read()
    input_pos = 0
    output = sys.stdout.buffer

    while pc < len(program):
        command = program[pc]
        if command == ">":
            pointer += 1
            if pointer == len(tape):
                if len(tape) >= TAPE_LIMIT:
                    raise RuntimeError("tape pointer exceeded limit")
                tape.extend(b"\x00" * min(len(tape), TAPE_LIMIT - len(tape)))
        elif command == "<":
            if pointer == 0:
                raise RuntimeError("negative tape pointer")
            pointer -= 1
        elif command == "+":
            tape[pointer] = (tape[pointer] + 1) & 0xFF
        elif command == "-":
            tape[pointer] = (tape[pointer] - 1) & 0xFF
        elif command == ".":
            output.write(bytes((tape[pointer],)))
        elif command == ",":
            if input_pos < len(input_data):
                tape[pointer] = input_data[input_pos]
                input_pos += 1
            else:
                tape[pointer] = 0
        elif command == "[":
            if tape[pointer] == 0:
                pc = jumps[pc]
        elif command == "]":
            if tape[pointer] != 0:
                pc = jumps[pc]
        pc += 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Brainfuck interpreter for LOJ fastrunner.")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("source")
    args = parser.parse_args()

    program = load_program(args.source)
    jumps = build_jumps(program)
    if args.check:
        return 0
    return run(program, jumps)


if __name__ == "__main__":
    raise SystemExit(main())
