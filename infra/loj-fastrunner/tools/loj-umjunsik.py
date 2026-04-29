#!/usr/bin/env python3
import argparse
import sys
from pathlib import Path


class Umjunsik:
    def __init__(self, source: str, input_text: str) -> None:
        self.data = [0] * 256
        self.input_tokens = iter(input_text.split())

        splitter = "\n" if "\n" in source else "~"
        self.lines = [line.strip() for line in source.rstrip().split(splitter)]

    @staticmethod
    def validate(lines: list[str]) -> None:
        if not lines or lines[0].replace(" ", "") != "어떻게" or not lines[0].startswith("어떻게"):
            raise SyntaxError("어떻게 이게 엄랭이냐!")
        if lines[-1] != "이 사람이름이냐ㅋㅋ":
            raise SyntaxError("어떻게 이게 엄랭이냐!")

    def to_number(self, code: str) -> int:
        result = 1
        for token in code.split(" "):
            count = token.count("어")
            value = (self.data[count - 1] if count else 0) + token.count(".") - token.count(",")
            result *= value
        return result

    @staticmethod
    def line_type(code: str) -> str | None:
        if "동탄" in code:
            return "IF"
        if "준" in code:
            return "MOVE"
        if "화이팅!" in code:
            return "END"
        if "식" in code and "?" in code:
            return "INPUT"
        if "식" in code and "!" in code:
            return "PRINT"
        if "식" in code and "ㅋ" in code:
            return "PRINTASCII"
        if "엄" in code:
            return "DEF"
        return None

    def execute_line(self, code: str) -> int | str | None:
        if code == "":
            return None
        line_type = self.line_type(code)
        if line_type == "DEF":
            var, command = code.split("엄", 1)
            self.data[var.count("어")] = self.to_number(command)
        elif line_type == "END":
            print(self.to_number(code.split("화이팅!", 1)[1]), end="")
            raise SystemExit(0)
        elif line_type == "INPUT":
            try:
                value = int(next(self.input_tokens))
            except StopIteration:
                value = 0
            self.data[code.replace("식?", "").count("어")] = value
        elif line_type == "PRINT":
            print(self.to_number(code[1:-1]), end="")
        elif line_type == "PRINTASCII":
            value = self.to_number(code[1:-1])
            print(chr(value) if value else "\n", end="")
        elif line_type == "IF":
            condition, command = code.replace("동탄", "").split("?", 1)
            if self.to_number(condition) == 0:
                return command
        elif line_type == "MOVE":
            return self.to_number(code.replace("준", ""))
        return None

    def run(self) -> int:
        self.validate(self.lines)
        jumped = False
        saved_line = ""
        index = 0
        steps = 0
        while index < len(self.lines):
            current = self.lines[index]
            result = self.execute_line(current)
            if jumped:
                jumped = False
                self.lines[index] = saved_line
            if isinstance(result, int):
                index = result - 2
            elif isinstance(result, str):
                saved_line = self.lines[index]
                self.lines[index] = result
                index -= 1
                jumped = True
            index += 1
            steps += 1
            if steps >= 100_000:
                raise RecursionError(f"{index}번째 줄에서 무한 루프가 감지되었습니다.")
        return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Umjunsik interpreter for LOJ fastrunner.")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("source")
    args = parser.parse_args()

    source = Path(args.source).read_text(encoding="utf-8-sig")
    runner = Umjunsik(source, "" if args.check else sys.stdin.read())
    runner.validate(runner.lines)
    if args.check:
        return 0
    return runner.run()


if __name__ == "__main__":
    raise SystemExit(main())
